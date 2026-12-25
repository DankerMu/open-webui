"""A personal skill choice belongs to one session user, kind and live resource (#1295)."""

import asyncio
from unittest.mock import patch

import pytest
from open_webui.test.ocu_harness import _SelectRecorder, _session_headers, get_client
from open_webui.test.routers import test_ocu_skill_delete, test_skill_center
from open_webui.test.routers.test_models_access_update import PUBLIC, _read
from open_webui.test.routers.test_ocu_skill_delete import _access, _choices, _delete, _hold_first_write, _snapshot
from open_webui.test.routers.test_ocu_skill_internal_routes import _config_names
from open_webui.test.routers.test_ocu_skill_user_routes import _set_bypass, _toggle, _user_listing
from open_webui.test.routers.test_ocu_skills import INVOICE, _skill_zip_for, _upload
from open_webui.test.routers.test_skill_center import URL, _center, _native
from open_webui.test.routers.test_skill_content_publication import _submit
from open_webui.test.routers.test_skill_management import _stored, _write
from open_webui.test.routers.test_skill_publication import _set
from sqlalchemy import event, text
from sqlalchemy.exc import OperationalError

made = test_skill_center.made
user_matrix = test_skill_center.user_matrix
denied = test_skill_center.denied
sharing = test_ocu_skill_delete.sharing
internal_key = test_ocu_skill_delete.internal_key
KINDS = pytest.mark.parametrize('kind', ['native', 'uploaded'])


@pytest.fixture
def pair(user_matrix, made):
    from open_webui.internal.db import engine

    admin = user_matrix['X']
    readers = user_matrix['N'], user_matrix['M']
    grants = [_read(reader.id) for reader in readers]
    _native(made, user_matrix['A'], INVOICE, grants, active=False)
    assert _upload(admin, _skill_zip_for(INVOICE)).status_code == 200
    assert _access(admin, grants).status_code == 200
    yield readers
    with engine.begin() as conn:
        for user in user_matrix.values():
            conn.execute(text('DELETE FROM skill_user_install WHERE user_id=:user'), {'user': user.id})


def _put(user, kind, body, key=INVOICE):
    headers = _session_headers(user.id) if user else {}
    return get_client().put(f'{URL}{kind}/{key}/install', headers=headers, json=body)


def _change(user, kind, added):
    response = _put(user, kind, {'added': added})
    assert response.status_code == 200, response.text
    item = response.json()
    assert item['added'] is added
    assert _center(user, kind=kind, query=INVOICE) == {'items': [item], 'total': 1}
    return item


@KINDS
@pytest.mark.asyncio
async def test_parallel_requests_converge_on_one_choice_in_independent_transactions(pair, kind):
    from open_webui.models.skill_center import SkillSearch, search_skill_center, set_skill_installation

    reader, _ = pair
    for added in (True, False):
        writes = [set_skill_installation(reader, kind, INVOICE, added, False, False) for _ in range(2)]
        first, second = await asyncio.gather(*writes)
        assert first == second and first.added is added and first.enabled is (added and kind == 'uploaded')
        assert _choices() == ({(reader.id, kind)} if added else set())
        filters = SkillSearch(view='mine', query=INVOICE)
        page = await search_skill_center(reader, filters, [kind], False, False, 30)
        assert page.total == int(added) and page.items == ([first] if added else [])


@pytest.mark.usefixtures('sharing')
def test_repeated_choices_only_change_the_session_users_selected_kind(pair, denied, internal_key):
    reader, other = pair
    denied['workspace', 'skills'] = False
    native = _stored(INVOICE)
    reservation, state, choices, row = _snapshot()
    assert not choices
    with _SelectRecorder() as recorder:
        other_item = _change(other, 'native', True)
        assert not other_item['is_active'] and not other_item['enabled'] and not other_item['write_access']
        assert _change(reader, 'uploaded', True)['enabled']
        for added in (True, True, False, False):
            assert not _change(reader, 'native', added)['enabled']
            expected = {(other.id, 'native'), (reader.id, 'uploaded')}
            assert _choices() == (expected | {(reader.id, 'native')} if added else expected)
    recorder.assert_no_skill_data_select()
    assert not any('skill.content' in sql for sql in recorder.statements)
    assert _stored(INVOICE) == native
    assert _snapshot() == (reservation, state, expected, row)
    assert INVOICE in _config_names(reader.email, internal_key)
    assert INVOICE not in _config_names(other.email, internal_key)


def test_removal_preserves_the_switch_and_default_eligibility(pair, user_matrix, internal_key):
    reader, _ = pair
    assert _change(reader, 'uploaded', True)['enabled']
    assert _toggle(reader, INVOICE, False).status_code == 200
    for added in (False, False, True):
        item = _change(reader, 'uploaded', added)
        assert item['disabled'] and not item['enabled']
        assert INVOICE not in _config_names(reader.email, internal_key)
    assert _access(user_matrix['X'], PUBLIC).status_code == 200
    item = _change(reader, 'uploaded', False)
    assert item['published'] and item['default_enabled'] and not item['enabled']
    assert _toggle(reader, INVOICE, True).json()['enabled']
    assert INVOICE in _config_names(reader.email, internal_key)
    assert next(i for i in _user_listing(reader) if i['name'] == INVOICE)['enabled']
    assert _change(reader, 'uploaded', False)['enabled']


@KINDS
def test_invalid_choices_and_unverified_or_unreadable_callers_cannot_write(pair, user_matrix, kind):
    reader, other = pair
    before = _snapshot(), _stored(INVOICE)
    for value in (None, 0, 1, 'false', [], {}):
        assert _put(reader, kind, {'added': value}).status_code == 422
    for bad in (None, {}, {'added': True, 'user_id': other.id}):
        assert _put(reader, kind, bad).status_code == 422
    assert _put(reader, 'unknown', {'added': True}).status_code == 422
    for user in (None, user_matrix['P']):
        assert _put(user, kind, {'added': True}).status_code == 401
    for added in (True, False):
        missing = _put(reader, kind, {'added': added}, 'missing')
        hidden = _put(reader, 'uploaded', {'added': added}, 'hidden')
        assert (missing.status_code, hidden.status_code) == (404, 404)
        assert missing.content == hidden.content
    assert (_snapshot(), _stored(INVOICE)) == before


def test_workspace_and_admin_bypass_apply_to_personal_writes(pair, user_matrix, monkeypatch):
    from open_webui.routers import ocu_workspaces

    admin = user_matrix['X']
    _set_bypass(monkeypatch, False)
    assert _put(admin, 'native', {'added': True}).status_code == 404
    _set_bypass(monkeypatch, True)
    assert _change(admin, 'native', True)['write_access']
    monkeypatch.setattr(ocu_workspaces, 'ENABLE_OCU_WORKSPACE', False)
    assert _put(admin, 'uploaded', {'added': True}).status_code == 404
    assert not _change(admin, 'native', False)['added']
    assert not _choices()


def _grant(admin, kind, grants):
    response = _access(admin, grants) if kind == 'uploaded' else _set(admin, INVOICE, {'access_grants': grants})
    assert response.status_code == 200


@KINDS
@pytest.mark.usefixtures('sharing')
def test_waiting_write_observes_revocation_and_choice_survives_regrant(pair, user_matrix, kind):
    reader, _ = pair
    _change(reader, kind, True)
    if kind == 'uploaded':
        assert _toggle(reader, INVOICE, False).status_code == 200
    with _hold_first_write(_put, reader, kind, {'added': False}) as delayed:
        _grant(user_matrix['X'], kind, [])
    assert delayed.result().status_code == 404
    assert _center(reader, kind=kind, query=INVOICE)['total'] == 0
    for added in (True, False):
        assert _put(reader, kind, {'added': added}).status_code == 404
    assert _choices() == {(reader.id, kind)}
    _grant(user_matrix['X'], kind, [_read(reader.id)])
    (item,) = _center(reader, kind=kind, query=INVOICE)['items']
    assert item['added'] and not item['enabled']
    if kind == 'uploaded':
        assert item['disabled']


@KINDS
@pytest.mark.usefixtures('sharing')
def test_delete_cleans_existing_choices_and_rejects_a_waiting_addition(pair, user_matrix, made, kind):
    admin = user_matrix['X']
    reader, other = pair
    _change(reader, kind, True)
    with _hold_first_write(_put, other, kind, {'added': True}) as delayed:
        if kind == 'native':
            assert _write(admin, INVOICE, 'delete', None).status_code == 200
        else:
            assert _delete(admin).status_code == 200
    assert delayed.result().status_code == 404
    assert not _choices()
    if kind == 'native':
        _native(made, admin, INVOICE, PUBLIC)
        assert not _center(reader, kind=kind, query=INVOICE)['items'][0]['added']
        assert not _choices()


@pytest.mark.usefixtures('sharing')
@pytest.mark.parametrize('added', [True, False])
def test_waiting_choice_cannot_cross_uploaded_generations(pair, user_matrix, added):
    reader, _ = pair
    admin = user_matrix['X']
    _change(reader, 'uploaded', not added)
    with _hold_first_write(_put, reader, 'uploaded', {'added': added}) as delayed:
        assert _delete(admin).status_code == 200
        assert _upload(admin, _skill_zip_for(INVOICE)).status_code == 200
        assert _access(admin, [_read(reader.id)]).status_code == 200
        _change(reader, 'uploaded', not added)
        before = _snapshot()
    assert delayed.result().status_code == 404
    assert _snapshot() == before


@pytest.mark.usefixtures('sharing')
@pytest.mark.parametrize('added', [True, False])
@pytest.mark.parametrize('legacy', [True, False])
def test_native_choice_survives_edits_but_not_same_second_recreation(pair, user_matrix, denied, added, legacy):
    from open_webui.internal.db import engine

    owner, reader = user_matrix['A'], pair[0]
    denied['workspace', 'skills'] = denied['sharing', 'skills'] = denied['sharing', 'public_skills'] = True
    if legacy:
        with engine.begin() as conn:
            conn.execute(text("UPDATE skill SET meta='{}' WHERE id=:key"), {'key': INVOICE})
    fields = {'published': True, 'is_active': False, 'meta': {'tags': ['edited'], '_creation_id': 'forged'}}
    _change(reader, 'native', added)
    with patch('open_webui.models.skills.time') as clock:
        clock.time.return_value = _stored(INVOICE).created_at
        with _hold_first_write(_put, reader, 'native', {'added': not added}) as editing:
            edited = _submit(owner, INVOICE, False, fields)
            assert edited.status_code == 200 and edited.json()['meta'] == {'tags': ['edited']}
        assert editing.result().status_code == 200
        original = _stored(INVOICE).model_dump(exclude={'access_grants'})
        with _hold_first_write(_put, reader, 'native', {'added': added}) as delayed:
            assert _write(owner, INVOICE, 'delete', None).status_code == 200
            created = _submit(owner, INVOICE, True, fields)
            assert created.status_code == 200 and created.json()['meta'] == {'tags': ['edited']}
            assert _stored(INVOICE).model_dump(exclude={'access_grants'}) == original
            _change(reader, 'native', not added)
            before = _snapshot(), _stored(INVOICE)
    assert delayed.result().status_code == 404
    assert (_snapshot(), _stored(INVOICE)) == before
    _change(reader, 'native', added)


@KINDS
@pytest.mark.usefixtures('sharing')
@pytest.mark.parametrize('added', [True, False])
def test_commit_failure_cannot_change_the_personal_choice(pair, kind, added):
    from open_webui.internal.db import async_engine

    reader, _ = pair
    _change(reader, kind, not added)
    before = _snapshot(), _stored(INVOICE)
    writes = set()

    def record(conn, _cursor, statement, *_args):
        if statement.startswith(('INSERT INTO skill_user_install', 'DELETE FROM skill_user_install')):
            writes.add(conn)

    def fail_commit(conn):
        if conn in writes:
            raise OperationalError('commit', {}, RuntimeError('injected failure'))

    engine = async_engine.sync_engine
    event.listen(engine, 'before_cursor_execute', record)
    event.listen(engine, 'commit', fail_commit)
    try:
        response = _put(reader, kind, {'added': added})
    finally:
        event.remove(engine, 'commit', fail_commit)
        event.remove(engine, 'before_cursor_execute', record)
    assert writes and response.status_code == 400
    assert (_snapshot(), _stored(INVOICE)) == before
