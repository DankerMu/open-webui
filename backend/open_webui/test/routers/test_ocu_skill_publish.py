"""Publication changes only the current uploaded package's public grant (#1296)."""

import asyncio
from unittest.mock import patch

import pytest
from open_webui.test.ocu_harness import _SelectRecorder
from open_webui.test.routers import test_ocu_skill_delete
from open_webui.test.routers.test_models_access_update import _send
from open_webui.test.routers.test_ocu_skill_delete import _access, _delete, _hold_first_write, _snapshot
from open_webui.test.routers.test_ocu_skill_internal_routes import _config_names
from open_webui.test.routers.test_ocu_skill_user_routes import _set_bypass, _user_listing
from open_webui.test.routers.test_ocu_skills import (
    EVERYONE_READ,
    INVOICE,
    SKILLS_PATH,
    _grants,
    _group_read,
    _skill_zip_for,
    _upload,
)
from sqlalchemy.ext.asyncio import AsyncSession

user_matrix = test_ocu_skill_delete.user_matrix
package = test_ocu_skill_delete.package
denied = test_ocu_skill_delete.denied
internal_key = test_ocu_skill_delete.internal_key
sharing = test_ocu_skill_delete.sharing
URL = f'{SKILLS_PATH}/{INVOICE}/publish'
PUBLIC = ('user', '*', 'read')


def _publish(user, published):
    return _send(user, URL, {'published': published})


@pytest.fixture(autouse=True)
def permissions(denied):
    denied['workspace', 'skills'] = True
    denied['sharing', 'skills'] = True
    denied['sharing', 'public_skills'] = True


@pytest.mark.usefixtures('sharing')
@pytest.mark.parametrize('caller', ['N', 'X'])
def test_publish_and_withdraw_preserve_directed_grants_and_personal_state(
    package, user_matrix, denied, monkeypatch, caller
):
    _set_bypass(monkeypatch, False)
    admin = user_matrix['X']
    named = [_group_read('team-g'), {**EVERYONE_READ, 'principal_id': 'reader'}]
    assert _access(admin, named).status_code == 200
    if caller == 'X':
        denied.update(dict.fromkeys(denied, False))
    original = _snapshot()
    for published in (True, True, False, False):
        with _SelectRecorder() as recorder:
            response = _publish(user_matrix[caller], published)
        assert response.status_code == 200 and response.json() == {'name': INVOICE, 'published': published}
        recorder.assert_no_skill_data_select()
        reservation, state, choices, row = _snapshot()
        expected = sorted([('group', 'team-g', 'read'), ('user', 'reader', 'read')] + ([PUBLIC] if published else []))
        assert state['grants'][INVOICE] == expected
        assert (reservation, choices, row) == (original[0], original[2], original[3])
        assert state['disables'] == original[1]['disables']


def test_employees_public_package_needs_an_explicit_addition_for_a_colleague(package, user_matrix, internal_key):
    reader = user_matrix['M']
    assert _publish(package, True).status_code == 200
    assert [item['enabled'] for item in _user_listing(reader) if item['name'] == INVOICE] == [False]
    assert INVOICE not in _config_names(reader.email, internal_key)
    assert INVOICE in _config_names(package.email, internal_key)


@pytest.mark.parametrize('permission', ['skills', 'public_skills'])
def test_lost_sharing_allows_withdrawal_only(package, denied, permission):
    assert _publish(package, True).status_code == 200
    denied['sharing', permission] = False
    assert _publish(package, False).status_code == 200
    before = _snapshot()
    assert PUBLIC not in before[1]['grants'][INVOICE]
    assert _publish(package, True).status_code == 403
    assert _snapshot() == before


@pytest.mark.parametrize(
    'body',
    [None, {}, {'published': True, 'access_grants': []}]
    + [{'published': value} for value in (None, 'true', 1, 0, [], {})],
)
def test_invalid_publication_never_backfills_or_changes_a_grant(package, body):
    before = _snapshot()
    assert _send(package, URL, body).status_code == 422
    assert _snapshot() == before


@pytest.mark.parametrize('published', [True, False])
@pytest.mark.parametrize('caller,status', [('N', 403), ('M', 403), ('A', 404), ('P', 401), (None, 401)])
def test_management_required_even_with_a_read_grant(package, user_matrix, denied, caller, status, published):
    if caller == 'M':
        assert _access(user_matrix['X'], [{**EVERYONE_READ, 'principal_id': user_matrix['M'].id}]).status_code == 200
    denied['workspace', 'skills'] = caller != 'N'
    before = _snapshot()
    response = _publish(user_matrix.get(caller), published)
    assert response.status_code == status
    if status == 404:
        missing = _send(package, URL.replace(INVOICE, 'absent'), {'published': published})
        assert missing.status_code == 404 and response.content == missing.content
    assert _snapshot() == before


@pytest.mark.usefixtures('sharing')
@pytest.mark.parametrize('published', [True, False])
def test_publication_commit_failure_rolls_back_all_writes(package, published):
    if not published:
        assert _publish(package, True).status_code == 200
    before = _snapshot()
    with patch.object(AsyncSession, 'commit', side_effect=RuntimeError('commit failed')):
        with pytest.raises(RuntimeError, match='commit failed'):
            _publish(package, published)
    assert _snapshot() == before


@pytest.mark.usefixtures('sharing')
@pytest.mark.parametrize('recreate', [False, True])
@pytest.mark.parametrize('published', [False, True])
def test_publication_cannot_follow_a_name_across_deletion(package, user_matrix, published, recreate):
    admin = user_matrix['X']
    assert _publish(package, not published).status_code == 200
    with _hold_first_write(_publish, admin, published) as delayed:
        assert _delete(admin).status_code == 200
        if recreate:
            assert _upload(admin, _skill_zip_for(INVOICE)).status_code == 200
            if not published:
                assert _access(admin, [EVERYONE_READ]).status_code == 200
        before = _snapshot()
    assert delayed.result().status_code == 404
    assert _snapshot() == before and (recreate or not before[1]['grants'][INVOICE])


@pytest.mark.usefixtures('sharing')
@pytest.mark.parametrize('published', [False, True])
def test_waiting_publication_keeps_latest_directed_grants(package, user_matrix, published):
    assert _publish(package, not published).status_code == 200
    with _hold_first_write(_publish, package, published) as delayed:
        grants = [_group_read('new-group')] + ([] if published else [EVERYONE_READ])
        assert _access(user_matrix['X'], grants).status_code == 200
    assert delayed.result().status_code == 200
    assert _grants('ocu_skill', INVOICE) == [('group', 'new-group', 'read')] + ([PUBLIC] if published else [])


def test_publication_rechecks_sharing_after_waiting_for_the_package(package, denied):
    assert _publish(package, False).status_code == 200
    before = _snapshot()
    with _hold_first_write(_publish, package, True) as delayed:
        denied['sharing', 'public_skills'] = False
    assert delayed.result().status_code == 403
    assert _snapshot() == before


def test_withdrawal_removes_public_writes_and_preserves_other_resource_types(package):
    from open_webui.models.access_grants import AccessGrants

    asyncio.run(AccessGrants.grant_access('ocu_skill', INVOICE, 'user', '*', 'write'))
    asyncio.run(AccessGrants.grant_access('skill', INVOICE, *PUBLIC))
    try:
        assert _publish(package, True).status_code == 200
        assert _publish(package, False).status_code == 200
        assert _grants('ocu_skill', INVOICE) == [('group', 'old-group', 'read')]
        assert _grants('skill', INVOICE) == [PUBLIC]
    finally:
        asyncio.run(AccessGrants.revoke_access('skill', INVOICE, *PUBLIC))
