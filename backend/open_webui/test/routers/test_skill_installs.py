"""A read grant is not a personal addition. List, toggle and internal registry share effective state."""

import asyncio

from open_webui.test.ocu_harness import _installed, _SelectRecorder, _session_headers, get_client
from open_webui.test.routers import test_ocu_skill_internal_routes, test_ocu_skill_user_routes
from open_webui.test.routers.test_ocu_skill_internal_routes import _config_names
from open_webui.test.routers.test_ocu_skill_user_routes import (
    _set_bypass,
    _toggle,
    _user_item,
    _user_listing,
)
from open_webui.test.routers.test_ocu_skills import EVERYONE_READ, SKILLS_PATH, _disables, _seed_skill

user_matrix = test_ocu_skill_user_routes.user_matrix
internal_key = test_ocu_skill_internal_routes.internal_key


def _grant(admin, name, grants):
    response = get_client().post(
        f'{SKILLS_PATH}/{name}/access', json={'access_grants': grants}, headers=_session_headers(admin.id)
    )
    assert response.status_code == 200


def _check(user, key, expected):
    with _SelectRecorder() as recorder:
        assert _user_listing(user) == [_user_item(name, enabled) for name, enabled in expected.items()]
        assert _config_names(user.email, key) == [name for name, enabled in expected.items() if enabled]
    recorder.assert_no_skill_data_select()


def test_only_this_users_uploaded_addition_enables_a_colleagues_public_package(user_matrix, internal_key):
    admin, reader, owner = (user_matrix[k] for k in ('X', 'N', 'A'))
    _grant(admin, 'team', [EVERYONE_READ])
    _check(owner, internal_key, {'hidden': True, 'open': True, 'team': True})
    _check(user_matrix['M'], internal_key, {'open': True, 'team': True})
    with _installed(reader.id, 'team', 'native'):
        _check(reader, internal_key, {'open': True, 'team': False})
        with _installed(reader.id, 'team'):
            _check(reader, internal_key, {'open': True, 'team': True})
        _check(reader, internal_key, {'open': True, 'team': False})


def test_direct_grant_and_clearing_a_disable_do_not_add_the_package(user_matrix, internal_key):
    reader, admin = user_matrix['N'], user_matrix['X']
    _grant(admin, 'open', [{**EVERYONE_READ, 'principal_id': reader.id}])
    assert _toggle(reader, 'open', False).json() == _user_item('open', False)
    assert _disables('open') == [reader.id]
    for _ in range(2):
        response = _toggle(reader, 'open', True)
        assert response.status_code == 200 and response.json() == _user_item('open', False)
        assert _disables('open') == []
        _check(reader, internal_key, {'open': False})
    with _installed(reader.id, 'open'):
        _check(reader, internal_key, {'open': True})


def test_current_owner_role_changes_default_only(user_matrix, internal_key):
    from open_webui.models.users import Users

    admin, first, second = (user_matrix[k] for k in ('X', 'N', 'M'))
    _check(first, internal_key, {'open': True})
    with _installed(second.id, 'open'):
        assert asyncio.run(Users.update_user_role_by_id(admin.id, 'user'))
        _check(first, internal_key, {'open': False})
        _check(second, internal_key, {'open': True, 'team': True})
        assert _toggle(second, 'open', False).status_code == 200
        assert asyncio.run(Users.update_user_role_by_id(admin.id, 'admin'))
        _check(first, internal_key, {'open': True})
        _check(second, internal_key, {'open': False, 'team': True})
        assert _toggle(second, 'open', True).json() == _user_item('open')


def test_missing_owner_cannot_enable_by_default(user_matrix, internal_key):
    admin, reader = user_matrix['X'], user_matrix['N']
    asyncio.run(_seed_skill('orphan', updated_at=20, created_by='absent'))
    _grant(admin, 'orphan', [EVERYONE_READ])
    _check(reader, internal_key, {'open': True, 'orphan': False})
    with _installed(reader.id, 'orphan'):
        _check(reader, internal_key, {'open': True, 'orphan': True})


def test_admin_read_bypass_does_not_add_or_override_loss_of_access(user_matrix, internal_key, monkeypatch):
    admin = user_matrix['X']
    _set_bypass(monkeypatch, True)
    _check(admin, internal_key, {'hidden': False, 'open': True, 'team': False})
    with _installed(admin.id, 'team'):
        _check(admin, internal_key, {'hidden': False, 'open': True, 'team': True})
        _set_bypass(monkeypatch, False)
        _check(admin, internal_key, {'open': True})
        assert _toggle(admin, 'team', True).status_code == 404


def test_revocation_and_regrant_preserve_both_personal_choices(user_matrix, internal_key):
    admin, reader = user_matrix['X'], user_matrix['M']
    _check(reader, internal_key, {'open': True, 'team': True})
    assert _toggle(reader, 'team', False).status_code == 200
    _grant(admin, 'team', [])
    _check(reader, internal_key, {'open': True})
    assert _toggle(reader, 'team', True).status_code == 404
    _grant(admin, 'team', [EVERYONE_READ])
    _check(reader, internal_key, {'open': True, 'team': False})
    assert _toggle(reader, 'team', True).json() == _user_item('team')
    _check(reader, internal_key, {'open': True, 'team': True})
    _check(user_matrix['N'], internal_key, {'open': True, 'team': False})


def test_personal_disable_survives_removal_and_readdition(user_matrix, internal_key):
    reader, admin = user_matrix['N'], user_matrix['X']
    _grant(admin, 'hidden', [EVERYONE_READ])
    _check(reader, internal_key, {'hidden': False, 'open': True})
    with _installed(reader.id, 'hidden'):
        _check(reader, internal_key, {'hidden': True, 'open': True})
        assert _toggle(reader, 'hidden', False).status_code == 200
    assert _disables('hidden') == [reader.id]
    with _installed(reader.id, 'hidden'):
        _check(reader, internal_key, {'hidden': False, 'open': True})
        assert _toggle(reader, 'hidden', True).json() == _user_item('hidden')
