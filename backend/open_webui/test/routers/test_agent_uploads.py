"""Personal upload and cancellation through the authenticated HTTP surface (#1449)."""

import sqlite3
from asyncio import run
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from pathlib import Path
from uuid import uuid4

import pytest
from open_webui import env
from open_webui.internal.db import engine
from open_webui.models.access_grants import AccessGrants
from open_webui.models.config import Config
from open_webui.models.files import File
from open_webui.models.models import Model, ModelForm, Models
from open_webui.test.ocu_harness import _session_headers, get_client
from open_webui.test.routers import test_agents as agents
from sqlalchemy import delete, insert, select, update

made, denied, selection = agents.made, agents.denied, agents.selection
routes = agents.routes


@pytest.fixture
def upload(selection, monkeypatch, tmp_path):
    _, reader, target, *_ = selection
    monkeypatch.setattr(env, 'DATA_DIR', tmp_path)
    monkeypatch.setattr(Config, 'PERSISTENT_ENABLED', False)
    monkeypatch.setitem(Config.DEFAULTS, 'rag.file.max_size', 1)
    monkeypatch.setitem(Config.DEFAULTS, 'rag.file.allowed_extensions', ['txt'])
    tag = agents._get(reader, target).headers['etag']

    def request(receipt=None, *, actor=reader, agent=target, version=tag, key='../key', **file):
        headers = _session_headers(actor.id) if actor else {}
        if version is not None:
            headers['If-Match'] = version
        if key is not None:
            headers['Idempotency-Key'] = key
        url = agents._url(agent) + '/uploads'
        if receipt is not None:
            return get_client().delete(url + ('/' + receipt if receipt else ''), headers=headers)
        part = (
            file.get('name', '../../secret.TXT'),
            file.get('data', b'private needle'),
            file.get('mime', 'text/plain'),
        )
        return get_client().post(url, files=[('file', part)] * file.get('count', 1), headers=headers)

    return request


def test_upload_checks_session_target_identity_and_key_in_order(upload, selection, made, denied, tmp_path):
    author, reader, target, *_ = selection
    before = agents._stored(target)
    for receipt in (None, '', 'fake'):
        assert upload(receipt, actor=None).status_code == 401
    bundled = routes._row(made, reader, base='base').id
    disabled = routes._row(made, reader, base='base', meta=agents.MODE).id
    with engine.begin() as db:
        db.execute(update(Model).filter_by(id=disabled).values(is_active=False))
    for agent in (routes._row(made, author, base='base').id, routes._row(made, reader).id, disabled, 'missing'):
        assert upload(agent=agent, version=None).status_code == 404
    assert upload(agent=bundled, version=None).status_code == 409
    for receipt in (None, ''):
        assert upload(receipt, version=None).status_code == 428
        for key in (None, '   '):
            assert upload(receipt, key=key).status_code == 422
    assert upload(version='"stale"').status_code == 412
    denied['chat', 'file_upload'] = False
    assert upload().status_code == 403
    assert agents._stored(target) == before and not list(tmp_path.rglob('original'))


def test_only_one_allowed_nonempty_file_within_limit(upload, tmp_path):
    limit = b'needle ' + b' ' * (1024**2 - 7)
    assert upload(data=limit + b'x').status_code == 413
    for invalid in [dict(data=b''), dict(name='x.exe'), dict(count=2), dict(data=b' \n')]:
        assert upload(**invalid).status_code in (400, 422)
    assert not list(tmp_path.rglob('original'))
    assert upload(data=limit).status_code == 200
    assert next(tmp_path.rglob('original')).read_bytes() == limit


def test_upload_cannot_pair_a_target_snapshot_with_a_later_grant(upload, monkeypatch):
    monkeypatch.setitem(Config.DEFAULTS, 'user.permissions', {'features': {}, 'chat': {'file_upload': False}})

    def grant(conn, cursor, sql, *args):
        if 'JOIN agent_knowledge_config' in sql:
            monkeypatch.setitem(Config.DEFAULTS, 'user.permissions', {'features': {}, 'chat': {'file_upload': True}})

    with agents._observe(grant):
        assert upload().status_code == 403
    assert upload().status_code == 200


def test_concurrent_upload_is_private_and_replayable(upload, selection, made, tmp_path):
    _, reader, _, ordinary, *_ = selection
    target = f'组 %/a/{uuid4()}'
    made['models'].append(target)
    form = ModelForm(id=target, base_model_id='base', name='agent', meta=agents.MODE, params={})
    assert run(Models.insert_new_model(form, reader.id))
    tag = agents._get(reader, target).headers['etag']
    options = dict(agent=target, version=tag)
    agents._save(reader, target, [{'type': 'file', 'id': ordinary}])
    before = agents._stored(target)
    with ThreadPoolExecutor(2) as pool:
        results = list(pool.map(lambda _: upload(**options), range(2)))
    assert [r.status_code for r in results] == [200, 200]
    result = results[0].json()
    assert set(result) == {'file_id', 'receipt'} and results[1].json() == upload(**options).json() == result
    assert upload(**options, data=b'changed').status_code == 409
    (original,) = tmp_path.rglob('original')
    (index,) = tmp_path.rglob('index')
    assert original.read_bytes() == b'private needle' and not list(tmp_path.rglob('*secret*'))
    with closing(sqlite3.connect(f'file:{index}?mode=ro', uri=True)) as db:
        matches = db.execute("SELECT body FROM documents WHERE documents MATCH 'needle'")
        assert matches.fetchall() == [('private needle',)]
    file_id, headers = result['file_id'], _session_headers(reader.id)
    assert get_client().get(f'/api/v1/files/{file_id}', headers=headers).status_code == 404
    assert get_client().get('/api/v1/files/search?filename=secret.TXT', headers=headers).status_code == 404
    query = {'collection_name': f'file-{file_id}', 'query': 'needle'}
    assert get_client().post('/api/v1/retrieval/query/doc', json=query, headers=headers).status_code == 403
    assert agents._put(reader, target, tag, [{'type': 'file', 'id': file_id}]).status_code == 403
    assert upload(result['receipt'], **options).status_code == 204
    assert not original.exists() and not index.exists() and agents._stored(target) == before
    with engine.connect() as db:
        assert db.scalars(select(File.id).where(File.id.in_([file_id, ordinary]))).all() == [ordinary]


@pytest.mark.parametrize('change', ['revoked', 'disabled', 'owner', 'delete', 'recreate'])
@pytest.mark.parametrize('by_key', [True, False])
def test_only_original_caller_can_cancel_after_change(upload, selection, change, by_key, tmp_path, denied):
    author, reader, target, *_ = selection
    response = upload()
    assert response.status_code == 200
    receipt = response.json()['receipt']
    others = [(receipt, dict(actor=author)), (receipt, dict(agent='other')), ('', dict(actor=author))]
    for forged, kwargs in [*others, (receipt[:-1] + 'z', {}), (response.json()['file_id'], {})]:
        assert upload(forged, **kwargs).status_code == 204
        assert upload().json() == response.json()
    tag = agents._get(reader, target).headers['etag']
    if change == 'revoked':
        run(AccessGrants.revoke_all_access('model', target))
    elif change == 'disabled':
        with engine.begin() as db:
            db.execute(update(Model).filter_by(id=target).values(is_active=False))
    else:
        agents._while_waiting(change, reader, target, tag, [])
    if change == 'recreate':
        version = agents._get(reader, target).headers['etag']
        assert upload(version=version, data=b'replacement').status_code == 200
    denied['chat', 'file_upload'] = False
    for token in ('' if by_key else receipt, receipt, ''):
        assert upload(token).status_code == 204
    expected = [b'replacement'] if change == 'recreate' else []
    assert [p.read_bytes() for p in tmp_path.rglob('original')] == expected
    assert len(list(tmp_path.rglob('index'))) == len(expected)


@pytest.mark.parametrize('change', ['cancel', 'recreate', 'deny', 'failure'])
def test_processing_cannot_publish_after_change(upload, selection, change, monkeypatch, tmp_path, denied):
    _, reader, target, *_ = selection
    assert upload('', key='early').status_code == 204
    assert upload(key='early').status_code == 409
    connect, events = sqlite3.connect, []

    def interleave(path, *args, **kwargs):
        if Path(path).name == 'index':
            events.append(change)
            if change == 'cancel':
                assert upload('').status_code == 204
            elif change == 'recreate':
                agents._while_waiting(change, reader, target, None, [])
            elif change == 'deny':
                denied['chat', 'file_upload'] = False
            else:
                raise sqlite3.OperationalError('private failure')
        return connect(path, *args, **kwargs)

    with monkeypatch.context() as patch:
        patch.setattr(sqlite3, 'connect', interleave)
        response = upload()
    assert events == [change]
    assert response.status_code == {'cancel': 409, 'recreate': 412, 'deny': 403, 'failure': 500}[change]
    assert 'private' not in response.text and not list(tmp_path.rglob('original')) and not list(tmp_path.rglob('index'))
    if change in ('cancel', 'failure'):
        assert upload().status_code == (409 if change == 'cancel' else 200)


@pytest.mark.parametrize('source', ['registered', 'choice', 'unknown', 'fault', 'borrowed', 'symlink'])
def test_cleanup_preserves_referenced_or_unverifiable_files(upload, selection, tmp_path, source):
    _, reader, target, *_ = selection
    response = upload()
    assert response.status_code == 200
    file_id, receipt = response.json()['file_id'], response.json()['receipt']
    original, index = next(tmp_path.rglob('original')), next(tmp_path.rglob('index'))
    registered = str(uuid4()) if source == 'borrowed' else file_id
    with engine.begin() as db:
        if source in ('borrowed', 'registered'):
            path = str(original) if source == 'borrowed' else None
            used = dict(id=registered, user_id=reader.id, filename='used', path=path, created_at=1, updated_at=1)
            db.execute(insert(File).values(**used))
        elif source == 'choice':
            ref = [{'type': 'file', 'id': file_id}]
            db.execute(update(agents.Choice).filter_by(agent_id=target).values(knowledge=ref))
        elif source == 'unknown':
            original.write_bytes(b'unknown')
        elif source == 'symlink':
            record = original.parent / 'record'
            record.symlink_to(record.rename(tmp_path / 'elsewhere'))

    def fault(conn, cursor, sql, *args):
        if source == 'fault' and 'FROM chat_file' in sql:
            raise agents.OperationalError(sql, (), RuntimeError('private failure'))

    try:
        with agents._observe(fault):
            for token in (receipt, ''):
                result = upload(token)
                expected = 409 if source in ('registered', 'choice', 'borrowed') else 500
                assert result.status_code == expected and file_id not in result.text
                assert original.exists() and index.exists()
        if source == 'fault':
            assert upload('').status_code == 204 and not original.exists() and not index.exists()
    finally:
        with engine.begin() as db:
            db.execute(delete(File).filter_by(id=registered, filename='used', user_id=reader.id))


def _staged_contents(folder):
    return {path.name: path.read_bytes() for path in folder.iterdir()}


@pytest.mark.parametrize('failure', ['original', 'index'])
@pytest.mark.parametrize('first', ['receipt', 'key'])
@pytest.mark.parametrize('retry', ['receipt', 'key'])
def test_interrupted_cancel_recovers_only_the_original_upload(
    upload, selection, tmp_path, monkeypatch, failure, first, retry
):
    _, reader, target, *_ = selection
    tag = agents._get(reader, target).headers['etag']
    response = upload()
    assert response.status_code == 200
    old = response.json()
    (folder,) = (path.parent for path in tmp_path.rglob('record'))
    marker = folder.with_suffix('.cancelled')
    remaining = _staged_contents(folder)
    assert not marker.exists() and set(remaining) == {'original', 'index', 'record'}
    if failure == 'index':
        del remaining['original']

    def cancel(method):
        if method == 'receipt':
            return upload(old['receipt'], version=None, key=None)
        return upload('', version=tag)

    unlink, interrupted = Path.unlink, []

    def interrupt(path, *args, **kwargs):
        if path == folder / failure:
            interrupted.append((marker.is_file(), _staged_contents(folder)))
            raise OSError(f'private disk failure at {path}')
        return unlink(path, *args, **kwargs)

    with monkeypatch.context() as patch:
        patch.setattr(Path, 'unlink', interrupt)
        failed = cancel(first)
    assert failed.status_code == 500
    assert interrupted == [(True, remaining)]
    assert 'private disk failure' not in failed.text and str(folder) not in failed.text
    assert marker.is_file() and _staged_contents(folder) == remaining
    assert upload().status_code == 409
    assert marker.is_file() and _staged_contents(folder) == remaining

    agents._while_waiting('recreate', reader, target, tag, [])
    version = agents._get(reader, target).headers['etag']
    assert version != tag
    replacement = dict(version=version, data=b'replacement')
    created = upload(**replacement)
    assert created.status_code == 200
    new = created.json()
    assert new['file_id'] != old['file_id'] and new['receipt'] != old['receipt']
    (current,) = (path.parent for path in tmp_path.rglob('record') if path.parent != folder)
    expected = _staged_contents(current)
    assert set(expected) == {'original', 'index', 'record'} and expected['original'] == b'replacement'
    assert marker.is_file() and _staged_contents(folder) == remaining

    for method in (retry, 'receipt', 'key'):
        assert cancel(method).status_code == 204
        assert marker.is_file() and not folder.exists()
        assert _staged_contents(current) == expected
        replay = upload(**replacement)
        assert replay.status_code == 200 and replay.json() == new
