"""Private, operation-scoped knowledge uploads. Only a locked request may publish or cancel."""

import asyncio
import fcntl
import hashlib
import json
import logging
import mimetypes
import re
import shutil
import sqlite3
import time
from contextlib import ExitStack, asynccontextmanager, closing
from pathlib import Path
from threading import Event
from uuid import uuid4

import aiohttp
import anyio
from fastapi import HTTPException
from langchain_core.documents import Document
from open_webui import env
from open_webui.models.agent_knowledge_config import AgentKnowledgeConfig
from open_webui.models.channels import ChannelFile
from open_webui.models.chat_messages import ChatMessage
from open_webui.models.chats import Chat, ChatFile
from open_webui.models.files import File
from open_webui.models.folders import Folder
from open_webui.models.knowledge import Knowledge, KnowledgeFile
from open_webui.models.messages import Message
from open_webui.models.models import Model
from open_webui.models.notes import Note
from open_webui.retrieval.loaders.extraction_result import extraction_timeouts
from open_webui.retrieval.utils import build_loader_from_config, get_loader_config
from open_webui.routers import audio
from open_webui.routers.files import upload_processing
from open_webui.storage import provider
from open_webui.storage.provider import LocalStorageProvider
from open_webui.utils.misc import calculate_sha256_string
from pydantic import UUID4, BaseModel
from sqlalchemy import Text, cast, or_, select


def _digest(*parts):
    return hashlib.sha256(json.dumps(parts).encode()).hexdigest()


def _hash(path):
    with path.open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def _index(path, docs):
    if any(doc.metadata.get('error') for doc in docs):
        raise HTTPException(502, 'Document extraction failed')
    if not any(doc.page_content.strip() for doc in docs):
        raise HTTPException(400, 'Empty document')
    with closing(sqlite3.connect(path)) as db, db:
        db.execute('CREATE VIRTUAL TABLE documents USING fts5(body)')
        db.executemany('INSERT INTO documents VALUES (?)', [(doc.page_content,) for doc in docs])
    return _hash(path)


async def _require_unused(db, file_id, directory):
    direct = [File.id, ChatFile.file_id, KnowledgeFile.file_id, ChannelFile.file_id]
    embedded = [AgentKnowledgeConfig.knowledge, Model.meta, Knowledge.meta, Note.data, Note.meta]
    embedded += [Chat.chat, Chat.meta, ChatMessage.files, ChatMessage.sources, ChatMessage.meta]
    embedded += [Folder.data, Folder.items, Message.data, Message.meta]
    checks = [select(File.id).where(File.path.contains(directory.name)).exists()]
    if file_id is not None:
        checks.extend(select(col).where(col == file_id).exists() for col in direct)
        checks.extend(select(col).where(cast(col, Text).contains(file_id)).exists() for col in embedded)
    if await db.scalar(select(or_(*checks))):
        raise HTTPException(409, 'Cannot cancel an upload in use')


class Receipt(BaseModel):
    file_id: UUID4
    receipt: str


class _Record(Receipt, extra='forbid'):
    filename: str
    content_type: str
    original: str
    index: str

    @property
    def source(self):
        # Physical names for extension-sensitive loaders never contain the client basename.
        suffix = Path(self.filename).suffix.lower()
        return self.file_id.hex + (suffix if re.fullmatch(r'\.[a-z0-9]{1,16}', suffix) else '')


def _try_lock(lock):
    try:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        return True
    except BlockingIOError:
        return False


class Upload:
    def __init__(self, user_id, agent_id, tag=None, keys=None, *, receipt=None):
        if receipt is None:
            if tag is None:
                raise HTTPException(428, 'If-Match required')
            if len(tag) != 1 or not keys or len(keys) != 1 or not keys[0].strip():
                raise HTTPException(422, 'One identity and Idempotency-Key required')
        self.owner = user_id, agent_id
        self.tag = tag[0] if tag else None
        self.interrupted = Event()
        self.token = receipt[:64] if receipt else _digest(tag[0], keys[0])
        root = env.DATA_DIR / 'agent-uploads'
        root.mkdir(mode=0o700, exist_ok=True)
        self.path = root / _digest(user_id, agent_id, self.token)
        self.marker = self.path.with_suffix('.cancelled')
        self.lock = self.path.with_suffix('.lock')
        self.work = self.path.with_suffix('.work')
        self.published = self.path.with_suffix('.published')
        if any(p.is_symlink() for p in (root, self.path, self.marker, self.lock, self.work, self.published)):
            raise ValueError('Unexpected staging path')

    def _cancelled(self):
        return self.interrupted.is_set() or self.marker.exists()

    def _check_cancelled(self):
        if self._cancelled():
            raise HTTPException(409, 'Upload cancelled')

    @asynccontextmanager
    async def _processing(self):
        # Serialize duplicate extraction across workers. DELETE only needs the database locks.
        with self.lock.open('a') as lock:
            while not _try_lock(lock):
                self._check_cancelled()
                await asyncio.sleep(0.05)
            yield

    def _receipt(self, record):
        details = record.model_dump(mode='json', exclude={'receipt'})
        return self.token + _digest(self.path.name, details)

    def _read(self, folder):
        if not folder.exists():
            return None
        manifest = folder / 'record'
        if folder.is_symlink() or manifest.is_symlink():
            raise ValueError('Unexpected staging path')
        if (self.marker.exists() or folder == self.work) and not any(folder.iterdir()):
            # No payload yet, or the previous cleanup stopped immediately before rmdir.
            folder.rmdir()
            return None
        return self._verified_record(json.loads(manifest.read_bytes()))

    def _verified_record(self, fields):
        record = _Record.model_validate(fields)
        if record.receipt != self._receipt(record):
            raise ValueError('Invalid upload provenance')
        return record

    def _pending_file_id(self, pending):
        if pending.is_symlink() or not pending.is_file() or pending.stat().st_nlink != 1:
            raise ValueError('Unexpected registration file')
        data = pending.read_bytes()
        try:
            fields = json.loads(data)
        except (json.JSONDecodeError, UnicodeDecodeError):
            # The first write can stop anywhere, even mid-character. Only accept a
            # prefix of the registration format here, never arbitrary file bytes.
            start = b'{"file_id":'
            if start.startswith(data) or data.startswith(start):
                return None
            raise
        record = self._verified_record(fields)
        if record.index:
            raise ValueError('Missing published record')
        return str(record.file_id)

    def _write(self, record):
        record.receipt = self._receipt(record)
        pending = self.work / 'record.pending'
        with pending.open('x') as stream:
            stream.write(record.model_dump_json())
        pending.replace(self.work / 'record')

    def _work_files(self, record):
        # Audio conversion and transcription can leave chunks and JSON next to the source.
        sidecar = re.compile(record.file_id.hex + r'(?:_compressed)?(?:_chunk_[0-9]+)?\.(?:mp3|json)')
        scratch = []
        for path in self.work.iterdir():
            if path.is_symlink() or not path.is_file():
                raise ValueError('Unexpected working path')
            if path.name in ('record', 'index', 'original'):
                continue
            if path.name not in (record.source, 'record.pending', 'index-journal') and not sidecar.fullmatch(path.name):
                raise ValueError('Unknown working file')
            scratch.append(path)
        return scratch

    def _remove_work(self, record):
        scratch = self._work_files(record)
        for name in ('original', 'index'):
            path = self.work / name
            digest = getattr(record, name)
            if digest and path.exists() and _hash(path) != digest:
                raise ValueError('Unexpected working content')
        for path in [*scratch, self.work / 'original', self.work / 'index', self.work / 'record']:
            path.unlink(missing_ok=True)
        self.work.rmdir()

    async def _discard_work(self, db):
        # Called under the processing lock. A second interrupted replace always
        # has a record beside it and takes the normal provenance checks below.
        pending = self.work / 'record.pending'
        if self.work.is_symlink():
            raise ValueError('Unexpected working path')
        if self.work.is_dir() and list(self.work.iterdir()) == [pending]:
            await _require_unused(db, self._pending_file_id(pending), self.work)
            pending.unlink()
            self.work.rmdir()
            return
        if record := self._read(self.work):
            await _require_unused(db, str(record.file_id), self.work)
            await asyncio.to_thread(self._remove_work, record)

    def _verify(self, record, *, cleanup=False):
        if {p.name for p in self.path.iterdir()} - {'record', 'original', 'index'}:
            raise ValueError('Unexpected staging directory contents')
        for key in ('original', 'index'):
            path = self.path / key
            if path.is_symlink() or ((not cleanup or path.exists()) and _hash(path) != getattr(record, key)):
                raise ValueError('Unexpected staged content')

    def _remember(self, record):
        path = _locator(*self.owner, str(record.file_id))
        value = self.token + _digest(self.tag, record.receipt)
        if path.exists() and path.read_text() != value:
            raise ValueError('Invalid upload locator')
        if not path.exists():
            pending = path.with_suffix(f'.ref.{uuid4()}')
            try:
                with pending.open('x') as stream:
                    stream.write(value)
                pending.replace(path)
            finally:
                pending.unlink(missing_ok=True)

    def _replay(self, digest):
        self._check_cancelled()
        published = self.published.exists()
        record = self._read(self.published if published else self.path)
        if record:
            if record.original != digest:
                raise HTTPException(409, 'Upload content changed')
            if not published:
                self._verify(record)
                self._remember(record)
        return record

    async def submit(self, request, user, file, authorized):
        async with self._processing():
            # Cancelling an asyncio.to_thread await does not stop its worker. Keep
            # the file lock and request resources until the actual owner finishes.
            return await self._wait(self._submit_locked(request, user, file, authorized), self.interrupted)

    @staticmethod
    async def _wait(operation, interrupted=None):
        worker = asyncio.create_task(operation)
        try:
            return await asyncio.shield(worker)
        except asyncio.CancelledError:
            if interrupted is not None:
                interrupted.set()
            with anyio.CancelScope(shield=True):
                finished = asyncio.gather(worker, return_exceptions=True)
                while not finished.done():
                    try:
                        await asyncio.shield(finished)
                    except asyncio.CancelledError:
                        continue  # Repeated cancellation cannot abandon an active writer.
            raise

    async def _submit_locked(self, request, user, file, authorized):
        try:
            self._check_cancelled()
            digest = (await asyncio.to_thread(hashlib.file_digest, file.file, 'sha256')).hexdigest()
            await file.seek(0)
            async with authorized() as db:
                await _settle(*self.owner)
                if existing := await asyncio.to_thread(self._replay, digest):
                    return existing
                await self._discard_work(db)
            record = await self._prepare(request, user, file, digest)
            async with authorized():
                self._replay(digest)
                self.work.rename(self.path)
                self._remember(record)
            return record
        finally:
            # A concurrent DELETE can delegate abandoned work even to a rejected replay.
            if self.work.exists():
                async with authorized(cleanup=True) as db:
                    await self._discard_work(db)

    async def _post_audio(self, *args, **kwargs):
        self._check_cancelled()
        session = await audio.get_session()
        connect, read = extraction_timeouts(audio.AIOHTTP_CLIENT_TIMEOUT)
        timeout = aiohttp.ClientTimeout(total=read, connect=connect, sock_read=read)
        return await session.post(*args, timeout=timeout, **kwargs)

    async def _extract(self, request, user, record, source):
        config = await get_loader_config()
        mime = record.content_type.partition(';')[0].strip().lower()
        guessed = mimetypes.guess_type(record.source)[0] or ''
        if guessed.startswith(('image/', 'video/', 'audio/')) and not mime.startswith(('image/', 'video/', 'audio/')):
            mime = guessed
        mime, mode = await upload_processing(
            str(source), mime, LocalStorageProvider, config['CONTENT_EXTRACTION_ENGINE']
        )
        if mode == 'unsupported' or (mode != 'transcribe' and mime.startswith('audio/')):
            raise HTTPException(400, 'Unsupported media')
        try:
            if mode == 'transcribe':
                transcript = await audio.transcribe(request, str(source), {}, user, post=self._post_audio)
                return [Document(page_content=transcript['text'])]
            loader = build_loader_from_config(request, config)
            loader.private = True
            loader.cancelled = self._cancelled
            loader.user = user
            loader.metadata = {'file_id': str(record.file_id), 'file_name': record.filename, 'file_content_type': mime}
            return await loader.aload(record.filename, mime, str(source))
        except Exception as exc:
            self._check_cancelled()
            # External adapters may include URLs, server paths and response bodies even in HTTPException.
            raise HTTPException(502, 'Document extraction failed') from exc

    async def _prepare(self, request, user, file, digest):
        name = Path(file.filename.replace('\\', '/')).name
        record = _Record(
            file_id=uuid4(), receipt='', filename=name, content_type=file.content_type or '', original=digest, index=''
        )
        self.work.mkdir(mode=0o700)
        self._write(record)  # Establish ownership before any payload is written.
        source = self.work / record.source
        original = self.work / 'original'
        await asyncio.to_thread(LocalStorageProvider.upload_file, file.file, str(source), {})
        source.rename(original)
        await asyncio.to_thread(shutil.copyfile, original, source)
        docs = await self._extract(request, user, record, source)
        self._check_cancelled()
        for scratch in self._work_files(record):
            scratch.unlink()
        record.index = await asyncio.to_thread(_index, self.work / 'index', docs)
        self._write(record)
        return record

    async def cancel(self, db, receipt):
        await _settle(*self.owner)
        if self.published.exists():
            return
        record = self._read(self.path)
        if receipt is not None and (not record or receipt != record.receipt):
            return
        if record:
            await _require_unused(db, str(record.file_id), self.path)
            await asyncio.to_thread(self._verify, record, cleanup=self.marker.exists())
        self.marker.touch()
        if record:
            _locator(*self.owner, str(record.file_id)).unlink(missing_ok=True)
            for name in ('original', 'index', 'record'):
                (self.path / name).unlink(missing_ok=True)
            self.path.rmdir()

        if self.work.exists():
            # Never block DELETE on an active extractor. Its owner observes the marker and cleans up.
            with self.lock.open('a') as lock:
                if _try_lock(lock):
                    await self._discard_work(db)


async def _settle(user_id, agent_id, hold=None):
    path = _locator(user_id, agent_id, None)
    with ExitStack() as acquired:
        lock = (hold or acquired).enter_context(path.open('a'))
        while not _try_lock(lock):
            await asyncio.sleep(0.05)


def _locator(user_id, agent_id, file_id):
    root = env.DATA_DIR / 'agent-uploads'
    path = root / (_digest(user_id, agent_id, file_id) + ('.ref' if file_id else '.publishing'))
    if root.is_symlink() or path.is_symlink() or (path.exists() and path.stat().st_nlink != 1):
        raise ValueError('Unexpected upload locator')
    return path


def _finish(upload, locator):
    try:  # Keep the lookup for retries until all private payload is gone.
        for path in (upload.published / 'index', upload.published / 'original', locator):
            path.unlink(missing_ok=True)
    except OSError:
        logging.getLogger(__name__).warning('Committed upload cleanup pending')


def _pending(user_id, agent_id, tag, file_id, existing):
    path = _locator(user_id, agent_id, file_id)
    if not path.exists():
        return None
    value = path.read_text()
    upload = Upload(user_id, agent_id, receipt=value[:64])
    published = upload.published.exists()
    record = upload._read(upload.published if published else upload.path)
    if not record or str(record.file_id) != file_id or not record.index:
        raise ValueError('Invalid upload registration')
    if upload._cancelled() or value[64:] != _digest(tag, record.receipt):
        return None
    if published and file_id in existing:
        _finish(upload, path)
    return None if published or file_id in existing else (upload, record, path)


def _copy_file(upload, record, user, rollback):
    upload._verify(record)
    index = (upload.path / 'index').as_uri() + '?mode=ro&immutable=1'
    with closing(sqlite3.connect(index, uri=True)) as db:
        body = ' '.join(row[0] for row in db.execute('SELECT body FROM documents ORDER BY rowid'))
    file_id = str(record.file_id)
    tags = {'OpenWebUI-User-Id': user.id, 'OpenWebUI-File-Id': file_id}
    cache = provider.UPLOAD_DIR / record.source
    if cache.exists() or cache.is_symlink():
        raise ValueError('Occupied destination')
    original = upload.path / 'original'
    with original.open('rb') as stream:
        try:
            raw, path = provider.Storage.upload_file(stream, record.source, tags)
        except Exception:
            cache.unlink(missing_ok=True)
            raise

    @rollback.callback
    def retract():
        if cache.is_symlink() or _hash(cache) != record.original:
            raise ValueError('Replaced destination')
        try:
            provider.Storage.delete_file(path)
        except OSError:
            if path != str(cache) or original.is_symlink() or _hash(original) != record.original:
                raise
            cache.replace(original)

    file = File(id=file_id, user_id=user.id, filename=record.filename, path=path, hash=calculate_sha256_string(body))
    file.data = {'status': 'completed', 'content': body}
    file.meta = dict(name=record.filename, content_type=record.content_type, size=len(raw), file_hash=record.original)
    file.created_at = file.updated_at = int(time.time())
    return file


@asynccontextmanager
async def publish_uploads(db, user, agent_id):
    staged, rollback, guard = {}, ExitStack(), ExitStack()

    async def register(tag, ids):
        if not ids or not (env.DATA_DIR / 'agent-uploads').exists():
            return
        existing = set(await db.scalars(select(File.id).where(File.id.in_(ids))))
        await _settle(user.id, agent_id, guard)
        for file_id in ids:
            if pending := _pending(user.id, agent_id, tag, file_id, existing):
                upload, record, locator = pending
                await _require_unused(db, file_id, upload.path)
                file = await Upload._wait(asyncio.to_thread(_copy_file, upload, record, user, rollback))
                db.add(file)
                staged[file.id, file.user_id, file.path] = upload, locator
        await db.flush()  # The normal resolver checks every file in this same snapshot.

    with guard:
        try:
            yield register
            await db.flush()
            for upload, _ in staged.values():
                upload.path.rename(upload.published)
                rollback.callback(upload.published.rename, upload.path)
            connection = (await db.connection()).sync_connection
        except BaseException:
            await Upload._wait(_recover_publication(db, staged, rollback))
            raise
        else:
            await Upload._wait(_commit_publication(db, connection, staged, rollback))


async def _commit_publication(db, connection, staged, rollback):
    try:
        await db.commit()
    except BaseException as exc:
        driver = None if connection.closed or connection.invalidated else connection.connection.driver_connection
        rejected = getattr(getattr(exc, 'orig', None), 'sqlstate', None) in ('40001', '23505')
        if not rejected and getattr(driver, 'in_transaction', False) is not True:
            rollback.pop_all()  # Unknown outcome. Missing rows can also mean a later deletion.
        await _recover_publication(db, staged, rollback)
        raise
    for upload, locator in staged.values():
        _finish(upload, locator)


async def _recover_publication(db, staged, rollback):
    await db.rollback()
    ids = [file_id for file_id, _, _ in staged]
    async with db.begin():
        rows = set(await db.execute(select(File.id, File.user_id, File.path).where(File.id.in_(ids)))) if ids else set()
        if not rows:
            await asyncio.to_thread(rollback.close)
        elif rows == staged.keys():
            for upload, locator in staged.values():
                _finish(upload, locator)
