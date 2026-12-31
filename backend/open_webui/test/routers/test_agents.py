"""Personal knowledge through real sessions and persisted grants (#1447, #1448)."""

import asyncio
from asyncio import run
from contextlib import contextmanager
from urllib.parse import quote
from uuid import uuid4

import pytest
from open_webui import config
from open_webui.constants import ERROR_MESSAGES
from open_webui.internal.db import async_engine, engine
from open_webui.models.access_grants import AccessGrants
from open_webui.models.agent_knowledge_config import AgentKnowledgeConfig as Choice
from open_webui.models.config import Config
from open_webui.models.files import File
from open_webui.models.groups import Group, Groups
from open_webui.models.knowledge import Knowledge
from open_webui.models.models import Model, ModelForm, Models
from open_webui.models.notes import Note
from open_webui.models.users import Users
from open_webui.test.ocu_harness import _session_headers, get_client
from open_webui.test.routers import test_models_access_update as routes
from sqlalchemy import delete, event, insert, select, update
from sqlalchemy.dialects import postgresql
from sqlalchemy.exc import OperationalError
from sqlalchemy.util.concurrency import await_only

made, denied = routes.made, routes.denied
MODE = {'knowledgeMode': 'user'}


def _url(target):
    return f'/api/v1/agents/{quote(target, safe="")}/knowledge'


def _get(user, target, **params):
    headers = _session_headers(user.id) if user else {}
    return get_client().get(_url(target), headers=headers, params=params)


def _ok(response, items=(), count=0):
    assert response.status_code == 200
    assert response.json() == {'knowledge': list(items), 'unavailable_count': count}
    assert 'no-store' in response.headers['cache-control']
    if response.request.method == 'PUT':
        return
    tag = response.headers['etag']
    assert tag.startswith('"') and tag.endswith('"') and len(tag) > 2
    return tag


def _save(user, target, items):
    with engine.begin() as db:
        db.execute(insert(Choice).values(user_id=user.id, agent_id=target, knowledge=items, updated_at=11))


def _stored(target):
    with engine.connect() as db:
        return db.execute(select(Choice).filter_by(agent_id=target).order_by(Choice.user_id)).all()


def test_global_caching_cannot_cache_personal_results_or_refusals(made, monkeypatch, client):
    monkeypatch.setenv('CACHE_CONTROL', 'public, max-age=600')
    monkeypatch.setenv('XCONTENT_TYPE', 'nosniff')
    monkeypatch.setattr(client.app, 'middleware_stack', None)  # Rebuild with this process's test settings.
    assert client.get('/health').headers['cache-control'] == 'public, max-age=600'
    owner = routes._user(made)
    target = routes._row(made, owner, base='llm', meta=MODE).id
    bundled = routes._row(made, owner, base='llm').id
    responses = [_get(owner, target), _get(None, target), _get(routes._user(made), target), _get(owner, bundled)]
    assert [r.status_code for r in responses] == [200, 401, 404, 409]
    assert all(r.headers['x-content-type-options'] == 'nosniff' for r in responses)
    assert {r.headers['cache-control'] for r in responses} == {'private, no-store'}


def test_identity_and_visibility_precede_mode(made, monkeypatch):
    owner, admin, employee = (routes._user(made, role) for role in ('user', 'admin', 'user'))
    target = routes._row(made, owner, base='llm', meta=MODE).id
    assert _get(None, target).status_code == 401
    assert _get(routes._user(made, 'pending'), target).status_code == 401
    assert _put(None, target).status_code == _put(routes._user(made, 'pending'), target).status_code == 401
    _ok(_get(owner, target))
    monkeypatch.setattr(config, 'BYPASS_ADMIN_ACCESS_CONTROL', True)
    _ok(_get(admin, target))
    monkeypatch.setattr(config, 'BYPASS_ADMIN_ACCESS_CONTROL', False)
    assert _get(admin, target).status_code == 404
    assert _stored(target) == []
    llm = routes._row(made, employee, meta=MODE).id
    disabled = routes._row(made, employee, base=llm, meta=MODE).id
    with engine.begin() as db:
        db.execute(update(Model).filter_by(id=disabled).values(is_active=False))
    hidden = routes._row(made, owner, base=llm).id
    for key in (target, llm, disabled, hidden, str(uuid4())):
        response = _get(employee, key)
        assert (response.status_code, response.json()) == (404, {'detail': ERROR_MESSAGES.NOT_FOUND})
        assert 'etag' not in response.headers
        assert _put(employee, key).status_code == 404
    for meta in ({}, {'knowledgeMode': 'bundled'}, {'knowledgeMode': 'USER'}):
        bundled = routes._row(made, owner, base=llm, grants=routes.PUBLIC, meta=meta)
        assert _get(employee, bundled.id).status_code == 409
        assert _put(employee, bundled.id).status_code == 409


@pytest.mark.parametrize('write', [False, True])
def test_encoded_legacy_agent_keeps_its_tag_until_recreation(made, write):
    owner, reader = routes._user(made), routes._user(made, publisher=True)
    target = f'team/组 %/{uuid4()}'.ljust(256, 'a')
    made['models'].append(target)
    shares = [{**routes._read(made['groups'][0]), 'principal_type': 'group'}]
    form = ModelForm(id=target, name='one', base_model_id='llm', meta=MODE, params={}, access_grants=shares)
    assert run(Models.insert_new_model(form, owner.id))
    if not write:
        with engine.begin() as db:
            db.execute(update(Model).filter_by(id=target).values(meta=MODE))
    _save(reader, target, [])
    before = _stored(target)
    tag = _ok(_get(reader, target))
    assert all(value not in tag for value in (target, 'initial:', owner.id))
    if write:
        tag = _ok(_get(owner, target))
        _ok(_put(owner, target, tag))
    for mode in ('bundled', 'user'):
        form.name = 'edited'
        form.meta.knowledgeMode = mode
        assert run(Models.update_model_by_id(target, form))
        response = _put(owner, target, tag) if write else _get(reader, target)
        if mode == 'bundled':
            assert response.status_code == 409
        else:
            if write:
                _ok(response)
                response = _get(owner, target)
            assert _ok(response) == tag
    if not write:
        assert _stored(target) == before
    assert run(Models.delete_model_by_id(target))
    assert run(Models.insert_new_model(form, owner.id))
    replacement = _ok(_get(reader, target))
    assert replacement != tag and run(Models.get_model_meta_by_id(target))[0]['_agent_generation'] not in replacement
    assert _put(owner, target, tag).status_code == 412
    assert _stored(target) == []


@pytest.fixture
def selection(made, denied):
    author, reader = routes._user(made), routes._user(made, publisher=True)
    target = routes._row(made, author, base='llm', grants=[routes._read(reader.id)], meta=MODE).id
    key = str(uuid4())
    details = dict(id=key, user_id=author.id, created_at=1, updated_at=1)
    grant = {**routes._read(made['groups'][0]), 'principal_type': 'group'}
    denied['features', 'notes'] = True
    with engine.begin() as db:
        db.execute(insert(Knowledge).values(**details, name='Library', description='private'))
        db.execute(insert(Note).values(**details, title='Note', data={'content': 'private'}))
        db.execute(insert(File).values(**details, filename='file.txt', data={'status': 'completed'}))
    try:
        run(AccessGrants.set_access_grants('knowledge', key, [grant]))
        run(AccessGrants.set_access_grants('note', key, [routes._read(reader.id)]))
        refs = [{'type': kind, 'id': key} for kind in ('collection', 'note', 'file')]
        _save(reader, target, refs)
        yield author, reader, target, key, grant, refs
    finally:
        for kind in ('knowledge', 'note'):
            run(AccessGrants.revoke_all_access(kind, key))
        with engine.begin() as db:
            for model in (Note, File, Knowledge):
                db.execute(delete(model).filter_by(id=key))


def _named(refs):
    return [{**ref, 'name': name} for ref, name in zip(refs, ('Library', 'Note', 'file.txt'), strict=True)]


def test_only_current_names_survive_revocation_and_recovery_in_order(selection, denied):
    _, reader, target, key, group, refs = selection
    library, note, file = _named(refs)
    before = _stored(target)
    tag = _ok(_get(reader, target), [library, note], 1)
    with engine.begin() as db:
        db.execute(update(File).filter_by(id=key).values(meta={'collection_name': key}))
    _ok(_get(reader, target), [library, note, file])
    run(AccessGrants.revoke_all_access('knowledge', key))
    _ok(_get(reader, target), [note], 2)
    denied['features', 'notes'] = False
    _ok(_get(reader, target), [], 3)
    run(AccessGrants.set_access_grants('knowledge', key, [group]))
    denied['features', 'notes'] = True
    with engine.begin() as db:
        db.execute(update(Knowledge).filter_by(id=key).values(name='Now'))
    assert _ok(_get(reader, target), [{**library, 'name': 'Now'}, note, file]) == tag
    run(AccessGrants.revoke_all_access('note', key))
    with engine.begin() as db:
        db.execute(delete(Knowledge).filter_by(id=key))
    _ok(_get(reader, target), [], 3)
    assert _stored(target) == before


def test_users_and_agents_never_borrow_choices_or_permissions(selection, made, denied, monkeypatch):
    author, reader, target, key, _, refs = selection
    admin = routes._user(made, 'admin')
    monkeypatch.setattr(config, 'BYPASS_ADMIN_ACCESS_CONTROL', True)
    _ok(_get(author, target, user_id=reader.id))
    _ok(_get(admin, target, user_id=reader.id))
    other = routes._row(made, reader, base='llm', meta=MODE).id
    _ok(_get(reader, other))
    _save(author, target, [refs[2]])
    _save(admin, target, refs)
    _save(reader, other, [refs[0]])
    before = _stored(target)
    denied['features', 'notes'] = False
    library, note, file = _named(refs)
    _ok(_get(admin, target), [library, note, file])
    _ok(_get(author, target), [file])
    _ok(_get(reader, target), [library], 2)
    _ok(_get(reader, other), [library])
    for state in ('pending', 'failed', None):
        with engine.begin() as db:
            db.execute(update(File).filter_by(id=key).values(data={'status': state}))
        _ok(_get(author, target), [], 1)
        _ok(_get(admin, target), [library, note], 1)
    with engine.begin() as db:
        db.execute(delete(File).filter_by(id=key))
    _ok(_get(admin, target), [library, note], 1)
    assert _stored(target) == before


@pytest.mark.parametrize(
    'query,table',
    [
        ('JOIN agent_knowledge_config', 'agent_knowledge_config'),
        ('SELECT access_grant.id,', 'access_grant'),
        ('JOIN knowledge_file', 'knowledge_file'),
        ('FROM note', 'note'),
        ('WHERE knowledge.id =', 'knowledge'),
    ],
)
def test_storage_fault_never_returns_stale_partial_or_empty_success(selection, query, table):
    _, reader, target, key, _, refs = selection
    before = _stored(target)
    with engine.begin() as db:
        db.execute(update(File).filter_by(id=key).values(meta={'collection_name': key}))
    items = _named(refs)

    hits = []

    def fail(_conn, _cursor, sql, _params, context, _many):
        if query in sql and (table != 'access_grant' or 'access_grant.permission =' in sql):
            source = context.compiled.statement.get_final_froms()[0]
            hits.append(getattr(source, 'right', source).name)
            raise OperationalError(sql, (), RuntimeError('private failure'))

    _ok(_get(reader, target), items)
    event.listen(async_engine.sync_engine, 'before_cursor_execute', fail)
    try:
        response = _get(reader, target)
        assert hits == [table]
        assert 500 <= response.status_code < 600
        assert response.headers.get('cache-control') == 'private, no-store'
        assert 'private' not in response.text and 'knowledge' not in response.json()
        assert 'etag' not in response.headers
    finally:
        event.remove(async_engine.sync_engine, 'before_cursor_execute', fail)
    _ok(_get(reader, target), items)
    assert _stored(target) == before


@pytest.fixture(params=[False, True])
def sharing(request, monkeypatch):
    monkeypatch.setattr('open_webui.internal.db.DATABASE_ENABLE_SESSION_SHARING', request.param)


@contextmanager
def _observe(callback, phase='before_cursor_execute'):
    event.listen(async_engine.sync_engine, phase, callback)
    try:
        yield
    finally:
        event.remove(async_engine.sync_engine, phase, callback)


def _put(user, target, tag=None, items=(), *, body=None):
    headers = _session_headers(user.id) if user else {}
    if tag is not None:
        headers['If-Match'] = tag
    return get_client().put(_url(target), json={'knowledge': list(items)} if body is None else body, headers=headers)


def test_put_rejects_bad_versions_and_malformed_choices(selection):
    _, reader, target, _, _, refs = selection
    tag, before = _get(reader, target).headers['etag'], _stored(target)
    assert _put(reader, target, items=refs).status_code == 428
    for stale in ('*', 'W/' + tag, '"other"', ''):
        response = _put(reader, target, stale, refs)
        assert response.status_code == 412 and 'etag' not in response.headers
    headers = [*_session_headers(reader.id).items(), ('If-Match', tag), ('If-Match', '"stale"')]
    assert get_client().put(_url(target), json={'knowledge': []}, headers=headers).status_code == 412
    assert _stored(target) == before

    bad = [None, {}, {'type': 'file'}, {'id': 'x'}, dict(refs[0], type='other')]
    bad.extend(dict(refs[0], id=value) for value in (None, 1, True, '', ' \t\n'))
    bad.extend({**refs[0], key: 'extra'} for key in ('name', 'content', 'collection_name', 'user_id'))
    for body in [{}, [], {'knowledge': None}, {'knowledge': {}}, {'knowledge': [], 'user_id': reader.id}]:
        assert _put(reader, target, tag, body=body).status_code == 422
    for item in bad:
        assert _put(reader, target, tag, [refs[0], item]).status_code == 422
    assert _stored(target) == before


def test_put_replaces_in_first_seen_order_and_drops_omitted_references(selection, made, monkeypatch):
    author, reader, target, key, grant, refs = selection
    admin = routes._user(made, 'admin')
    monkeypatch.setattr(config, 'BYPASS_ADMIN_ACCESS_CONTROL', True)
    other = routes._row(made, reader, base='llm', meta=MODE).id
    _save(reader, other, refs[:1])
    other_before = _stored(other)
    with engine.begin() as db:
        db.execute(update(File).filter_by(id=key).values(meta={'collection_name': key}))
    library, note, file = _named(refs)
    tag = _ok(_get(reader, target), [library, note, file])
    for actor in (admin, author):
        assert _put(actor, target, tag, body={'knowledge': [], 'user_id': reader.id}).status_code == 422
        _ok(_put(actor, target, tag, refs), [library, note, file])
    _ok(_get(reader, target), [library, note, file])
    others = [row for row in _stored(target) if row.user_id != reader.id]
    for _ in range(2):
        _ok(_put(reader, target, tag, [refs[2], *refs, refs[1]]), [file, library, note])
        assert _ok(_get(reader, target), [file, library, note]) == tag
        (row,) = [r for r in _stored(target) if r.user_id == reader.id]
        assert row.knowledge == [refs[2], *refs[:2]] and row.updated_at > 11
    run(AccessGrants.revoke_all_access('knowledge', key))
    _ok(_get(reader, target), [note], 2)
    _ok(_put(reader, target, tag, [refs[1]]), [note])
    run(AccessGrants.set_access_grants('knowledge', key, [grant]))
    _ok(_get(reader, target), [note])
    run(AccessGrants.revoke_all_access('note', key))
    _ok(_put(reader, target, tag))
    run(AccessGrants.set_access_grants('note', key, [routes._read(reader.id)]))
    _ok(_get(reader, target))
    assert [row for row in _stored(target) if row.user_id != reader.id] == others
    assert _stored(other) == other_before
    _ok(_get(reader, other), [library])
    _ok(_get(author, target), [library, note, file])
    _ok(_put(reader, target, tag, refs), [library, note, file])


def test_put_refuses_the_whole_set_without_disclosing_which_item_failed(selection, denied):
    _, reader, target, key, _, refs = selection
    tag, before = _get(reader, target).headers['etag'], _stored(target)

    def refused(item):
        response = _put(reader, target, tag, [refs[0], item])
        assert response.status_code == 403 and 'no-store' in response.headers['cache-control']
        assert not any(value in response.text for value in (key, 'file.txt', 'Library', 'Note', 'private'))
        assert _stored(target) == before
        return response.json()

    failure = refused(dict(refs[0], id=str(uuid4())))
    assert refused(refs[2]) == failure
    denied['features', 'notes'] = False
    assert refused(refs[1]) == failure
    for status in ('pending', 'failed', None):
        with engine.begin() as db:
            db.execute(update(File).filter_by(id=key).values(meta={'collection_name': key}, data={'status': status}))
        assert refused(refs[2]) == failure


@pytest.mark.parametrize('statement', ['FROM note', 'UPDATE agent_knowledge_config', '40001', '23505'])
def test_put_fault_rolls_back_and_allows_retry(selection, statement, sharing):
    _, reader, target, _, _, refs = selection
    tag, before, writes = _get(reader, target).headers['etag'], _stored(target), []

    def fail(conn, _cursor, sql, *_args):
        if statement.isdigit() and sql.startswith('UPDATE agent_knowledge_config'):
            writes.append(conn.get_transaction())
            if len(writes) == 1:
                error = RuntimeError('concurrent writer')
                error.sqlstate = statement
                raise OperationalError(sql, (), error)
        if statement in sql:
            raise OperationalError(sql, (), RuntimeError('private failure'))

    with _observe(fail, 'after_cursor_execute'):
        response = _put(reader, target, tag, refs[:2])
        if statement.isdigit():
            _ok(response, _named(refs)[:2])
            assert len(set(writes)) == 2 and _stored(target)[0].knowledge == refs[:2]
            return
        assert response.status_code == 500 and 'private' not in response.text
    assert _stored(target) == before
    _ok(_get(reader, target), _named(refs)[:2], 1)
    _ok(_put(reader, target, tag, refs[:2]), _named(refs)[:2])


def test_membership_locks_belong_to_the_request_transaction(selection, sharing):
    _, reader, target, key, grant, refs = selection
    tag, statements = _get(reader, target).headers['etag'], []

    def observe(conn, _cursor, sql, _params, context, _many):
        if 'JOIN group_member' in sql or sql.startswith('UPDATE agent_knowledge_config'):
            query = context.compiled.statement.compile(dialect=postgresql.dialect())
            statements.append((conn.get_transaction(), str(query)))
        if statements and sql.startswith('UPDATE model SET'):
            # Commit the removal and new grant independently before the second PUT gets SQLite's writer.
            assert await_only(Groups.remove_users_from_group(grant['principal_id'], [reader.id]))
            assert await_only(AccessGrants.set_access_grants('knowledge', key, [grant]))

    with _observe(observe):
        _ok(_put(reader, target, tag, refs[:1]), _named(refs)[:1])
        before = _stored(target)
        run(AccessGrants.revoke_all_access('knowledge', key))
        response = _put(reader, target, tag, refs[:1] * 2)
        assert response.status_code == 403 and 'Library' not in response.text and _stored(target) == before
        _ok(_get(reader, target), [], 1)
    (membership, put), (write, _), (_, denied), (_, get) = statements
    assert membership is write and write is not None
    assert all('FOR SHARE OF group_member' in query for query in (put, denied, get))


def _while_waiting(change, reader, target, tag, refs):
    if change in ('delete', 'recreate'):
        assert run(Models.delete_model_by_id(target))
        if change == 'recreate':
            form = ModelForm(id=target, name='other', base_model_id='llm', meta=MODE, params={})
            assert run(Models.insert_new_model(form, reader.id))
    elif change == 'mode':
        assert run(Models.update_model_by_id(target, ModelForm(**routes._form(target, 'llm'))))
    elif change == 'account':
        assert run(Users.delete_user_by_id(reader.id))
    elif change == 'owner':
        # Reproduce the committed transfer without running destructive full sync on the harness.
        with engine.begin() as db:
            meta = {**MODE, '_agent_generation': uuid4().hex}
            db.execute(update(Model).filter_by(id=target).values(user_id=reader.id, meta=meta))
            db.execute(delete(Choice).filter_by(agent_id=target))
        assert _ok(_get(reader, target)) != tag
    else:
        _ok(_put(reader, target, tag, refs[:1]), _named(refs)[:1])


@pytest.mark.parametrize('change', ['delete', 'owner', 'account', 'save', 'delete_after_save', 'mode', 'recreate'])
def test_put_serializes_with_other_writers(selection, change):
    _, reader, target, _, _, refs = selection
    tag = _get(reader, target).headers['etag']
    assert _put(reader, target).status_code == 428
    if change == 'save':
        with engine.begin() as db:
            db.execute(delete(Choice).filter_by(agent_id=target))
    interleaved, deleting = False, change == 'delete_after_save'

    def delay(_conn, _cursor, sql, *_args):
        nonlocal interleaved
        if not interleaved and sql.startswith('UPDATE model SET'):
            interleaved = True
            await_only(asyncio.wait_for(asyncio.to_thread(_while_waiting, change, reader, target, tag, refs), 10))

    with _observe(delay):
        result = run(Models.delete_model_by_id(target)) if deleting else _put(reader, target, tag, refs[:2])
    assert interleaved
    if change == 'save':
        _ok(result, _named(refs)[:2])
        _ok(_get(reader, target), _named(refs)[:2])
    elif change == 'mode':
        assert result.status_code == 409 and _stored(target)[0].knowledge == refs
    else:
        if deleting:
            assert result is True
        else:
            assert result.status_code == {'delete': 404, 'owner': 412, 'account': 401, 'recreate': 412}[change]
        assert _stored(target) == []


def test_file_binding_and_grant_require_one_snapshot(made, selection, sharing):
    owner, reader, target, _, _, refs = selection
    other = routes._row(made, owner, base='llm', meta={'knowledge': refs[2:]}).id
    form = ModelForm(**routes._form(other, 'llm', access_grants=[routes._read(reader.id)]))
    tag, before, snapshots = _get(reader, target).headers['etag'], _stored(target), []

    def observe(conn, _cursor, sql, params, *_args):
        if 'JOIN agent_knowledge_config' in sql:
            assert conn.get_execution_options().get('isolation_level') == 'SERIALIZABLE'
            snapshots.append(conn.get_transaction())
        if sql.startswith('SELECT DISTINCT access_grant.resource_id') and other in params:
            assert conn.get_transaction() is snapshots[-1]
            if len(snapshots) == 1:
                assert await_only(Models.update_model_by_id(other, form))

    with _observe(observe):
        _ok(_get(reader, target), _named(refs)[:2], 1)
        response = _put(reader, target, tag, refs[2:])
        assert response.status_code == 403 and 'file.txt' not in response.text and _stored(target) == before
        assert routes._stored(other) == ('llm', [('user', reader.id, 'read')])
        form.meta.knowledge = refs[2:]
        assert run(Models.update_model_by_id(other, form))
        _ok(_put(reader, target, tag, refs[2:]), _named(refs)[2:])


@pytest.mark.parametrize('mode', ['stored', 'memory', 'aba'])
def test_note_permission_and_grant_share_the_snapshot(selection, sharing, monkeypatch, request, mode):
    _, reader, target, key, group, refs = selection
    before, seen, read = _stored(target), {}, Config.get
    on, off = {'features': {'notes': True}}, {'features': {'notes': False}}
    # Private key, real updates. Grant changes commit on either side of SQLite's first read.
    request.addfinalizer(lambda: run(Config.delete(key)))
    monkeypatch.setattr(Config, 'PERSISTENT_ENABLED', mode == 'stored')
    monkeypatch.setitem(Config.DEFAULTS, key, off)
    monkeypatch.setattr(Config, 'get', lambda k, *a, **kw: read(key if k == 'user.permissions' else k, *a, **kw))

    def switch(_conn, _cursor, sql, *_args):
        if 'off' in order and sql == 'BEGIN':
            await_only(Config.upsert({key: off}))
            await_only(AccessGrants.set_access_grants('note', key, [routes._read(reader.id)]))
            steps.append('off')
        if 'on' in order and 'JOIN agent_knowledge_config' in sql:
            await_only(AccessGrants.revoke_all_access('note', key))
            await_only(Config.upsert({key: on}))
            steps.append('on')

    def observe(conn, _cursor, sql, *_args):
        for part in ('FROM config', 'JOIN group_member', 'FROM note', 'UPDATE agent_knowledge_config'):
            if part in sql:
                seen[part] = conn.get_transaction()

    for order in ('off', 'off-on') if mode == 'aba' else ('on',):
        if mode == 'aba':
            run(AccessGrants.revoke_all_access('note', key))
            run(Config.upsert({key: on}))
        steps = []
        with _observe(switch):
            tag = _ok(_get(reader, target), _named(refs)[:1], 2)
        assert steps == order.split('-')
        assert _put(reader, target, tag, refs[1:2]).status_code == 403 and _stored(target) == before
    run(AccessGrants.set_access_grants('note', key, [routes._read(reader.id)]))
    with _observe(observe):
        _ok(_put(reader, target, tag, refs[1:2]), _named(refs)[1:2])
    assert len(seen) == (4 if mode == 'stored' else 3) and len(set(seen.values())) == 1
    monkeypatch.setattr(Config, 'PERSISTENT_ENABLED', False)
    if mode != 'stored':
        run(Config.upsert({key: off}))
    _ok(_get(reader, target), [], 1)
    with engine.begin() as db:
        db.execute(update(Group).filter_by(id=group['principal_id']).values(permissions=on))
    _ok(_put(reader, target, tag, refs[1:2]), _named(refs)[1:2])
