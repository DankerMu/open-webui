"""Employee uploads must pass both the request and locked ownership checks (#1306)."""

import asyncio
import hashlib
from unittest.mock import patch

import pytest
from open_webui.test.ocu_harness import _delete_user, _insert_user, _session_headers, get_client
from open_webui.test.routers import test_ocu_skill_publish
from open_webui.test.routers.test_ocu_skill_delete import _access, _delete, _hold_first_write, _snapshot
from open_webui.test.routers.test_ocu_skill_internal_routes import _config_names
from open_webui.test.routers.test_ocu_skill_publish import _publish
from open_webui.test.routers.test_ocu_skill_user_routes import _set_bypass, _toggle, _user_listing
from open_webui.test.routers.test_ocu_skills import (
    ADMIN_PATH,
    EVERYONE_READ,
    INVOICE,
    REJECTED_UPLOADS,
    SKILLS_PATH,
    UPLOAD_PATH,
    _listing,
    _race_creations,
    _reservation,
    _skill_zip_for,
    _upload,
)
from open_webui.test.routers.test_skill_center_install import _change
from sqlalchemy.ext.asyncio import AsyncSession

user_matrix = test_ocu_skill_publish.user_matrix
denied = test_ocu_skill_publish.denied
internal_key = test_ocu_skill_publish.internal_key
sharing = test_ocu_skill_publish.sharing
permissions = test_ocu_skill_publish.permissions
pytestmark = pytest.mark.usefixtures('permissions')


def test_upload_checks_the_session_and_management_permission_before_consuming_any_body(user_matrix, denied):
    reads = []

    def stream():
        reads.append(True)
        yield _skill_zip_for(INVOICE)

    def submit(user):
        headers = _session_headers(user.id) if user else {}
        return get_client().post(UPLOAD_PATH, content=stream(), headers=headers)

    before = _snapshot()
    for caller in (None, user_matrix['P']):
        assert submit(caller).status_code == 401
    denied['workspace', 'skills'] = False
    for can_import in (False, True):
        denied['workspace', 'skills_import'] = can_import
        assert submit(user_matrix['M']).status_code == 403
    assert not reads and _snapshot() == before
    assert submit(user_matrix['X']).status_code == 200
    assert reads == [True]


def test_employee_upload_is_private_and_publication_does_not_install_for_others(
    user_matrix, internal_key, monkeypatch, denied
):
    owner, reader, admin = (user_matrix[k] for k in ('A', 'N', 'X'))
    _set_bypass(monkeypatch, True)
    denied['sharing', 'skills'] = False
    body = _skill_zip_for(INVOICE)
    response = _upload(owner, body)
    assert response.status_code == 200
    assert response.json() == {
        'name': INVOICE,
        'description': f'{INVOICE} skill',
        'zip_sha256': hashlib.sha256(body).hexdigest(),
        'size': len(body),
    }
    assert _listing(get_client(), admin)[INVOICE]['access_grants'] == []
    assert INVOICE not in [item['name'] for item in _user_listing(reader)]
    assert INVOICE in _config_names(owner.email, internal_key)
    assert get_client().get(ADMIN_PATH, headers=_session_headers(owner.id)).status_code == 401
    assert _access(owner, [EVERYONE_READ]).status_code == 401
    assert _publish(owner, True).status_code == 403
    denied['sharing', 'skills'] = True
    assert _publish(owner, True).status_code == 200
    try:
        for user in (reader, admin):
            assert INVOICE not in _config_names(user.email, internal_key)
            assert _change(user, 'uploaded', True)['enabled']
            assert INVOICE in _config_names(user.email, internal_key)
    finally:
        assert _delete(owner).status_code == 200


def test_employee_and_admin_replacements_keep_ownership_and_choices_then_owner_recreates_privately(user_matrix):
    owner, reader, admin = (user_matrix[k] for k in ('A', 'N', 'X'))
    assert _upload(owner, _skill_zip_for(INVOICE)).status_code == 200
    assert _publish(owner, True).status_code == 200
    label = f'{SKILLS_PATH}/{INVOICE}/display-name'
    assert (
        get_client().post(label, json={'display_name': '发票'}, headers=_session_headers(admin.id)).status_code == 200
    )
    try:
        _change(reader, 'uploaded', True)
        assert _toggle(reader, INVOICE, False).status_code == 200
        original, state, choices, first = _snapshot()
        for actor in (owner, admin):
            body = _skill_zip_for(INVOICE, description=f'replaced by {actor.role}')
            assert _upload(actor, body).status_code == 200
            reservation, current, additions, skill = _snapshot()
            assert (reservation, current, additions) == (original, state, choices)
            assert skill.created_at == first.created_at and skill.created_by == original.owner_id == owner.id
            assert skill.display_name == '发票' and skill.data == body
    finally:
        assert _delete(owner).status_code == 200
    assert _upload(owner, body).status_code == 200
    reservation, state, choices, skill = _snapshot()
    assert reservation.generation != original.generation and skill.created_by == owner.id
    assert not choices and not state['grants'][INVOICE] and not state['disables'][INVOICE]
    assert skill.display_name is None


def test_read_access_and_a_reused_email_cannot_take_over_a_live_or_reserved_name(user_matrix):
    owner, other = user_matrix['A'], user_matrix['N']
    body = _skill_zip_for(INVOICE)
    assert _upload(owner, body).status_code == 200

    def rejected(user):
        before = _snapshot()
        response = _upload(user, _skill_zip_for(INVOICE, description='not mine'))
        assert response.status_code == 409
        assert response.json() == {'detail': f"skill '{INVOICE}' already exists"}
        assert _snapshot() == before

    rejected(other)
    assert _publish(owner, True).status_code == 200
    rejected(other)
    assert _delete(owner).status_code == 200
    rejected(other)
    asyncio.run(_delete_user(owner.id))
    successor = asyncio.run(_insert_user(role='user', prefix='successor', email=owner.email))
    try:
        assert successor.id != owner.id and successor.email == owner.email
        rejected(successor)
        assert _reservation().owner_id == owner.id
    finally:
        asyncio.run(_delete_user(successor.id))


@pytest.mark.usefixtures('sharing')
def test_employee_first_upload_has_only_one_winner(user_matrix):
    _race_creations([user_matrix['A'], user_matrix['N']])


@pytest.mark.parametrize('case', list(REJECTED_UPLOADS))
def test_employee_invalid_or_oversized_upload_keeps_existing_bytes_and_reservations(user_matrix, case):
    owner = user_matrix['A']
    assert _upload(owner, _skill_zip_for(INVOICE)).status_code == 200
    before = _snapshot()
    build, status, _ = REJECTED_UPLOADS[case]
    assert _upload(owner, build()).status_code == status
    assert _snapshot() == before


@pytest.mark.usefixtures('sharing')
@pytest.mark.parametrize('replace', [False, True])
def test_employee_losing_permission_during_upload_cannot_commit(user_matrix, denied, replace):
    owner = user_matrix['A']
    if replace:
        assert _upload(owner, _skill_zip_for(INVOICE)).status_code == 200
    before = _snapshot()
    with _hold_first_write(_upload, owner, _skill_zip_for(INVOICE, description='pending')) as delayed:
        denied['workspace', 'skills'] = False
    assert delayed.result().status_code == 403
    assert _snapshot() == before


def test_failed_employee_upload_does_not_block_another_owner(user_matrix):
    body = _skill_zip_for(INVOICE)
    with patch.object(AsyncSession, 'commit', side_effect=RuntimeError('write failed')):
        with pytest.raises(RuntimeError, match='write failed'):
            _upload(user_matrix['A'], body)
    assert _reservation() is None and _snapshot()[3] is None
    assert _upload(user_matrix['M'], body).status_code == 200
    assert _reservation().owner_id == user_matrix['M'].id
