"""Native skill content and publication form one write (#1287)."""

import pytest
from open_webui.test.ocu_harness import _unique
from open_webui.test.routers import test_skill_publication
from open_webui.test.routers.test_models_access_update import PUBLIC, _read, _send, _user
from open_webui.test.routers.test_ocu_skill_delete import _hold_first_write
from open_webui.test.routers.test_resource_write_transaction import SKILL, _grants
from open_webui.test.routers.test_skill_management import BASE, _stored, _subject
from open_webui.test.routers.test_skill_publication import GROUP, PUBLIC_WRITE, _check, _set
from sqlalchemy import event
from sqlalchemy.exc import OperationalError

made = test_skill_publication.made
denied = test_skill_publication.denied
permissions = test_skill_publication.permissions
published = test_skill_publication.published
sharing = test_skill_publication.sharing
SAVES = pytest.mark.parametrize('creating', [True, False])


def _submit(user, key, creating, fields):
    url = f'{BASE}/create' if creating else f'{BASE}/id/{key}/update'
    return _send(user, url, {'id': key, 'name': key, 'content': 'changed', **fields})


def _target(made, creating):
    if not creating:
        return _subject(made, 'owner')
    key = _unique('save')
    made['skills'].append(key)
    return _user(made), key


@SAVES
@pytest.mark.parametrize(
    'fields',
    [
        {'published': False, 'access_grants': []},
        {'published': True, 'access_grants': None},
        {'access_grants': 'invalid'},
        *[{'published': value} for value in (None, 'true', 'false', 1, 0, {}, [])],
    ],
)
def test_bad_save_intent_changes_nothing(made, published, creating, fields):
    user, key = _target(made, creating)
    before = _stored(key)
    assert _submit(user, key, creating, fields).status_code == 422
    assert _stored(key) == before and not published


@SAVES
@pytest.mark.parametrize('permission', ['skills', 'public_skills'])
@pytest.mark.parametrize('fields', [{'published': True}, {'access_grants': PUBLIC}, {'access_grants': [PUBLIC_WRITE]}])
def test_save_cannot_publish_with_either_permission_missing(made, denied, published, creating, permission, fields):
    user, key = _target(made, creating)
    denied['sharing', permission] = False
    before = _stored(key)
    assert _submit(user, key, creating, fields).status_code == 403
    assert _stored(key) == before and not published
    assert not _grants(SKILL, key)


@pytest.mark.usefixtures('sharing')
@pytest.mark.parametrize('role', ['admin', 'user'])
def test_creating_private_or_published_skills_returns_persisted_grants(made, denied, published, role):
    user = _user(made, role)
    if role == 'admin':
        denied.update(dict.fromkeys(denied, False))
    for fields in ({}, {'published': False}, {'published': True}):
        key = _unique('save')
        made['skills'].append(key)
        response = _submit(user, key, True, fields)
        assert response.status_code == 200
        saved = _stored(key)
        assert response.json() == saved.model_dump(exclude={'content'})
        assert saved.content == 'changed' and saved.user_id == user.id
        assert _grants(SKILL, key) == ([('*', 'read')] if fields.get('published') else [])
        assert published.pop() == ('skill.created', key, key)


@pytest.mark.usefixtures('sharing')
@pytest.mark.parametrize('change', ['content', 'publish', 'withdraw', 'revoke-write', 'revoke-sharing'])
def test_delayed_edit_uses_current_grants_activation_and_write_rights(made, denied, published, change):
    writer, key = _subject(made, 'writer')
    admin = _user(made, 'admin')
    write = {**_read(writer.id), 'permission': 'write'}
    _check(_set(admin, key, {'access_grants': [GROUP, write, *PUBLIC]}), key, [GROUP, write, *PUBLIC])
    toggle = f'{BASE}/id/{key}/toggle'
    assert _send(admin, toggle).json()['is_active'] is True
    fields = {} if change == 'content' else {'published': change != 'withdraw'}
    with _hold_first_write(_submit, writer, key, False, fields) as delayed:
        latest = [_read('new-reader')] + ([] if change == 'revoke-write' else [write])
        interim = latest + (PUBLIC if change == 'withdraw' else [])
        _check(_set(admin, key, {'access_grants': interim}), key, interim)
        assert _send(admin, toggle).json()['is_active'] is False
        denied['sharing', 'skills'] = change not in ('revoke-sharing', 'content', 'withdraw')
        before = _stored(key)
        published.clear()
    response = delayed.result()
    if change.startswith('revoke'):
        assert response.status_code == (401 if change == 'revoke-write' else 403)
        assert _stored(key) == before and not published
    else:
        _check(response, key, latest + (PUBLIC if change == 'publish' else []))
        assert response.json()['content'] == 'changed' and not response.json()['is_active']
        assert response.json()['user_id'] == before.user_id
        assert published == [('skill.updated', key, key)]


def test_ordinary_save_keeps_publication_and_merges_only_supplied_metadata(made, denied):
    from open_webui.internal.db import engine
    from open_webui.models.skills import Skill
    from sqlalchemy import select, update

    owner, key = _subject(made, 'owner')
    _check(_set(owner, key, {'published': True}), key, PUBLIC)
    denied['sharing', 'public_skills'] = False
    meta = {'tags': ['old'], 'external': {'key': 1}}
    with engine.begin() as conn:
        conn.execute(update(Skill).where(Skill.id == key).values(meta=meta, description='keep'))
    for fields, tags in [({}, ['old']), ({'meta': {}}, ['old']), ({'meta': {'tags': ['new']}}, ['new'])]:
        answer = _submit(owner, key, False, fields)
        _check(answer, key, PUBLIC)
        assert answer.json()['description'] == 'keep'
        with engine.connect() as conn:
            assert conn.scalar(select(Skill.meta).where(Skill.id == key)) == {**meta, 'tags': tags}


@SAVES
@pytest.mark.usefixtures('sharing')
def test_failed_public_save_rolls_back_content_and_grants(made, published, creating):
    from open_webui.internal.db import async_engine

    user, key = _target(made, creating)
    before = _stored(key)
    writes = []

    def fail_public_grant(_conn, _cursor, statement, *_args):
        if statement.startswith('INSERT INTO access_grant'):
            writes.append(statement)
            raise OperationalError('grant', {}, RuntimeError('grant failure'))

    engine = async_engine.sync_engine
    event.listen(engine, 'after_cursor_execute', fail_public_grant)
    try:
        response = _submit(user, key, creating, {'published': True})
    finally:
        event.remove(engine, 'after_cursor_execute', fail_public_grant)
    assert writes and response.status_code == 400
    assert _stored(key) == before and not _grants(SKILL, key) and not published


@SAVES
def test_legacy_save_filters_assignments_and_content_edits_cannot_toggle_activation(made, creating):
    user, key = _target(made, creating)
    body = {'access_grants': [GROUP, _read('other'), *PUBLIC], 'is_active': True, 'user_id': 'other'}
    response = _submit(user, key, creating, body)
    assert response.status_code == 200
    assert _grants(SKILL, key) == [('*', 'read')]
    assert _stored(key).user_id == user.id and _stored(key).is_active is creating


def test_new_skill_slug_and_duplicate_errors_are_preserved(made):
    user, key = _target(made, True)
    assert _submit(user, 'bad/id', True, {}).status_code == 400
    assert _submit(user, key.upper(), True, {'is_active': False}).json()['id'] == key
    assert _submit(user, key, True, {'published': True}).status_code == 400
    assert not _stored(key).is_active and not _grants(SKILL, key)
