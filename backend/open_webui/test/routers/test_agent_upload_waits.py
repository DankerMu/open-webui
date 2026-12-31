"""Stalled extraction through real loaders, sessions, file locks and the HTTP boundary."""

import asyncio
import fcntl
import math
import os
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from threading import Event, current_thread
from types import SimpleNamespace

import httpx
import pytest
import requests
from open_webui.models.config import Config
from open_webui.retrieval.loaders import datalab_marker, mineru, mistral
from open_webui.retrieval.utils import build_loader_from_config, get_loader_config
from open_webui.test.ocu_harness import _session_headers, get_client
from open_webui.test.routers import test_agent_upload_processing as processing
from open_webui.test.routers import test_agents

made, denied, selection = processing.made, processing.denied, processing.selection
upload, service = processing.upload, processing.service
PDF = processing.PDF


def _finite(timeout):
    connect, read = timeout if isinstance(timeout, tuple) else (timeout, timeout)
    return all(value and math.isfinite(value) and value > 0 for value in (connect, read))


@pytest.mark.parametrize(
    'engine,reply',
    [
        ('external', {'page_content': 'result', 'metadata': {}}),
        ('tika', {'X-TIKA:content': 'result'}),
        ('docling', {'document': {'md_content': 'result'}}),
        ('datalab_marker', {'success': True, 'status': 'complete', 'markdown': 'result'}),
        ('paddleocr_vl', processing.PAGES),
        ('mineru', {'results': {'file': {'md_content': 'result'}}}),
    ],
)
def test_private_calls_bound_connect_and_read_without_changing_ordinary_upload(
    engine, reply, tmp_path, service, upload, monkeypatch
):
    monkeypatch.setattr(datalab_marker, 'time', SimpleNamespace(sleep=lambda seconds: None))
    monkeypatch.setitem(Config.DEFAULTS, 'rag.mineru_api_timeout', None)
    monkeypatch.setitem(Config.DEFAULTS, 'rag.mineru_api_mode', 'local')
    seen = []

    def respond(options):
        seen.append(options.get('timeout'))
        if engine == 'datalab_marker' and 'files' in options:
            return {'success': True, 'request_check_url': 'https://parser.invalid/status'}
        return reply

    service(engine, respond)
    path = tmp_path / 'ordinary.pdf'
    path.write_bytes(PDF['data'])
    ordinary = build_loader_from_config(None, asyncio.run(get_loader_config()))
    assert ordinary.load(path.name, PDF['mime'], str(path))[0].page_content
    expected = 2 if engine == 'datalab_marker' else 1
    assert seen == [None] * expected
    seen.clear()
    assert upload(**PDF).status_code == 200
    assert len(seen) == expected and all(_finite(timeout) for timeout in seen)


def _stall(service):
    entered, release, stopped = Event(), Event(), Event()
    timeouts = []

    def wait(options):
        timeouts.append(options.get('timeout'))
        entered.set()
        try:
            if not release.wait(15):
                raise RuntimeError('test safety limit')
            if _finite(timeouts[-1]):
                raise requests.ReadTimeout('private endpoint')
            return {'page_content': 'late', 'metadata': {}}
        finally:
            stopped.set()

    service('external', wait)
    return entered, release, stopped, timeouts


def _assert_owned(tmp_path):
    (work,) = tmp_path.glob('agent-uploads/*.work')
    assert (work / 'original').read_bytes() == PDF['data']
    assert next(work.glob('*.pdf')).read_bytes() == PDF['data']
    with work.with_suffix('.lock').open('a') as lock, pytest.raises(BlockingIOError):
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)


def test_cancelled_replays_do_not_wait_for_stalled_owner(service, upload, tmp_path, selection, monkeypatch):
    other = selection[0]
    retained = upload(actor=other, data=b'other').json()
    entered, release, stopped, timeouts = _stall(service)
    flock, waiting = fcntl.flock, Event()

    def observe(handle, flags):
        try:
            return flock(handle, flags)
        except BlockingIOError:
            waiting.set()
            raise

    monkeypatch.setattr(fcntl, 'flock', observe)
    with ThreadPoolExecutor(3) as pool:
        owner = pool.submit(upload, **PDF)
        try:
            assert entered.wait(5)
            waiter = pool.submit(upload, **PDF)
            assert waiting.wait(5)
            assert upload('').status_code == 204
            replay = pool.submit(upload, **PDF)
            assert replay.result(timeout=3).status_code == 409
            assert waiter.result(timeout=3).status_code == 409
            assert not stopped.is_set() and not owner.done()
            _assert_owned(tmp_path)
        finally:
            release.set()
        response = owner.result(timeout=5)
    assert response.status_code == 409 and 'private endpoint' not in response.text
    assert stopped.is_set() and len(timeouts) == 1 and _finite(timeouts[0])
    assert not list(tmp_path.rglob('*.work'))
    assert [processing._text(p) for p in tmp_path.rglob('index')] == [[('other',)]]
    assert upload(retained['receipt'], actor=other).status_code == 204
    processing._no_payload(tmp_path)


@pytest.mark.parametrize('deleted', [False, True])
async def test_cancelled_request_waits_for_worker_before_cleanup(
    service, upload, tmp_path, selection, monkeypatch, deleted
):
    _, reader, target, *_ = selection
    entered, release, stopped, timeouts = _stall(service)
    removed, unlink = Event(), os.unlink

    def observe(path, *args, **kwargs):
        if Path(path).name == 'original' and not stopped.is_set():
            removed.set()
        return unlink(path, *args, **kwargs)

    monkeypatch.setattr(os, 'unlink', observe)
    url = test_agents._url(target)
    headers = _session_headers(reader.id)
    headers.update({'If-Match': test_agents._get(reader, target).headers['etag'], 'Idempotency-Key': '../key'})
    transport = httpx.ASGITransport(app=get_client().app)
    async with httpx.AsyncClient(transport=transport, base_url='http://testserver') as client:
        files = {'file': (PDF['name'], PDF['data'], PDF['mime'])}
        owner = asyncio.create_task(client.post(url + '/uploads', headers=headers, files=files))
        try:
            assert await asyncio.to_thread(entered.wait, 5)
            if deleted:
                assert (await asyncio.to_thread(upload, '')).status_code == 204
            owner.cancel()
            await asyncio.sleep(0)
            owner.cancel()
            assert not await asyncio.to_thread(removed.wait, 0.25)
            assert not owner.done()
            _assert_owned(tmp_path)
        finally:
            release.set()
            await asyncio.wait_for(asyncio.gather(owner, return_exceptions=True), timeout=5)
    assert stopped.is_set() and owner.cancelled() and _finite(timeouts[0])
    assert not removed.is_set()
    processing._no_payload(tmp_path)
    service('external', {'page_content': 'recovered', 'metadata': {}})
    retry = await asyncio.to_thread(upload, **PDF)
    assert retry.status_code == (409 if deleted else 200)


@pytest.mark.parametrize('engine', ['datalab_marker', 'mistral_ocr', 'mineru'])
def test_cancel_stops_another_poll_or_retry(engine, service, upload, tmp_path, monkeypatch):
    for module in (datalab_marker, mineru, mistral):
        monkeypatch.setattr(module, 'time', SimpleNamespace(sleep=lambda seconds: None, time=lambda: 0))
    monkeypatch.setitem(Config.DEFAULTS, 'rag.mineru_api_mode', 'cloud')
    attempts, names, cancelled = [], [], []

    def respond(options):
        if engine == 'datalab_marker' and 'files' in options:
            return {'success': True, 'request_check_url': 'https://parser.invalid/status'}
        if engine == 'mineru':
            if 'json' in options:
                names.append(options['json']['files'][0]['name'])
                return {'code': 0, 'data': {'batch_id': 'batch', 'file_urls': ['https://upload.invalid']}}
            if 'data' in options:
                return {}
        attempts.append(options.get('timeout'))
        if len(attempts) > 1:
            raise RuntimeError('unexpected second poll')
        cancelled.append(upload('').status_code)
        if engine == 'mistral_ocr':
            raise requests.ReadTimeout('unavailable')
        if engine == 'mineru':
            item = {'file_name': names[0], 'state': 'running'}
            return {'code': 0, 'data': {'extract_result': [item]}}
        return {'status': 'running', 'success': True}

    service(engine, respond)
    response = upload(**PDF)
    assert cancelled == [204] and len(attempts) == 1 and _finite(attempts[0])
    assert response.status_code == 409
    processing._no_payload(tmp_path)


@pytest.mark.parametrize('cancel', [False, True])
def test_private_document_intelligence_stops_polling_on_cancel(upload, tmp_path, monkeypatch, cancel):
    import io
    import json
    from uuid import uuid4

    from azure.core.pipeline.transport import RequestsTransport

    monkeypatch.setitem(Config.DEFAULTS, 'rag.file.allowed_extensions', ['pdf'])
    monkeypatch.setitem(Config.DEFAULTS, 'rag.content_extraction_engine', 'document_intelligence')
    monkeypatch.setitem(Config.DEFAULTS, 'rag.document_intelligence_endpoint', 'https://parser.invalid')
    monkeypatch.setitem(Config.DEFAULTS, 'rag.document_intelligence_key', uuid4().hex)
    monkeypatch.setitem(Config.DEFAULTS, 'rag.document_intelligence_model', 'prebuilt-layout')
    monkeypatch.setattr(RequestsTransport, 'sleep', lambda *args: None)
    calls, cancelled, threads = [], [], []

    def respond(session, method, url, **options):
        calls.append((method, options.get('timeout')))
        response = requests.Response()
        response.url = url
        response.headers['Content-Type'] = 'application/json'
        response.headers['Operation-Location'] = 'https://parser.invalid/analysis/123'
        if method == 'POST':
            response.status_code = 202
            data = {}
        else:
            threads.append(current_thread())
            response.status_code = 200
            if len(calls) == 2:
                if cancel:
                    cancelled.append(upload('').status_code)
                data = {'status': 'running'}
            else:
                data = {'status': 'succeeded', 'analyzeResult': {'content': 'extracted'}}
        response.raw = io.BytesIO(json.dumps(data).encode())
        return response

    monkeypatch.setattr(requests.Session, 'request', respond)
    response = upload(**PDF)
    assert threads and all(not thread.is_alive() for thread in threads)
    assert all(_finite(limit) for _, limit in calls)
    if cancel:
        assert cancelled == [204] and [method for method, _ in calls] == ['POST', 'GET']
        assert response.status_code == 409
    else:
        assert response.status_code == 200
        assert processing._text(next(tmp_path.rglob('index'))) == [('extracted',)]
        assert upload('').status_code == 204
    processing._no_payload(tmp_path)
