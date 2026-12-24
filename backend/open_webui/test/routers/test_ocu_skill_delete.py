"""Deletion preserves the uploaded name, not its grants, bytes or personal settings (#1290)."""

import asyncio
import uuid
from concurrent.futures import ThreadPoolExecutor
from threading import Event
from unittest.mock import patch

import pytest
from open_webui.test.ocu_harness import _delete_user, _SelectRecorder, _session_headers, get_client
from open_webui.test.routers import (
    test_models_access_update,
    test_ocu_skill_internal_routes,
    test_ocu_skill_user_routes,
)
from open_webui.test.routers.test_ocu_skill_internal_routes import _config_names, _download
from open_webui.test.routers.test_ocu_skill_user_routes import _set_bypass, _user_listing
from open_webui.test.routers.test_ocu_skills import (
    INVOICE,
    SKILLS_PATH,
    USER_U,
    _listing,
    _registry_state,
    _reservation,
    _seed_orphans,
    _seed_skill,
    _skill_zip_for,
    _upload,
)
from sqlalchemy import event, text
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
    assert INVOICE in _config_names(package.email, internal_key)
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


@pytest.mark.parametrize('registered', [True, False])
def test_stale_admin_delete_cannot_remove_recreated_package(user_matrix, registered):
    from open_webui.internal.db import async_engine

    admin = user_matrix['X']
    body = _skill_zip_for(INVOICE)
    if registered:
        assert _upload(admin, body).status_code == 200
    else:
        asyncio.run(_seed_skill(INVOICE, updated_at=23, created_by=admin.id))
    original = _reservation()
    paused, release = Event(), Event()

    def hold_first_write(_conn, _cursor, statement, *_args):
        writes = ('UPDATE ocu_skill_name_owner', 'INSERT INTO ocu_skill_name_owner', 'DELETE FROM ocu_skill')
        if not paused.is_set() and statement.startswith(writes):
            paused.set()
            assert release.wait(10)

    event.listen(async_engine.sync_engine, 'before_cursor_execute', hold_first_write)
    try:
        with ThreadPoolExecutor(1) as pool:
            delayed = pool.submit(_delete, admin)
            try:
                assert paused.wait(10)
                assert _delete(admin).status_code == 200
                retained = _reservation()
                assert retained.owner_id == admin.id and (not registered or retained == original)
                assert _upload(admin, body).status_code == 200
                current = _snapshot()
                assert current[0].generation != retained.generation
            finally:
                release.set()
            assert delayed.result().status_code == 404
    finally:
        event.remove(async_engine.sync_engine, 'before_cursor_execute', hold_first_write)
    assert _snapshot() == current
