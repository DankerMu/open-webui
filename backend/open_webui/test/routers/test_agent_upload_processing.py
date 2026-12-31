"""Exercise the configured document and media pipelines without any live service."""

import fcntl
import io
import json
import os
import sqlite3
import subprocess
import sys
import tempfile
import wave
import zipfile
from asyncio import run
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from pathlib import Path
from threading import Barrier
from types import SimpleNamespace
from uuid import uuid4

import pytest
import requests
from open_webui.internal.db import engine as database
from open_webui.models.agent_knowledge_config import AgentKnowledgeConfig
from open_webui.models.config import Config
from open_webui.models.files import File
from open_webui.models.users import Users
from open_webui.retrieval.loaders import datalab_marker
from open_webui.retrieval.loaders.datalab_marker import DatalabMarkerLoader
from open_webui.retrieval.utils import build_loader_from_config, get_loader_config
from open_webui.routers import audio
from open_webui.test.routers import test_agent_uploads as uploads
from open_webui.utils import session_pool
from PIL import Image
from sqlalchemy import update

made, denied, selection, upload = uploads.made, uploads.denied, uploads.selection, uploads.upload
PDF = {'name': '../../private.pdf', 'mime': 'application/pdf', 'data': b'%PDF-1.4\n%%EOF'}


@pytest.fixture
def service(upload, tmp_path, monkeypatch):
    # Redirect Marker's ordinary shared copy to an actual, isolated directory.
    shared = tmp_path / 'ordinary'
    shared.mkdir()
    join = os.path.join

    def redirect(root, *parts):
        return join(shared if root == '/app/backend/data/uploads' else root, *parts)

    monkeypatch.setattr(os.path, 'join', redirect)
    for key in (
        'datalab_marker_api_key',
        'mistral_ocr_api_key',
        'paddleocr_vl_token',
        'mineru_api_key',
        'external_document_loader_api_key',
    ):
        monkeypatch.setitem(Config.DEFAULTS, 'rag.' + key, uuid4().hex)
    for key in (
        'datalab_marker_api_base_url',
        'mistral_ocr_api_base_url',
        'paddleocr_vl_base_url',
        'mineru_api_url',
        'external_document_loader_url',
        'docling_server_url',
        'tika_server_url',
    ):
        monkeypatch.setitem(Config.DEFAULTS, 'rag.' + key, 'https://parser.invalid')
    monkeypatch.setitem(Config.DEFAULTS, 'rag.file.allowed_extensions', ['pdf', 'png', 'ts', 'wav', 'txt'])
    monkeypatch.setitem(Config.DEFAULTS, 'rag.mistral_ocr_use_base64', True)
    monkeypatch.setitem(Config.DEFAULTS, 'rag.tika_server_version', '3')
    monkeypatch.setitem(Config.DEFAULTS, 'rag.mineru_file_extensions', ['pdf'])
    monkeypatch.setitem(Config.DEFAULTS, 'rag.datalab_marker_output_format', 'markdown')
    calls = []

    def configure(engine, reply, status=200):
        monkeypatch.setitem(Config.DEFAULTS, 'rag.content_extraction_engine', engine)

        def handle(session, method, url, **options):
            calls.append((method, url))
            body = reply(options) if callable(reply) else reply
            response = requests.Response()
            response.url = url
            response.status_code = status
            response._content = body if isinstance(body, bytes) else json.dumps(body).encode()
            return response

        monkeypatch.setattr(requests.Session, 'request', handle)
        return calls

    return configure


def _text(index):
    with closing(sqlite3.connect(f'file:{index}?mode=ro', uri=True)) as db:
        return db.execute('SELECT body FROM documents').fetchall()


def _no_payload(root):
    assert not [p.name for p in (root / 'agent-uploads').rglob('*') if p.is_file() and p.stat().st_size]


def test_marker_never_exports_private_text_to_shared_uploads(service, upload, selection, tmp_path):
    author, reader, *_ = selection
    both = Barrier(2)
    content_types = []

    def extract(options):
        name, stream, mime = options['files']['file']
        content_types.append((Path(name).suffix, mime))
        both.wait(10)
        return {'success': True, 'output': stream.read().decode()}

    service('datalab_marker', extract)
    shared = tmp_path / 'ordinary' / 'marker_output'
    shared.mkdir()
    ordinary = shared / 'original.md'
    ordinary.write_text('normal')
    with ThreadPoolExecutor(2) as pool:
        responses = list(
            pool.map(lambda actor: upload(actor=actor, **dict(PDF, data=actor.id.encode())), (author, reader))
        )
    assert [res.status_code for res in responses] == [200, 200]
    assert ordinary.read_text() == 'normal' and list(shared.iterdir()) == [ordinary]
    assert content_types == [('.pdf', 'application/pdf')] * 2
    assert {_text(p)[0][0] for p in tmp_path.rglob('index')} == {author.id, reader.id}
    for actor, response in zip((author, reader), responses, strict=True):
        assert upload(response.json()['receipt'], actor=actor).status_code == 204
    _no_payload(tmp_path)
    assert ordinary.read_text() == 'normal'


def test_marker_index_failure_leaves_only_the_ordinary_copy(service, upload, tmp_path, monkeypatch):
    service('datalab_marker', {'success': True, 'output': 'ordinary'})
    original = tmp_path / 'ordinary.pdf'
    original.write_bytes(PDF['data'])
    DatalabMarkerLoader(str(original), uuid4().hex, 'https://parser.invalid', output_format='markdown').load()
    service('datalab_marker', {'success': True, 'output': 'private'})
    connect = sqlite3.connect

    def fail(path, *args, **kwargs):
        if Path(path).name == 'index':
            raise sqlite3.OperationalError('index failed')
        return connect(path, *args, **kwargs)

    monkeypatch.setattr(sqlite3, 'connect', fail)
    assert upload(**PDF).status_code == 500
    assert [p.read_text() for p in tmp_path.rglob('*.md')] == ['ordinary']
    _no_payload(tmp_path)


PAGES = {'result': {'layoutParsingResults': [{'markdown': {'text': 'recovered'}}]}}
MISTRAL = {'pages': [{'index': 0, 'markdown': 'recovered'}]}


@pytest.mark.parametrize(
    'engine,bad,good',
    [
        ('datalab_marker', {'success': True, 'output': None}, {'success': True, 'output': 'recovered'}),
        ('paddleocr_vl', {'result': {'layoutParsingResults': []}}, PAGES),
        ('paddleocr_vl', {'result': None}, PAGES),
        ('mistral_ocr', {'pages': []}, MISTRAL),
        ('mistral_ocr', {'pages': [{'index': 0, 'markdown': ' '}]}, MISTRAL),
        ('mistral_ocr', None, MISTRAL),
        ('docling', {}, {'document': {'md_content': 'recovered'}}),
        ('tika', {}, {'X-TIKA:content': 'recovered'}),
    ],
)
def test_parser_error_or_missing_text_is_retryable(service, upload, tmp_path, engine, bad, good):
    calls = service(engine, bad)
    failed = upload(**PDF)
    assert calls and failed.status_code in (400, 502) and 'receipt' not in failed.text
    _no_payload(tmp_path)
    service(engine, good)
    assert upload(**PDF).status_code == 200
    assert _text(next(tmp_path.rglob('index'))) == [('recovered',)]


@pytest.mark.parametrize('mode', ['local', 'cloud', 'marker'])
def test_dependency_error_is_private_and_can_retry(service, upload, tmp_path, monkeypatch, mode):
    sentinel = 'not-for-the-caller'
    engine = 'datalab_marker' if mode == 'marker' else 'mineru'
    monkeypatch.setitem(Config.DEFAULTS, 'rag.mineru_api_mode', mode)
    calls = service(engine, {'success': False, 'error': sentinel, 'msg': sentinel}, 200 if mode == 'marker' else 400)
    response = upload(**PDF)
    assert calls and sentinel not in response.text and 'parser.invalid' not in response.text
    assert response.status_code == 502 and 'no-store' in response.headers['cache-control']
    _no_payload(tmp_path)
    monkeypatch.setitem(Config.DEFAULTS, 'rag.mineru_api_mode', 'local')
    names = []

    def recover(options):
        (part,) = options['files'].values()
        names.append(Path(part[0]).suffix)
        return {'success': True, 'output': 'recovered', 'results': {'item': {'md_content': 'recovered'}}}

    service(engine, recover)
    assert upload(**PDF).status_code == 200 and names == ['.pdf']
    assert _text(next(tmp_path.rglob('index'))) == [('recovered',)]


def _mineru_cloud(service, *, fail_first=False):
    archive = io.BytesIO()
    with zipfile.ZipFile(archive, 'w') as output:
        output.writestr('result.md', 'cloud text')
    batches = []

    def extract(options):
        if 'json' in options:
            batches.append(options['json'])
            if fail_first and len(batches) == 1:
                return {'code': 1, 'msg': 'upload URL unavailable'}
            return {'code': 0, 'data': {'batch_id': 'batch', 'file_urls': ['https://upload.invalid']}}
        if 'data' in options:
            return {}
        if 'headers' in options:
            name = batches[-1]['files'][0]['name']
            ready = {'file_name': name, 'state': 'done', 'full_zip_url': 'https://result.invalid'}
            return {'code': 0, 'data': {'extract_result': [ready]}}
        return archive.getvalue()

    service('mineru', extract)
    return batches


def test_cloud_output_does_not_depend_on_shared_zip_cleanup(service, upload, tmp_path, monkeypatch):
    monkeypatch.setitem(Config.DEFAULTS, 'rag.mineru_api_mode', 'cloud')
    monkeypatch.setattr(tempfile, 'tempdir', str(tmp_path))
    unlink = os.unlink

    def refuse_zip(path, *args, **kwargs):
        if Path(path).suffix == '.zip':
            raise OSError('shared file unavailable')
        return unlink(path, *args, **kwargs)

    monkeypatch.setattr(os, 'unlink', refuse_zip)
    batches = _mineru_cloud(service)
    assert upload(**PDF).status_code == 200
    assert Path(batches[0]['files'][0]['name']).suffix == '.pdf'
    assert _text(next(tmp_path.rglob('index'))) == [('cloud text',)]
    assert upload('').status_code == 204
    assert not list(tmp_path.rglob('*.zip'))


def _ordinary_pdf(tmp_path):
    path = tmp_path / 'ordinary.pdf'
    path.write_bytes(PDF['data'])
    loader = build_loader_from_config(None, run(get_loader_config()))
    (document,) = run(loader.aload(path.name, PDF['mime'], str(path)))
    return document.page_content


def test_mineru_cloud_page_ranges_survive_failure_retry_and_ordinary_upload(service, upload, tmp_path, monkeypatch):
    expected = {'page_ranges': '1-2', 'language': 'fr', 'enable_ocr': True}
    monkeypatch.setitem(Config.DEFAULTS, 'rag.mineru_api_mode', 'cloud')
    monkeypatch.setitem(Config.DEFAULTS, 'rag.mineru_params', expected.copy())
    batches = _mineru_cloud(service, fail_first=True)

    assert upload(**PDF).status_code == 502
    _no_payload(tmp_path)
    snapshots = [Config.DEFAULTS['rag.mineru_params'].copy()]
    assert upload(**PDF).status_code == 200
    assert _text(next(tmp_path.rglob('index'))) == [('cloud text',)]
    snapshots.append(Config.DEFAULTS['rag.mineru_params'].copy())
    assert _ordinary_pdf(tmp_path) == 'cloud text'
    snapshots.append(Config.DEFAULTS['rag.mineru_params'].copy())

    assert [batch['files'][0].get('page_ranges') for batch in batches] == ['1-2'] * 3
    for batch in batches:
        assert 'page_ranges' not in batch and batch['language'] == 'fr'
        assert batch['files'][0]['is_ocr'] is True and batch['enable_ocr'] is True
    assert batches[-1]['files'][0]['name'] == 'ordinary.pdf'
    assert snapshots == [expected] * 3


def test_mineru_local_page_parameters_stay_local_and_preserve_defaults(service, upload, tmp_path, monkeypatch):
    local = {'start_page_id': 2, 'end_page_id': 5, 'language': 'fr', 'enable_table': False}
    expected = {**local, 'page_ranges': '1-2'}
    monkeypatch.setitem(Config.DEFAULTS, 'rag.mineru_api_mode', 'local')
    monkeypatch.setitem(Config.DEFAULTS, 'rag.mineru_params', expected.copy())
    forms = []

    def extract(options):
        forms.append(options['data'])
        return {'results': {'item': {'md_content': 'local text'}}}

    service('mineru', extract)
    assert upload(**PDF).status_code == 200
    assert _text(next(tmp_path.rglob('index'))) == [('local text',)]
    after_private = Config.DEFAULTS['rag.mineru_params'].copy()
    assert _ordinary_pdf(tmp_path) == 'local text'
    assert forms == [{**local, 'return_md': 'true'}] * 2
    assert after_private == expected and Config.DEFAULTS['rag.mineru_params'] == expected


@pytest.mark.parametrize('engine', ['external', 'paddleocr_vl'])
@pytest.mark.parametrize('mime', ['image/png', 'application/octet-stream'])
def test_media_allowlist_and_physical_format(service, upload, tmp_path, monkeypatch, engine, mime):
    png = io.BytesIO()
    Image.new('RGB', (1, 1)).save(png, 'PNG')
    image = dict(name='../../one.PNG', data=png.getvalue(), mime=mime)
    formats = []

    def extract(options):
        if engine == 'external':
            formats.append(Path(options['headers']['X-Filename']).suffix)
            return {'page_content': 'recovered', 'metadata': {}}
        formats.append(options['json']['fileType'])
        return PAGES

    calls = service(engine, extract)
    key = 'rag.content_extraction.supported_media_mime_types'
    monkeypatch.setitem(Config.DEFAULTS, key, [])
    assert upload(**image).status_code == 400 and not calls
    _no_payload(tmp_path)
    monkeypatch.setitem(Config.DEFAULTS, key, ['image/png'])
    assert upload(**image).status_code == 200
    assert formats == (['.png'] if engine == 'external' else [1])
    assert _text(next(tmp_path.rglob('index'))) == [('recovered',)]


def test_mislabeled_video_uses_text_type(service, upload, tmp_path):
    types = []

    def extract(options):
        types.append(options['headers']['Content-Type'])
        return {'page_content': options['data'].decode(), 'metadata': {}}

    service('external', extract)
    assert upload(name='code.ts', mime='video/mp2t').status_code == 200
    assert types == ['text/plain']
    assert _text(next(tmp_path.rglob('index'))) == [('private needle',)]


@pytest.mark.parametrize('configured', [None, 7])
def test_stt_receives_audio_and_only_transcript_is_indexed(service, upload, tmp_path, monkeypatch, configured):
    previous = session_pool._session
    raw = io.BytesIO()
    with wave.open(raw, 'wb') as wav:
        wav.setparams((1, 2, 8000, 0, 'NONE', ''))
        wav.writeframes(bytes(64))
    sent, limits = [], []

    class Response:
        status = 200

        def raise_for_status(self):
            assert self.status == 200

        async def json(self):
            return {'results': {'channels': [{'alternatives': [{'transcript': 'spoken text'}]}]}}

    async def post(url, **options):
        limits.append(options.get('timeout'))
        sent.append((options['headers']['Content-Type'], options['data']))
        return Response()

    async def get_session():
        return SimpleNamespace(post=post)

    monkeypatch.setattr(audio, 'get_session', get_session)
    monkeypatch.setattr(audio, 'AIOHTTP_CLIENT_TIMEOUT', configured)
    monkeypatch.setattr(audio, 'BYPASS_PYDUB_PREPROCESSING', True)
    monkeypatch.setitem(Config.DEFAULTS, 'audio.stt.supported_content_types', ['audio/wav'])
    monkeypatch.setitem(Config.DEFAULTS, 'audio.stt.engine', 'deepgram')
    response = upload(name='voice.wav', mime='audio/wav', data=raw.getvalue())
    assert response.status_code == 200 and len(sent) == 1
    assert sent[0][0] in ('audio/wav', 'audio/x-wav') and sent[0][1] == raw.getvalue()
    assert _text(next(tmp_path.rglob('index'))) == [('spoken text',)]
    assert upload(response.json()['receipt']).status_code == 204
    _no_payload(tmp_path)
    assert session_pool._session is previous
    (limit,) = limits
    assert limit and 0 < limit.connect <= limit.total < float('inf') and 0 < limit.sock_read <= limit.total
    if configured:
        assert limit.total <= configured
    path = tmp_path / 'ordinary.wav'
    path.write_bytes(raw.getvalue())
    assert run(audio.transcribe(None, str(path))) == {'text': 'spoken text'}
    assert limits[-1] is None and session_pool._session is previous


@pytest.mark.parametrize('phase', ['registration', 'indexed'])
def test_cancel_finds_work_after_process_exit(upload, selection, tmp_path, phase):
    author, reader, target, *_ = selection
    # Inherit backend/conftest.py's isolated static paths. Die before either atomic move.
    worker = """
import os, sys
from pathlib import Path
from open_webui.test.ocu_harness import session_test_client, _session_headers
from open_webui import env
from open_webui.internal.db import engine as database
from open_webui.models.agent_knowledge_config import AgentKnowledgeConfig
from open_webui.models.config import Config
from open_webui.models.files import File
user_id, url, root, phase = sys.argv[1:]
env.DATA_DIR = Path(root)
Config.PERSISTENT_ENABLED = False
with session_test_client() as client:
    headers = _session_headers(user_id)
    headers['If-Match'] = client.get(url, headers=headers).headers['etag']
    headers['Idempotency-Key'] = '../key'
    operation = 'replace' if phase == 'registration' else 'rename'
    move = getattr(os, operation)
    def interrupt(src, dst, *args, **kw):
        if phase == 'registration' and Path(src).name == 'record.pending':
            os._exit(73)
        if Path(src).is_dir() and (Path(src) / 'index').is_file():
            os._exit(73)
        return move(src, dst, *args, **kw)
    setattr(os, operation, interrupt)
    client.post(url + '/uploads', files={'file': ('a.txt', b'aborted', 'text/plain')}, headers=headers)
"""
    args = [sys.executable, '-c', worker, reader.id, uploads.agents._url(target), str(tmp_path), phase]
    interrupted = subprocess.run(args, cwd=Path(__file__).resolve().parents[3], capture_output=True, timeout=120)
    assert interrupted.returncode == 73
    if phase == 'registration':
        pending = next(tmp_path.rglob('record.pending'))
        assert list(pending.parent.iterdir()) == [pending]
    else:
        assert _text(next(tmp_path.rglob('index'))) == [('aborted',)]
    assert upload(actor=author).status_code == 200
    assert upload('').status_code == 204
    assert not list(tmp_path.rglob('*.work'))
    assert [p.read_bytes() for p in tmp_path.rglob('original')] == [b'private needle']
    assert [_text(p) for p in tmp_path.rglob('index')] == [[('private needle',)]]
    assert upload().status_code == 409


@pytest.mark.parametrize('retry', ['delete', 'racing_post'])
def test_retry_after_work_cleanup_failed(upload, tmp_path, monkeypatch, retry):
    connect, unlink = sqlite3.connect, os.unlink
    cancelled = []

    def cancel(path, *args, **kw):
        if Path(path).name == 'index':
            cancelled.append(upload('').status_code)
        return connect(path, *args, **kw)

    def refuse(path, *args, **kw):
        if Path(path).name == 'original':
            raise OSError('unavailable')
        return unlink(path, *args, **kw)

    with monkeypatch.context() as patch:
        patch.setattr(sqlite3, 'connect', cancel)
        patch.setattr(os, 'unlink', refuse)
        response = upload()
    assert cancelled == [204] and response.status_code == 500
    assert next(tmp_path.rglob('original')).read_bytes() == b'private needle'
    if retry == 'racing_post':
        # DELETE observes a live owner even if it acquired the lock solely to reject a replay.
        lock = fcntl.flock

        def cancel_while_locked(handle, flags):
            lock(handle, flags)
            if hasattr(handle, 'name') and str(handle.name).endswith('.lock'):
                with ThreadPoolExecutor(1) as pool:
                    cancelled.append(pool.submit(upload, '').result(timeout=10).status_code)

        with monkeypatch.context() as patch:
            patch.setattr(fcntl, 'flock', cancel_while_locked)
            assert upload().status_code == 409
        assert cancelled == [204, 204]
        _no_payload(tmp_path)
    assert upload('').status_code == 204 and upload().status_code == 409
    _no_payload(tmp_path)


@pytest.mark.parametrize(
    'engine,value',
    [
        ('paddleocr_vl', None),
        ('paddleocr_vl', []),
        ('paddleocr_vl', False),
        ('mistral_ocr', {}),
        ('mistral_ocr', ['invalid']),
        ('mistral_ocr', 1),
    ],
)
def test_raw_ocr_page_must_be_text_before_conversion(service, upload, tmp_path, engine, value):
    def reply(text):
        if engine == 'paddleocr_vl':
            return {'result': {'layoutParsingResults': [{'markdown': {'text': text}}]}}
        return {'pages': [{'index': 0, 'markdown': text}]}

    service(engine, reply(value))
    if value is None or value == 1:
        # The ordinary loader still uses its historical coercion behavior.
        path = tmp_path / 'ordinary.pdf'
        path.write_bytes(PDF['data'])
        ordinary = build_loader_from_config(None, run(get_loader_config()))
        docs = ordinary.load(path.name, PDF['mime'], str(path))
        assert docs[0].page_content == ('None' if value is None else '1')
    failed = upload(**PDF)
    assert failed.status_code in (400, 502) and 'receipt' not in failed.text
    _no_payload(tmp_path)
    service(engine, reply('None'))
    assert upload(**PDF).status_code == 200
    assert _text(next(tmp_path.rglob('index'))) == [('None',)]


@pytest.mark.parametrize('poll', [False, True])
@pytest.mark.parametrize(
    'output,bad',
    [('json', ''), ('json', '  '), ('json', []), ('json', {'pages': [None]}), ('html', False), ('markdown', {})],
)
def test_raw_marker_output_must_contain_text(service, upload, tmp_path, monkeypatch, output, bad, poll):
    monkeypatch.setattr(datalab_marker, 'time', SimpleNamespace(sleep=lambda seconds: None))
    monkeypatch.setitem(Config.DEFAULTS, 'rag.datalab_marker_output_format', output)

    def reply(value):
        def respond(options):
            if not poll:
                return {'success': True, 'output': value}
            if 'files' in options:
                return {'success': True, 'request_check_url': 'https://parser.invalid/poll'}
            return {'success': True, 'status': 'complete', output: value}

        return respond

    service('datalab_marker', reply(bad))
    if output == 'json' and bad == '' and not poll:
        path = tmp_path / 'ordinary.pdf'
        path.write_bytes(PDF['data'])
        ordinary = build_loader_from_config(None, run(get_loader_config()))
        assert ordinary.load(path.name, PDF['mime'], str(path))[0].page_content == '""'
    failed = upload(**PDF)
    assert failed.status_code in (400, 502) and 'receipt' not in failed.text
    _no_payload(tmp_path)
    valid = {'pages': [{'text': 'None'}]} if output == 'json' else 'None'
    service('datalab_marker', reply(valid))
    assert upload(**PDF).status_code == 200
    expected = json.dumps(valid, indent=2) if output == 'json' else valid
    assert _text(next(tmp_path.rglob('index'))) == [(expected,)]


@pytest.mark.parametrize('obstacle', ['empty', 'partial', 'extra', 'symlink', 'hardlink', 'registered'])
def test_interrupted_registration_recovers_only_with_no_payload(upload, tmp_path, selection, monkeypatch, obstacle):
    _, _, _, ordinary, *_ = selection
    replace = os.replace
    interrupted = []
    held = tmp_path / 'protected'
    held.write_text('never touch')

    def interrupt(source, target):
        pending = Path(source)
        if pending.name != 'record.pending' or interrupted:
            return replace(source, target)
        interrupted.append(pending)
        written = 0 if obstacle == 'empty' else 24
        pending.write_bytes(pending.read_bytes()[:written])
        if obstacle == 'extra':
            (pending.parent / 'original').write_text('unverifiable')
        elif obstacle in ('symlink', 'hardlink'):
            pending.unlink()
            if obstacle == 'symlink':
                pending.symlink_to(held)
            else:
                pending.hardlink_to(held)
        elif obstacle == 'registered':
            with database.begin() as db:
                db.execute(update(File).filter_by(id=ordinary).values(path=str(pending)))
        raise OSError('interrupted first registration')

    with monkeypatch.context() as patch:
        patch.setattr(os, 'replace', interrupt)
        failed = upload()
    assert failed.status_code in (409, 500) and 'receipt' not in failed.text
    (pending,) = interrupted
    if obstacle not in ('empty', 'partial'):
        assert upload().status_code in (409, 500) and pending.exists()
        assert held.read_text() == 'never touch'
        if obstacle == 'extra':
            original = pending.parent / 'original'
            assert original.read_text() == 'unverifiable'
            original.unlink()
        elif obstacle == 'registered':
            with database.begin() as db:
                db.execute(update(File).filter_by(id=ordinary).values(path=None))
        else:
            pending.unlink()
            pending.touch()
    assert upload().status_code == 200 and not pending.exists()
    assert _text(next(tmp_path.rglob('index'))) == [('private needle',)]


@pytest.mark.parametrize('change', ['pending', 'deleted'])
@pytest.mark.parametrize('failure', [False, True])
def test_cancelled_work_is_cleaned_after_account_loss(upload, selection, tmp_path, monkeypatch, change, failure):
    other, reader, *_ = selection
    retained = upload(actor=other, data=b'other operation').json()
    connect, observed = sqlite3.connect, []

    def change_account(path, *args, **kwargs):
        if Path(path).name == 'index':
            observed.append(upload('').status_code)
            if change == 'pending':
                assert run(Users.update_user_role_by_id(reader.id, 'pending'))
            else:
                assert run(Users.delete_user_by_id(reader.id))
            if failure:
                raise sqlite3.OperationalError('interrupted extraction')
        return connect(path, *args, **kwargs)

    with monkeypatch.context() as patch:
        patch.setattr(sqlite3, 'connect', change_account)
        result = upload()
    assert observed == [204]
    assert result.status_code == (500 if failure else 401) and 'receipt' not in result.text
    assert not list(tmp_path.rglob('*.work'))
    assert [p.read_bytes() for p in tmp_path.rglob('original')] == [b'other operation']
    for token in (None, '', retained['receipt']):
        assert upload(token).status_code == 401
    assert upload(actor=other, data=b'other operation').json() == retained
    assert upload(retained['receipt'], actor=other).status_code == 204
    _no_payload(tmp_path)


@pytest.mark.parametrize(
    'engine,body',
    [
        ('paddleocr_vl', dict(PAGES, errorCode=1)),
        ('mistral_ocr', dict(MISTRAL, error='failed')),
        ('datalab_marker', {'success': True, 'error': 'failed', 'output': 'not a result'}),
        ('docling', {'status': 'failure', 'document': {'md_content': 'not a result'}}),
        ('external', {'success': False, 'page_content': 'not a result', 'metadata': {}}),
        ('mineru', {'results': {'item': {'md_content': 'not a result', 'error': 'failed'}}}),
        ('tika', {'error': 'failed', 'X-TIKA:content': 'not a result'}),
    ],
)
def test_explicit_failure_beats_nonempty_output(service, upload, tmp_path, monkeypatch, engine, body):
    monkeypatch.setitem(Config.DEFAULTS, 'rag.mineru_api_mode', 'local')
    service(engine, body)
    refused = upload(**PDF)
    assert refused.status_code in (400, 502) and 'receipt' not in refused.text
    _no_payload(tmp_path)
    service('paddleocr_vl', PAGES)
    assert upload(**PDF).status_code == 200
    assert _text(next(tmp_path.rglob('index'))) == [('recovered',)]


@pytest.mark.parametrize('state', ['foreign', 'binary', 'referenced'])
def test_cancel_does_not_discard_an_untrusted_or_referenced_pending_record(upload, selection, monkeypatch, state):
    _, _, target, _, _, refs = selection
    staged = []

    def save_choice(items):
        with database.begin() as db:
            db.execute(update(AgentKnowledgeConfig).filter_by(agent_id=target).values(knowledge=items))

    def interrupt(source, destination):
        pending = Path(source)
        original = pending.read_bytes()
        staged.append((pending, original))
        record = json.loads(original)
        if state == 'referenced':
            save_choice([{'type': 'file', 'id': record['file_id']}])
        elif state == 'foreign':
            pending.write_text(json.dumps(dict(record, receipt='other operation')))
        else:
            pending.write_bytes(b'\x00unidentified payload')
        raise OSError('interrupted')

    with monkeypatch.context() as patch:
        patch.setattr(Path, 'replace', interrupt)
        assert upload().status_code in (409, 500)
    ((pending, original),) = staged
    assert pending.exists() and upload('').status_code in (409, 500) and pending.exists()
    save_choice(refs)
    pending.write_bytes(original)
    assert upload('').status_code == 204 and not pending.exists()
    assert upload().status_code == 409


def test_second_registration_failure_uses_existing_record_for_cleanup(upload, tmp_path, monkeypatch):
    replace = os.replace
    indexed = []

    def interrupt(source, target):
        if Path(source).name == 'record.pending' and Path(target).exists():
            indexed.extend(_text(Path(source).parent / 'index'))
            raise OSError('interrupted second registration')
        return replace(source, target)

    with monkeypatch.context() as patch:
        patch.setattr(os, 'replace', interrupt)
        assert upload().status_code == 500
    assert indexed == [('private needle',)]
    _no_payload(tmp_path)
    assert upload().status_code == 200
    assert upload('').status_code == 204 and upload().status_code == 409
