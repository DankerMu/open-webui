"""The signed-in reader downloads an original package independently of its enablement (#1293)."""

import asyncio
import hashlib
from urllib.parse import quote

import pytest
from open_webui.test.ocu_harness import _session_headers, get_client
from open_webui.test.routers import test_ocu_skill_delete
from open_webui.test.routers.test_models_access_update import _read
from open_webui.test.routers.test_ocu_skill_delete import _access, _delete, _snapshot
from open_webui.test.routers.test_ocu_skill_internal_routes import KEY_HEADER, _download_path
from open_webui.test.routers.test_ocu_skill_user_routes import _set_bypass, _toggle
from open_webui.test.routers.test_ocu_skills import INVOICE, SKILLS_PATH, _listing, _seed_skill, _skill_zip_for, _upload

user_matrix = test_ocu_skill_delete.user_matrix
internal_key = test_ocu_skill_delete.internal_key
denied = test_ocu_skill_delete.denied
URL = f'{SKILLS_PATH}/{INVOICE}/download'


def _fetch_zip(user, name=INVOICE):
    return get_client().get(f'{SKILLS_PATH}/{quote(name, safe="")}/download', headers=_session_headers(user.id))


def _assert_zip(response, name, body):
    assert response.status_code == 200
    assert response.headers['content-type'] == 'application/zip'
    assert response.headers['content-disposition'] == f'attachment; filename="{name}.zip"'
    assert 'no-store' in response.headers['cache-control']
    assert response.content == body


def _assert_refusal(response, status):
    assert response.status_code == status
    assert 'content-disposition' not in response.headers
    assert 'application/zip' not in response.headers.get('content-type', '')
    assert b'PK\x03\x04' not in response.content


def test_download_preserves_bytes_and_preferences_before_addition_and_after_disable(user_matrix, denied):
    admin, reader = user_matrix['X'], user_matrix['N']
    denied['workspace', 'skills'] = False
    body = _skill_zip_for(INVOICE, ('invoice-builder/notes.bin', b'\x00\xff'))
    uploaded = _upload(admin, body)
    assert uploaded.status_code == 200
    assert _access(admin, [_read(reader.id)]).status_code == 200
    label = get_client().post(
        f'{SKILLS_PATH}/{INVOICE}/display-name', json={'display_name': '发票.报表'}, headers=_session_headers(admin.id)
    )
    assert label.status_code == 200
    for disabled in (False, True):
        if disabled:
            assert _toggle(reader, INVOICE, False).status_code == 200
        before = _snapshot()
        assert before[2] == set() and before[3].display_name == '发票.报表'
        response = _fetch_zip(reader)
        _assert_zip(response, INVOICE, body)
        assert hashlib.sha256(response.content).hexdigest() == uploaded.json()['zip_sha256']
        assert _snapshot() == before

    assert _access(admin, []).status_code == 200
    missing = _fetch_zip(reader, 'unknown')
    revoked = _fetch_zip(reader)
    _assert_refusal(missing, 404)
    _assert_refusal(revoked, 404)
    assert revoked.content == missing.content
    assert _delete(admin).status_code == 200
    assert _snapshot()[0] is not None
    _assert_refusal(_fetch_zip(admin), 404)


def test_personal_authority_is_independent_of_management_and_registry_authentication(
    user_matrix, internal_key, monkeypatch
):
    admin = user_matrix['X']
    _set_bypass(monkeypatch, False)
    assert 'hidden' in _listing(get_client(), admin)
    _assert_refusal(_fetch_zip(admin, 'hidden'), 404)
    _set_bypass(monkeypatch, True)
    _assert_zip(_fetch_zip(admin, 'hidden'), 'hidden', b'PK\x03\x04hidden')
    _assert_refusal(_fetch_zip(user_matrix['N'], 'hidden'), 404)
    assert _upload(admin, _skill_zip_for(INVOICE)).status_code == 200
    for headers in ({}, _session_headers(user_matrix['P'].id), {KEY_HEADER: internal_key}):
        _assert_refusal(get_client().get(URL, headers=headers), 401)
    _assert_refusal(get_client().get(_download_path(INVOICE), headers=_session_headers(admin.id)), 401)


@pytest.mark.parametrize('who,name', [('A', 'hidden'), ('M', 'team'), ('N', 'open')])
def test_owner_group_and_public_readers_without_an_internal_key(user_matrix, who, name, monkeypatch):
    monkeypatch.delenv('OCU_INTERNAL_TOKEN', raising=False)
    _assert_zip(_fetch_zip(user_matrix[who], name), name, b'PK\x03\x04' + name.encode())


@pytest.mark.parametrize('name', ['z', '0' + 'z' * 63])
def test_attachment_name_accepts_valid_boundaries_and_rejects_unsafe_stored_names(user_matrix, name):
    owner = user_matrix['A']
    asyncio.run(_seed_skill(name, updated_at=23, created_by=owner.id))
    _assert_zip(_fetch_zip(owner, name), name, b'PK\x03\x04' + name.encode())
    for bad in ('A', '-bad', 'x' * 65, 'invoice.zip', 'bad"file', 'bad\r\nheader'):
        asyncio.run(_seed_skill(bad, updated_at=23, created_by=owner.id))
        _assert_refusal(_fetch_zip(owner, bad), 404)
