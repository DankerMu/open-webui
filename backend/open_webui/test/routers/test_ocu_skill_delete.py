"""Deletion preserves the uploaded name, not its grants, bytes or personal settings (#1290)."""

import asyncio
import uuid
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from threading import Event
from unittest.mock import patch

import pytest
from open_webui.test.ocu_harness import (
    _delete_user,
    _installed,
    _SelectRecorder,
    _session_headers,
    _wait_in_sql_hook,
    get_client,
)
from open_webui.test.routers import (
    test_models_access_update,
    test_ocu_skill_internal_routes,
    test_ocu_skill_user_routes,
)
from open_webui.test.routers.test_ocu_skill_internal_routes import _config_names, _download
from open_webui.test.routers.test_ocu_skill_user_routes import _set_bypass, _toggle, _user_listing
from open_webui.test.routers.test_ocu_skills import (
    EVERYONE_READ,
    INVOICE,
    SKILLS_PATH,
    USER_U,
    _listing,
    _registry_state,
    _reservation,
    _seed_disable,
    _seed_orphans,
    _seed_skill,
    _skill_zip_for,
    _upload,
)
from sqlalchemy import event, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

user_matrix = test_ocu_skill_user_routes.user_matrix
internal_key = test_ocu_skill_internal_routes.internal_key
denied = test_models_access_update.denied


def _delete(user):
    headers = _session_headers(user.id) if user else {}
    return get_client().delete(f'{SKILLS_PATH}/{INVOICE}', headers=headers)


def _choices():
    from open_webui.internal.db import engine

    with engine.connect() as conn:
        return set(
            conn.execute(text('SELECT user_id, skill_kind FROM skill_user_install WHERE skill_key=:n'), {'n': INVOICE})
        )


@pytest.fixture
def package(user_matrix):
    from open_webui.internal.db import engine
    from open_webui.models.ocu_skills import OcuSkills

    owner = user_matrix['N']
    asyncio.run(_seed_skill(INVOICE, updated_at=23, created_by=owner.id))
    asyncio.run(OcuSkills.set_display_name(INVOICE, '发票'))
    asyncio.run(_seed_orphans(INVOICE, 'old-group'))
    with engine.begin() as conn:
        conn.execute(
            text('INSERT INTO skill_user_install VALUES (:u, :kind, :name)'),
            [{'name': INVOICE, 'u': u, 'kind': kind} for u in (owner.id, USER_U) for kind in ('uploaded', 'native')],
        )
    yield owner
    with engine.begin() as conn:
        conn.execute(
            text('DELETE FROM skill_user_install WHERE skill_key=:n AND user_id=:u'), {'n': INVOICE, 'u': owner.id}
        )


def _snapshot():
    from open_webui.models.ocu_skills import OcuSkills

    return _reservation(), _registry_state((INVOICE,)), _choices(), asyncio.run(OcuSkills.get_by_name(INVOICE))


@pytest.mark.parametrize('caller', ['N', 'X'])
def test_delete_unregistered_package_retains_actual_creator_only(
    package, user_matrix, internal_key, denied, monkeypatch, caller
):
    _set_bypass(monkeypatch, False)
    denied['workspace', 'skills'] = caller == 'N'
    # A registry read would backfill the missing name before the delete can do so.
    assert INVOICE in [item['name'] for item in _user_listing(package)]
    assert _reservation() is None and len(_choices()) == 4
    with _SelectRecorder() as recorder:
        response = _delete(user_matrix[caller])
    assert response.status_code == 200 and response.json() is True
    recorder.assert_no_skill_data_select()
    reservation, state, choices, row = _snapshot()
    assert row is None and not state['grants'][INVOICE] and not state['disables'][INVOICE]
    assert choices == {(package.id, 'native'), (USER_U, 'native')}
    assert reservation.owner_id == package.id and uuid.UUID(reservation.generation).version == 4
    assert INVOICE not in _listing(get_client(), user_matrix['X'])
    assert INVOICE not in [item['name'] for item in _user_listing(package)]
    assert INVOICE not in _config_names(package.email, internal_key)
    assert _download(INVOICE, internal_key).status_code == 404
    assert _delete(package).status_code == 404 and _reservation() == reservation


@pytest.mark.parametrize('caller,status', [('N', 403), ('M', 404), ('P', 401), (None, 401)])
def test_delete_denied_does_not_backfill_or_mutate(package, user_matrix, denied, caller, status):
    denied['workspace', 'skills'] = caller != 'N'
    denied['workspace', 'skills_import'] = True
    before = _snapshot()
    assert _delete(user_matrix.get(caller)).status_code == status
    assert _snapshot() == before


@pytest.mark.parametrize('registered', [True, False])
def test_failed_delete_rolls_back_orphan_cleanup_and_backfill(package, denied, registered):
    from open_webui.models.ocu_skills import OcuSkills

    denied['workspace', 'skills'] = True
    if registered:
        asyncio.run(OcuSkills.upsert(name=INVOICE, description='existing', data=b'PK', created_by=package.id))
        assert _reservation().owner_id == package.id
    before = _snapshot()
    with patch.object(AsyncSession, 'commit', side_effect=RuntimeError('delete failed')):
        with pytest.raises(RuntimeError, match='delete failed'):
            _delete(package)
    assert _snapshot() == before
    assert _delete(package).status_code == 200


@pytest.mark.parametrize('state', ['live', 'reserved', 'account-removed'])
def test_other_employee_cannot_claim_a_live_or_reserved_name(package, denied, user_matrix, state):
    from open_webui.models.ocu_skills import OcuSkills, SkillNameConflict

    denied['workspace', 'skills'] = True
    if state != 'live':
        assert _delete(package).status_code == 200
    if state == 'account-removed':
        asyncio.run(_delete_user(package.id))
        assert _reservation().owner_id == package.id
    before = _snapshot()
    with pytest.raises(SkillNameConflict):
        asyncio.run(OcuSkills.upsert(name=INVOICE, description='other', data=b'new', created_by=user_matrix['M'].id))
    assert _snapshot() == before


@contextmanager
def _hold_first_write(operation, *args):
    from open_webui.internal.db import async_engine

    paused, release = Event(), Event()

    def hold_first_write(_conn, _cursor, statement, *_args):
        writes = (
            'UPDATE skill SET',
            'UPDATE ocu_skill_name_owner',
            'INSERT INTO ocu_skill',
            'DELETE FROM ocu_skill',
            'DELETE FROM access_grant',
        )
        if not paused.is_set() and statement.startswith(writes):
            paused.set()
            assert _wait_in_sql_hook(release, 10)

    event.listen(async_engine.sync_engine, 'before_cursor_execute', hold_first_write)
    try:
        with ThreadPoolExecutor(1) as pool:
            delayed = pool.submit(operation, *args)
            try:
                assert paused.wait(10)
                yield delayed
            finally:
                release.set()
    finally:
        event.remove(async_engine.sync_engine, 'before_cursor_execute', hold_first_write)


@pytest.mark.parametrize('registered', [True, False])
def test_stale_admin_delete_cannot_remove_recreated_package(user_matrix, registered):
    admin = user_matrix['X']
    body = _skill_zip_for(INVOICE)
    if registered:
        assert _upload(admin, body).status_code == 200
    else:
        asyncio.run(_seed_skill(INVOICE, updated_at=23, created_by=admin.id))
    original = _reservation()
    with _hold_first_write(_delete, admin) as delayed:
        assert _delete(admin).status_code == 200
        retained = _reservation()
        assert retained.owner_id == admin.id and (not registered or retained == original)
        assert _upload(admin, body).status_code == 200
        current = _snapshot()
        assert current[0].generation != retained.generation
    assert delayed.result().status_code == 404
    assert _snapshot() == current


def _access(user, grants):
    return get_client().post(
        f'{SKILLS_PATH}/{INVOICE}/access', headers=_session_headers(user.id), json={'access_grants': grants}
    )


def _change(user, action):
    if action == 'access':
        return _access(user, [EVERYONE_READ])
    return _toggle(user, INVOICE, action == 'enable')


@pytest.fixture(params=[False, True], ids=['separate', 'shared'])
def sharing(request, monkeypatch):
    from open_webui.internal import db

    monkeypatch.setattr(db, 'DATABASE_ENABLE_SESSION_SHARING', request.param)


@pytest.mark.usefixtures('sharing')
@pytest.mark.parametrize('action', ['access', 'disable', 'enable'])
@pytest.mark.parametrize('registered', [False, True])
@pytest.mark.parametrize('recreate', [False, True])
def test_delayed_grant_or_switch_cannot_leave_orphans_or_modify_a_recreation(user_matrix, action, registered, recreate):
    admin = user_matrix['X']
    body = _skill_zip_for(INVOICE)
    if registered:
        assert _upload(admin, body).status_code == 200
    else:
        asyncio.run(_seed_skill(INVOICE, updated_at=23, created_by=admin.id))
    with _hold_first_write(_change, admin, action) as delayed:
        assert _delete(admin).status_code == 200
        if recreate:
            assert _upload(admin, body).status_code == 200
            if action == 'enable':
                assert _toggle(admin, INVOICE, False).status_code == 200
        before = _snapshot()
    assert delayed.result().status_code == 404
    assert _snapshot() == before


@pytest.mark.usefixtures('sharing')
def test_waiting_toggle_rechecks_access_after_revocation(user_matrix):
    admin, reader = user_matrix['X'], user_matrix['M']
    assert _upload(admin, _skill_zip_for(INVOICE)).status_code == 200
    assert _access(admin, [{**EVERYONE_READ, 'principal_id': reader.id}]).status_code == 200
    with _hold_first_write(_toggle, reader, INVOICE, False) as delayed:
        assert _access(admin, []).status_code == 200
        before = _snapshot()
    assert delayed.result().status_code == 404
    assert _snapshot() == before


@pytest.mark.usefixtures('sharing')
@pytest.mark.parametrize('action', ['access', 'disable', 'enable'])
def test_failed_write_preserves_permissions_preferences_and_unregistered_owner(package, user_matrix, action):
    user = user_matrix['X'] if action == 'access' else package
    if action == 'enable':
        asyncio.run(_seed_disable(INVOICE, user.id))
    before = _snapshot()
    with patch.object(AsyncSession, 'commit', side_effect=IntegrityError('failure', {}, RuntimeError())):
        with pytest.raises(IntegrityError):
            _change(user, action)
    assert _snapshot() == before
    with _SelectRecorder() as recorder:
        assert _change(user, action).status_code == 200
    recorder.assert_no_skill_data_select()
    reservation = _reservation()
    assert reservation and reservation.owner_id == package.id and _choices() == before[2]


@pytest.mark.usefixtures('sharing')
def test_grants_and_disables_preceding_delete_are_cleaned_together(package, user_matrix, internal_key):
    admin, reader = user_matrix['X'], user_matrix['M']
    before = _snapshot()
    assert _access(package, [EVERYONE_READ]).status_code == 401
    assert _access(user_matrix['P'], [EVERYONE_READ]).status_code == 401
    assert _snapshot() == before
    assert _access(admin, [{**EVERYONE_READ, 'principal_id': reader.id}]).status_code == 200
    reservation = _reservation()
    assert reservation and reservation.owner_id == package.id
    with _installed(reader.id, INVOICE):
        assert INVOICE in _config_names(reader.email, internal_key)
        assert _toggle(reader, INVOICE, False).status_code == 200
        assert INVOICE not in _config_names(reader.email, internal_key)
    assert _reservation() == reservation and _choices() == before[2]
    assert _delete(admin).status_code == 200
    retained, state, choices, row = _snapshot()
    assert retained == reservation and row is None
    assert state['disables'][INVOICE] == state['grants'][INVOICE] == []
    assert choices == {(package.id, 'native'), (USER_U, 'native')}


@pytest.mark.usefixtures('sharing')
@pytest.mark.parametrize('action', ['access', 'disable', 'enable'])
def test_check_and_write_use_one_connection_even_without_session_sharing(user_matrix, action):
    from open_webui.internal.db import async_engine

    reader, admin = user_matrix['M'], user_matrix['X']
    assert _upload(admin, _skill_zip_for(INVOICE)).status_code == 200
    assert _access(admin, [EVERYONE_READ]).status_code == 200
    connections = set()

    def observe(conn, _cursor, statement, *_args):
        if 'ocu_skill' in statement or 'access_grant' in statement:
            connections.add(conn)

    event.listen(async_engine.sync_engine, 'before_cursor_execute', observe)
    try:
        assert _change(admin if action == 'access' else reader, action).status_code == 200
    finally:
        event.remove(async_engine.sync_engine, 'before_cursor_execute', observe)
    assert len(connections) == 1
