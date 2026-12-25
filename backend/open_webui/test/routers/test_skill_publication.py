"""The native access endpoint applies publication against the latest grants (#1286)."""

import pytest
from open_webui.test.routers import test_ocu_skill_delete, test_skill_management
from open_webui.test.routers.test_models_access_update import PUBLIC, _read, _send, _user
from open_webui.test.routers.test_ocu_skill_delete import _hold_first_write
from open_webui.test.routers.test_skill_management import BASE, _stored, _subject
from sqlalchemy import event
from sqlalchemy.exc import OperationalError

made = test_skill_management.made
denied = test_skill_management.denied
published = test_skill_management.published
sharing = test_ocu_skill_delete.sharing
GROUP = {'principal_type': 'group', 'principal_id': 'named-group', 'permission': 'write'}
PUBLIC_WRITE = {**_read('*'), 'permission': 'write'}


@pytest.fixture(autouse=True)
def permissions(denied):
    denied['workspace', 'skills'] = True
    denied['sharing', 'skills'] = True
    denied['sharing', 'public_skills'] = True
    denied['access_grants', 'allow_users'] = False
    denied['access_grants', 'allow_groups'] = False


def _set(user, key, body):
    return _send(user, f'{BASE}/id/{key}/access/update', body)


def _check(response, key, expected):
    assert response.status_code == 200
    saved = _stored(key)
    assert response.json() == saved.model_dump()
    grants = [(g.principal_type, g.principal_id, g.permission) for g in saved.access_grants]
    assert sorted(grants) == sorted((g['principal_type'], g['principal_id'], g['permission']) for g in expected)


@pytest.mark.parametrize(
    'body',
    [
        {},
        None,
        {'access_grants': [], 'published': True},
        {'access_grants': [], 'published': None},
        {'access_grants': None, 'published': False},
        {'access_grants': None},
        {'access_grants': {}},
        *[{'published': v} for v in (None, 0, 1, 'true', [], {})],
    ],
)
def test_exactly_one_well_typed_intent_is_required(made, published, body):
    owner, key = _subject(made, 'owner')
    before = _stored(key)
    assert _set(owner, key, body).status_code == 422
    assert _stored(key) == before and not published


@pytest.mark.usefixtures('sharing')
@pytest.mark.parametrize('relationship', ['owner', 'group', 'writer', 'admin'])
def test_publication_only_changes_wildcards_even_if_named_sharing_is_disallowed(made, denied, published, relationship):
    user, key = _subject(made, relationship)
    if relationship == 'admin':
        denied.update(dict.fromkeys(denied, False))
    named = [_read('reader'), GROUP, *[g.model_dump() for g in _stored(key).access_grants]]
    initial = named + ([PUBLIC_WRITE] if relationship == 'owner' else [])
    _check(_set(_user(made, 'admin'), key, {'access_grants': initial}), key, initial)
    before = _stored(key)
    published.clear()
    for value in (True, True, False, False):
        result = _set(user, key, {'published': value})
        _check(result, key, [*initial, *PUBLIC] if value else named)
        after = _stored(key)
        assert after.model_dump(exclude={'access_grants'}) == before.model_dump(exclude={'access_grants'})
        assert all(grant in after.access_grants for grant in before.access_grants if grant.principal_id != '*')
    assert published == [('skill.updated', key, before.name)] * 4


@pytest.mark.parametrize('permission', ['skills', 'public_skills'])
@pytest.mark.parametrize('intent', [{'published': True}, {'access_grants': PUBLIC}, {'access_grants': [PUBLIC_WRITE]}])
def test_missing_either_sharing_permission_blocks_publication_without_losing_named_grants(
    made, denied, published, permission, intent
):
    owner, key = _subject(made, 'owner')
    admin = _user(made, 'admin')
    _check(_set(admin, key, {'access_grants': [GROUP]}), key, [GROUP])
    denied['sharing', permission] = False
    before = _stored(key)
    published.clear()
    assert _set(owner, key, intent).status_code == 403
    assert _stored(key) == before and not published
    _check(_set(admin, key, {'access_grants': [GROUP, *PUBLIC]}), key, [GROUP, *PUBLIC])
    _check(_set(owner, key, {'published': False}), key, [GROUP])


def test_explicit_replacement_still_filters_disallowed_assignments(made):
    owner, key = _subject(made, 'owner')
    grants = [GROUP, _read('other'), *PUBLIC, {'principal_type': 'anyone', 'principal_id': '*', 'permission': 'read'}]
    _check(_set(owner, key, {'access_grants': grants}), key, PUBLIC)
    _check(_set(owner, key, {'access_grants': []}), key, [])


@pytest.mark.parametrize('relationship', ['anonymous', 'pending', 'reader', 'stranger', 'owner'])
def test_management_and_resource_write_rights_are_still_required(made, denied, published, relationship):
    user, key = _subject(made, relationship)
    denied['workspace', 'skills'] = relationship != 'owner'
    before = _stored(key)
    assert _set(user, key, {'published': False}).status_code == 401
    assert _stored(key) == before and not published
    assert _set(_user(made, 'admin'), 'missing', {'published': True}).status_code == 404


@pytest.mark.usefixtures('sharing')
@pytest.mark.parametrize('action', ['publish', 'withdraw', 'revoke-write', 'revoke-sharing'])
def test_delayed_publication_observes_intervening_grants_and_permissions(made, denied, action):
    user, key = _subject(made, 'writer')
    admin = _user(made, 'admin')
    write = {**_read(user.id), 'permission': 'write'}
    public = action != 'withdraw'
    _check(_set(admin, key, {'access_grants': [GROUP, write]}), key, [GROUP, write])
    _check(_set(admin, key, {'published': not public}), key, [GROUP, write] + ([] if public else PUBLIC))
    new = [{**GROUP, 'principal_id': 'replacement'}] + ([] if action == 'revoke-write' else [write])
    interim = new + ([] if public else PUBLIC)
    with _hold_first_write(_set, user, key, {'published': public}) as delayed:
        _check(_set(admin, key, {'access_grants': interim}), key, interim)
        denied['sharing', 'skills'] = action != 'revoke-sharing'
        latest = _stored(key)
    response = delayed.result()
    if action.startswith('revoke'):
        assert response.status_code == (401 if action == 'revoke-write' else 403)
        assert _stored(key) == latest
    else:
        _check(response, key, new + (PUBLIC if public else []))


@pytest.mark.usefixtures('sharing')
@pytest.mark.parametrize('intent', [{'published': True}, {'published': False}, {'access_grants': []}])
def test_commit_failure_preserves_the_entire_resource_and_sends_no_event(made, published, intent):
    from open_webui.internal.db import async_engine

    owner, key = _subject(made, 'owner')
    grants = [GROUP] + (PUBLIC if intent == {'published': False} else [])
    _check(_set(_user(made, 'admin'), key, {'access_grants': grants}), key, grants)
    before = _stored(key)
    published.clear()
    writes = set()

    def record(conn, _cursor, statement, *_args):
        if statement.startswith(('INSERT INTO access_grant', 'DELETE FROM access_grant')):
            writes.add(conn)

    def fail_commit(conn):
        if conn in writes:
            raise OperationalError('commit', {}, RuntimeError('injected failure'))

    engine = async_engine.sync_engine
    event.listen(engine, 'before_cursor_execute', record)
    event.listen(engine, 'commit', fail_commit)
    try:
        response = _set(owner, key, intent)
    finally:
        event.remove(engine, 'commit', fail_commit)
        event.remove(engine, 'before_cursor_execute', record)
    assert writes and response.status_code == 400
    assert _stored(key) == before and not published


@pytest.mark.usefixtures('sharing')
def test_single_grant_stays_in_the_callers_transaction(made):
    import asyncio

    from open_webui.internal.db import get_async_db
    from open_webui.models.access_grants import AccessGrants

    _, key = _subject(made, 'owner')

    async def grant_twice():
        async with get_async_db() as db:
            first = await AccessGrants.grant_access('skill', key, 'user', '*', 'read', db=db, commit=False)
            again = await AccessGrants.grant_access('skill', key, 'user', '*', 'read', db=db, commit=False)
            assert first and again == first
            await db.rollback()

    asyncio.run(grant_twice())
    assert _stored(key).access_grants == []
