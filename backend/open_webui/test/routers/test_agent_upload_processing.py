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
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from pathlib import Path
from threading import Barrier
from uuid import uuid4

import aiohttp
import pytest
import requests
from open_webui.models.config import Config
from open_webui.retrieval.loaders.datalab_marker import DatalabMarkerLoader
from open_webui.routers import audio
from open_webui.test.routers import test_agent_uploads as uploads
from PIL import Image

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


def test_cloud_output_does_not_depend_on_shared_zip_cleanup(service, upload, tmp_path, monkeypatch):
    monkeypatch.setitem(Config.DEFAULTS, 'rag.mineru_api_mode', 'cloud')
    monkeypatch.setattr(tempfile, 'tempdir', str(tmp_path))
    unlink = os.unlink

    def refuse_zip(path, *args, **kwargs):
        if Path(path).suffix == '.zip':
            raise OSError('shared file unavailable')
        return unlink(path, *args, **kwargs)

    monkeypatch.setattr(os, 'unlink', refuse_zip)
    archive = io.BytesIO()
    with zipfile.ZipFile(archive, 'w') as output:
        output.writestr('result.md', 'cloud text')
    names = []

    def extract(options):
        if 'json' in options:
            names.append(options['json']['files'][0]['name'])
            return {'code': 0, 'data': {'batch_id': 'batch', 'file_urls': ['https://upload.invalid']}}
        if 'data' in options:
            return {}
        if 'headers' in options:
            ready = {'file_name': names[0], 'state': 'done', 'full_zip_url': 'https://result.invalid'}
            return {'code': 0, 'data': {'extract_result': [ready]}}
        return archive.getvalue()

    service('mineru', extract)
    assert upload(**PDF).status_code == 200
    assert Path(names[0]).suffix == '.pdf'
    assert _text(next(tmp_path.rglob('index'))) == [('cloud text',)]
    assert upload('').status_code == 204
    assert not list(tmp_path.rglob('*.zip'))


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


def test_stt_receives_audio_and_only_transcript_is_indexed(service, upload, tmp_path, monkeypatch):
    raw = io.BytesIO()
    with wave.open(raw, 'wb') as wav:
        wav.setparams((1, 2, 8000, 0, 'NONE', ''))
        wav.writeframes(bytes(64))
    sent = []

    class Response:
        status = 200

        def raise_for_status(self):
            assert self.status == 200

        async def json(self):
            return {'results': {'channels': [{'alternatives': [{'transcript': 'spoken text'}]}]}}

    async def post(session, url, **options):
        sent.append((options['headers']['Content-Type'], options['data']))
        return Response()

    monkeypatch.setattr(aiohttp.ClientSession, 'post', post)
    monkeypatch.setattr(audio, 'BYPASS_PYDUB_PREPROCESSING', True)
    monkeypatch.setitem(Config.DEFAULTS, 'audio.stt.supported_content_types', ['audio/wav'])
    monkeypatch.setitem(Config.DEFAULTS, 'audio.stt.engine', 'deepgram')
    response = upload(name='voice.wav', mime='audio/wav', data=raw.getvalue())
    assert response.status_code == 200 and len(sent) == 1
    assert sent[0][0] in ('audio/wav', 'audio/x-wav') and sent[0][1] == raw.getvalue()
    assert _text(next(tmp_path.rglob('index'))) == [('spoken text',)]
    assert upload(response.json()['receipt']).status_code == 204
    _no_payload(tmp_path)


def test_cancel_finds_work_after_process_exit(upload, selection, tmp_path):
    author, reader, target, *_ = selection
    # Inherit backend/conftest.py's isolated static paths. The worker dies after the completed index hits disk.
    worker = """
import os, sys
from pathlib import Path
from open_webui.test.ocu_harness import session_test_client, _session_headers
from open_webui import env
from open_webui.models.config import Config
user_id, url, root = sys.argv[1:]
env.DATA_DIR = Path(root)
Config.PERSISTENT_ENABLED = False
with session_test_client() as client:
    headers = _session_headers(user_id)
    headers['If-Match'] = client.get(url, headers=headers).headers['etag']
    headers['Idempotency-Key'] = '../key'
    rename = os.rename
    def interrupt(src, dst, *args, **kw):
        if Path(src).is_dir() and (Path(src) / 'index').is_file():
            os._exit(73)
        return rename(src, dst, *args, **kw)
    os.rename = interrupt
    client.post(url + '/uploads', files={'file': ('a.txt', b'aborted', 'text/plain')}, headers=headers)
"""
    args = [sys.executable, '-c', worker, reader.id, uploads.agents._url(target), str(tmp_path)]
    interrupted = subprocess.run(args, cwd=Path(__file__).resolve().parents[3], capture_output=True, timeout=120)
    assert interrupted.returncode == 73
    assert _text(next(tmp_path.rglob('index'))) == [('aborted',)]
    assert upload(actor=author).status_code == 200
    assert upload('').status_code == 204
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
