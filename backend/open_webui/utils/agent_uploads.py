"""Private, operation-scoped knowledge uploads. Only a locked request may publish or cancel."""

import asyncio
import fcntl
import hashlib
import json
import sqlite3
from contextlib import asynccontextmanager, closing
from pathlib import Path
from tempfile import TemporaryDirectory
from uuid import uuid4

from fastapi import HTTPException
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
from open_webui.retrieval.utils import build_loader_from_config, get_loader_config
from open_webui.storage.provider import LocalStorageProvider
from pydantic import UUID4, BaseModel
from sqlalchemy import Text, cast, or_, select


def _digest(*parts):
    return hashlib.sha256(json.dumps(parts).encode()).hexdigest()


def _hash(path):
    with path.open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def _index(path, docs):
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
    checks = [select(col).where(col == file_id).exists() for col in direct]
    checks.append(select(File.id).where(File.path.contains(directory.name)).exists())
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


class Upload:
    def __init__(self, user_id, agent_id, tag=None, keys=None, *, receipt=None):
        if receipt is None:
            if tag is None:
                raise HTTPException(428, 'If-Match required')
            if len(tag) != 1 or not keys or len(keys) != 1 or not keys[0].strip():
                raise HTTPException(422, 'One identity and Idempotency-Key required')
        self.token = receipt[:64] if receipt else _digest(tag[0], keys[0])
        root = env.DATA_DIR / 'agent-uploads'
        root.mkdir(mode=0o700, exist_ok=True)
        self.path = root / _digest(user_id, agent_id, self.token)
        self.marker = self.path.with_suffix('.cancelled')
        self.lock = self.path.with_suffix('.lock')
        if any(p.is_symlink() for p in (root, self.path, self.marker, self.lock, self.path / 'record')):
            raise ValueError('Unexpected staging path')

    @asynccontextmanager
    async def _processing(self):
        # Serialize duplicate extraction across workers. DELETE only needs the database locks.
        with self.lock.open('a') as lock:
            while True:
                try:
                    fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
                    break
                except BlockingIOError:
                    await asyncio.sleep(0.05)
            yield

    def _receipt(self, record):
        details = record.model_dump(mode='json', exclude={'receipt'})
        return self.token + _digest(self.path.name, details)

    def _read(self):
        if not self.path.exists():
            return None
        if self.marker.exists() and not any(self.path.iterdir()):
            # The last unlink succeeded but rmdir failed on the previous cancellation.
            self.path.rmdir()
            return None
        record = _Record.model_validate_json((self.path / 'record').read_bytes())
        if record.receipt != self._receipt(record):
            raise ValueError('Invalid upload provenance')
        return record

    def _verify(self, record, *, cleanup=False):
        if {p.name for p in self.path.iterdir()} - {'record', 'original', 'index'}:
            raise ValueError('Unexpected staging directory contents')
        for key in ('original', 'index'):
            path = self.path / key
            if path.is_symlink() or ((not cleanup or path.exists()) and _hash(path) != getattr(record, key)):
                raise ValueError('Unexpected staged content')

    def _replay(self, digest):
        if self.marker.exists():
            raise HTTPException(409, 'Upload cancelled')
        record = self._read()
        if record:
            if record.original != digest:
                raise HTTPException(409, 'Upload content changed')
            self._verify(record)
        return record

    async def submit(self, request, user, file, authorized):
        digest = (await asyncio.to_thread(hashlib.file_digest, file.file, 'sha256')).hexdigest()
        await file.seek(0)
        async with self._processing():
            async with authorized():
                if existing := await asyncio.to_thread(self._replay, digest):
                    return existing
            with TemporaryDirectory(dir=self.path.parent) as work:
                folder = Path(work)
                record = await self._prepare(request, user, file, digest, folder)
                async with authorized():
                    self._replay(digest)
                    folder.rename(self.path)
                return record

    async def _prepare(self, request, user, file, digest, folder):
        original = str(folder / 'original')
        await asyncio.to_thread(LocalStorageProvider.upload_file, file.file, original, {})
        loader = build_loader_from_config(request, await get_loader_config())
        loader.user = user
        name = Path(file.filename.replace('\\', '/')).name
        record = _Record(
            file_id=uuid4(), receipt='', filename=name, content_type=file.content_type or '', original=digest, index=''
        )
        loader.metadata = {'file_id': str(record.file_id), 'file_name': name, 'file_content_type': record.content_type}
        docs = await loader.aload(name, record.content_type, original)
        record.index = await asyncio.to_thread(_index, folder / 'index', docs)
        record.receipt = self._receipt(record)
        (folder / 'record').write_text(record.model_dump_json())
        return record

    async def cancel(self, db, receipt):
        record = self._read()
        if receipt is not None and (not record or receipt != record.receipt):
            return
        if record:
            await _require_unused(db, str(record.file_id), self.path)
            await asyncio.to_thread(self._verify, record, cleanup=self.marker.exists())
        self.marker.touch()
        if record:
            for name in ('original', 'index', 'record'):
                (self.path / name).unlink(missing_ok=True)
            self.path.rmdir()
