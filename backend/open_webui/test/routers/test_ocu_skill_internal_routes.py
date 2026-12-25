"""TestClient matrix for the OCU-facing internal registry routes: user-config and download."""

from __future__ import annotations

import asyncio
import hashlib
import time
import uuid
from concurrent.futures import ThreadPoolExecutor
from threading import Event
from unittest.mock import patch

import pytest
from open_webui.test.ocu_harness import _SelectRecorder, _session_headers, _wait_in_sql_hook, get_client
from open_webui.test.routers import test_ocu_skill_user_routes, test_ocu_skills
from open_webui.test.routers.test_ocu_skill_user_routes import MATRIX, _set_bypass, _toggle, _user_item, _user_listing
from open_webui.test.routers.test_ocu_skills import (
    DESCRIPTION_B,
    EVERYONE_READ,
    INVOICE,
    SKILLS_PATH,
    _registry_state,
    _reservation,
    _seed_skill,
    _skill_zip_for,
    _upload,
)

# Shared fixtures, bound by name so pytest resolves them here; their modules own their definitions.
user_matrix = test_ocu_skill_user_routes.user_matrix
admin = test_ocu_skills.admin
stored_invoice = test_ocu_skills.stored_invoice

INTERNAL_PATH = f'{SKILLS_PATH}/api/internal'
KEY_HEADER = 'X-Internal-Api-Key'


@pytest.fixture
def internal_key(monkeypatch):
    # Set after the app import: the routes must read the token per request, not at import.
    key = f'internal-{uuid.uuid4()}'
    monkeypatch.setenv('OCU_INTERNAL_TOKEN', key)
    return key


def _user_config_path(email: str) -> str:
    return f'{INTERNAL_PATH}/user-config/{email}'


def _download_path(name: str) -> str:
    return f'{INTERNAL_PATH}/skills/{name}/download'


def _user_config(email: str, key: str) -> dict:
    response = get_client().get(_user_config_path(email), headers={KEY_HEADER: key})
    assert response.status_code == 200, response.text
    assert b'PK\x03\x04' not in response.content
    return response.json()


def _config_names(email: str, key: str) -> list[str]:
    return [item['name'] for item in _user_config(email, key)['enabled_skills']]


def _download(name: str, key: str, params=None):
    return get_client().get(_download_path(name), headers={KEY_HEADER: key}, params=params)


def _pair(item):
    return {field: item[field] for field in ('generation', 'zip_sha256')}


def _item(name: str) -> dict:
    return {
        'name': name,
        'description': f'{name} description',
        'category': 'user',
        'zip_sha256': hashlib.sha256(b'PK\x03\x04' + name.encode()).hexdigest(),
        'generation': _reservation(name).generation,
    }


REJECTIONS = [
    'no-header',
    'wrong-value',
    'case-differs',
    'non-ascii',
    'admin-bearer-only',
    'admin-cookie-only',
    'empty-token-empty-header',
    'unset-token-no-header',
]


def _rejected_request(monkeypatch, case: str, key: str, admin_id: str) -> dict:
    """Headers for one rejection case; adjusts the configured token for the last two."""
    session = _session_headers(admin_id)
    if case == 'empty-token-empty-header':
        monkeypatch.setenv('OCU_INTERNAL_TOKEN', '')
        return {KEY_HEADER: ''}
    if case == 'unset-token-no-header':
        monkeypatch.delenv('OCU_INTERNAL_TOKEN', raising=False)
        return {}
    return {
        'no-header': {},
        'wrong-value': {KEY_HEADER: f'{key}-wrong'},
        'case-differs': {KEY_HEADER: key.upper()},
        # Starlette decodes header bytes as latin-1; a str compare_digest would raise TypeError (500).
        'non-ascii': {KEY_HEADER: 'é'.encode('latin-1')},
        'admin-bearer-only': session,
        'admin-cookie-only': {'Cookie': f'token={session["Authorization"].removeprefix("Bearer ")}'},
    }[case]


@pytest.mark.parametrize('route', ['user-config', 'download-existing', 'download-unknown', 'download-malformed'])
@pytest.mark.parametrize('case', REJECTIONS)
def test_internal_routes_refuse_every_request_without_the_key(user_matrix, internal_key, monkeypatch, route, case):
    headers = _rejected_request(monkeypatch, case, internal_key, user_matrix['X'].id)
    path = {
        'user-config': _user_config_path(user_matrix['M'].email),
        'download-existing': _download_path('open'),
        'download-unknown': _download_path('ghost'),
        'download-malformed': _download_path('open') + '?generation=%00&zip_sha256=x&zip_sha256=y',
    }[route]
    before = _registry_state(MATRIX)

    with _SelectRecorder() as recorder:
        response = get_client().get(path, headers=headers)

    # Same 401 for an existing and an unknown name: a bad key learns nothing, and no query ran.
    assert (response.status_code, response.content) == (401, b'')
    assert recorder.statements == []
    assert _registry_state(MATRIX) == before


def test_internal_key_is_read_at_request_time(user_matrix, internal_key, monkeypatch):
    email = user_matrix['M'].email
    assert _config_names(email, internal_key) == ['open', 'team']

    rotated = f'rotated-{uuid.uuid4()}'
    monkeypatch.setenv('OCU_INTERNAL_TOKEN', rotated)

    stale = get_client().get(_user_config_path(email), headers={KEY_HEADER: internal_key})
    assert (stale.status_code, stale.content) == (401, b'')
    assert _config_names(email, rotated) == ['open', 'team']


def test_user_config_returns_the_ocu_contract_shape(user_matrix, internal_key):
    email = user_matrix['M'].email

    with _SelectRecorder() as recorder:
        config = _user_config(email, internal_key)

    assert config == {'email': email, 'enabled_skills': [_item('open'), _item('team')]}
    for name, creator in [('open', 'X'), ('team', 'A')]:
        owner, generation = _reservation(name)
        assert owner == user_matrix[creator].id and uuid.UUID(generation).hex == generation
    assert _user_config(email, internal_key) == config
    recorder.assert_no_skill_data_select()


def test_user_config_excludes_the_callers_disabled_skill(user_matrix, internal_key):
    m = user_matrix['M']

    assert _toggle(m, 'open', False).status_code == 200

    assert _user_config(m.email, internal_key)['enabled_skills'] == [_item('team')]
    assert _user_listing(m) == [
        {'name': 'open', 'description': 'open description', 'display_name': None, 'enabled': False},
        {'name': 'team', 'description': 'team description', 'display_name': None, 'enabled': True},
    ]
    assert _config_names(user_matrix['N'].email, internal_key) == ['open']


@pytest.mark.parametrize(
    'caller,bypass,expected',
    [
        ('M', True, ['open', 'team']),
        ('M', False, ['open', 'team']),
        ('N', True, ['open']),
        ('N', False, ['open']),
        ('X', True, ['open']),
        ('X', False, ['open']),
        # No role filter: a pending user gets the wildcard grant, and bypass is admin-only.
        ('P', True, ['open']),
    ],
)
def test_user_config_matches_the_users_own_enabled_listing(
    user_matrix, internal_key, monkeypatch, caller, bypass, expected
):
    _set_bypass(monkeypatch, bypass)
    user = user_matrix[caller]

    names = _config_names(user.email, internal_key)

    assert names == expected
    if caller != 'P':
        assert names == [item['name'] for item in _user_listing(user) if item['enabled']]


def test_private_package_owner_can_toggle_without_a_grant_and_only_enabled_items_reach_ocu(user_matrix, internal_key):
    owner, stranger = user_matrix['N'], user_matrix['M']
    asyncio.run(_seed_skill('private', updated_at=int(time.time()), created_by=owner.id))
    before = _registry_state(('private',))
    assert before['grants']['private'] == []

    with _SelectRecorder() as recorder:
        assert _user_listing(owner) == [_user_item('open'), _user_item('private')]
        assert _config_names(owner.email, internal_key) == ['open', 'private']
        assert _user_listing(stranger) == [_user_item('open'), _user_item('team')]
        assert _config_names(stranger.email, internal_key) == ['open', 'team']
        denied = _toggle(stranger, 'private', False)
        assert denied.status_code == 404 and denied.content == _toggle(stranger, 'ghost', False).content
        assert _registry_state(('private',)) == before

        disabled = _toggle(owner, 'private', False)
        assert (disabled.status_code, disabled.json()) == (200, _user_item('private', False))
        assert _user_listing(owner) == [_user_item('open'), _user_item('private', False)]
        assert _config_names(owner.email, internal_key) == ['open']
        enabled = _toggle(owner, 'private', True)
        assert (enabled.status_code, enabled.json()) == (200, _user_item('private'))
        assert _config_names(owner.email, internal_key) == ['open', 'private']
    recorder.assert_no_skill_data_select()
    assert _registry_state(('private',)) == before


def test_user_config_email_lookup_is_case_insensitive_and_echoes_the_path(user_matrix, internal_key):
    upper = user_matrix['M'].email.upper()
    assert upper != user_matrix['M'].email

    config = _user_config(upper, internal_key)

    assert config == {'email': upper, 'enabled_skills': [_item('open'), _item('team')]}


def test_user_config_of_an_unknown_email_is_an_empty_list(user_matrix, internal_key):
    assert _user_config('nobody@harness.local', internal_key) == {'email': 'nobody@harness.local', 'enabled_skills': []}


def test_download_returns_the_bytes_user_config_advertises(admin, stored_invoice, internal_key, monkeypatch):
    # The uploader still owns the package after granting read only to a group they do not belong to.
    _set_bypass(monkeypatch, False)
    [advertised] = _user_config(admin.email, internal_key)['enabled_skills']

    response = _download(INVOICE, internal_key, _pair(advertised))

    assert response.status_code == 200
    assert response.headers['content-type'].startswith('application/zip')
    assert response.content == stored_invoice['body']
    assert advertised == {
        'name': INVOICE,
        'description': f'{INVOICE} skill',
        'category': 'user',
        'zip_sha256': hashlib.sha256(response.content).hexdigest(),
        'generation': _reservation().generation,
    }


def test_download_after_a_failed_replace_returns_the_previous_bytes(admin, stored_invoice, internal_key, monkeypatch):
    from sqlalchemy.ext.asyncio import AsyncSession

    _set_bypass(monkeypatch, True)
    [before] = _user_config(admin.email, internal_key)['enabled_skills']

    async def failing_commit(self):
        raise RuntimeError('injected commit failure')

    with patch.object(AsyncSession, 'commit', failing_commit):
        with pytest.raises(RuntimeError, match='injected commit failure'):
            _upload(admin, _skill_zip_for(INVOICE, description=DESCRIPTION_B))

    response = _download(INVOICE, internal_key, _pair(before))
    assert response.status_code == 200
    assert response.content == stored_invoice['body']
    assert hashlib.sha256(response.content).hexdigest() == before['zip_sha256']
    assert _user_config(admin.email, internal_key)['enabled_skills'] == [before]


def test_download_of_an_unknown_or_deleted_skill_is_404(user_matrix, internal_key, monkeypatch):
    x = user_matrix['X']
    [entry] = _user_config(x.email, internal_key)['enabled_skills']
    assert _download('open', internal_key, _pair(entry)).status_code == 200

    deleted = get_client().delete(f'{SKILLS_PATH}/open', headers=_session_headers(x.id))
    assert deleted.status_code == 200, deleted.text

    for name in ('open', 'ghost'):
        response = _download(name, internal_key)
        assert response.status_code == 404
        assert response.headers['content-type'].startswith('application/json')
    for bypass in (True, False):
        _set_bypass(monkeypatch, bypass)
        for user in user_matrix.values():
            assert 'open' not in _config_names(user.email, internal_key)


@pytest.mark.parametrize(
    'workspace,expected',
    [
        ('false', {'/api/internal/user-config/nobody@harness.local': 404, '/api/internal/skills/a/download': 404}),
        ('true', {'/api/internal/user-config/nobody@harness.local': 200}),
    ],
    ids=['workspace-off-404', 'workspace-on-positive-control'],
)
def test_fresh_process_internal_routes_follow_workspace_mount(workspace, expected):
    from open_webui.test.ocu_office_flag_process import run_office_flag_process

    key = f'fresh-{uuid.uuid4()}'
    result = run_office_flag_process(office='true', workspace=workspace, skills_paths=list(expected), skills_key=key)

    assert result['exit'] == 0, result['stderr'][-2000:]
    assert result['payload']['skills'] == expected
    assert key not in result['stdout'] + result['stderr']


def _conflict(response):
    assert (response.status_code, response.content) == (409, b'')


@pytest.mark.parametrize('field', ['generation', 'zip_sha256'])
def test_live_download_requires_one_exact_lowercase_pair(admin, stored_invoice, internal_key, field):
    pair = {'generation': _reservation().generation, 'zip_sha256': hashlib.sha256(stored_invoice['body']).hexdigest()}
    value = pair[field]
    _conflict(_download(INVOICE, internal_key))
    _conflict(_download(INVOICE, internal_key, {k: v for k, v in pair.items() if k != field}))
    _conflict(_download(INVOICE, internal_key, [*pair.items(), (field, value)]))
    for invalid in ('', value[:-1], value + '0', 'A' + value[1:], 'g' * len(value), '0' * len(value), value + '\n'):
        _conflict(_download(INVOICE, internal_key, {**pair, field: invalid}))


def test_replacement_invalidates_digest_and_identical_recreation_invalidates_generation(
    admin, stored_invoice, internal_key
):
    [old] = _user_config(admin.email, internal_key)['enabled_skills']
    body = _skill_zip_for(INVOICE, description=DESCRIPTION_B)
    assert _upload(admin, body).status_code == 200
    [replaced] = _user_config(admin.email, internal_key)['enabled_skills']
    assert replaced['generation'] == old['generation'] and replaced['zip_sha256'] != old['zip_sha256']
    _conflict(_download(INVOICE, internal_key, _pair(old)))
    assert get_client().delete(f'{SKILLS_PATH}/{INVOICE}', headers=_session_headers(admin.id)).status_code == 200
    assert _download(INVOICE, internal_key, _pair(replaced)).status_code == 404
    assert _upload(admin, body).status_code == 200
    [new] = _user_config(admin.email, internal_key)['enabled_skills']
    assert new['generation'] != replaced['generation'] and new['zip_sha256'] == replaced['zip_sha256']
    _conflict(_download(INVOICE, internal_key, _pair(replaced)))
    assert _download(INVOICE, internal_key, _pair(new)).content == body


@pytest.mark.parametrize('sharing', [True, False])
@pytest.mark.parametrize('endpoint', ['listing', 'internal', 'session'])
def test_registry_read_cannot_cross_a_private_recreation(user_matrix, internal_key, monkeypatch, sharing, endpoint):
    from open_webui.internal import db
    from sqlalchemy import event

    monkeypatch.setattr(db, 'DATABASE_ENABLE_SESSION_SHARING', sharing)
    owner, reader = user_matrix['X'], user_matrix['N']
    body = _skill_zip_for(INVOICE)
    assert _upload(owner, body).status_code == 200
    path = f'{SKILLS_PATH}/{INVOICE}'
    headers = _session_headers(owner.id)
    assert (
        get_client().post(f'{path}/access', json={'access_grants': [EVERYONE_READ]}, headers=headers).status_code == 200
    )
    previous = _user_config(reader.email, internal_key)
    entry = next(item for item in previous['enabled_skills'] if item['name'] == INVOICE)
    pair = {'generation': _reservation().generation, 'zip_sha256': hashlib.sha256(body).hexdigest()}
    download = f'{path}/download'
    reader_headers = _session_headers(reader.id)
    if endpoint == 'session':
        assert get_client().get(download, headers=reader_headers).content == body
    paused, release = Event(), Event()

    def pause(_conn, _cursor, statement, *_args):
        if not paused.is_set() and statement.startswith('SELECT') and 'FROM ocu_skill ' in statement:
            paused.set()
            assert _wait_in_sql_hook(release, 15)

    # Pause after the list selects metadata, or before the download selects the bytes.
    hook = 'after_cursor_execute' if endpoint == 'listing' else 'before_cursor_execute'
    event.listen(db.async_engine.sync_engine, hook, pause)
    try:
        with ThreadPoolExecutor(1) as pool:
            if endpoint == 'listing':
                read = pool.submit(_user_config, reader.email, internal_key)
            elif endpoint == 'session':
                read = pool.submit(get_client().get, download, headers=reader_headers)
            else:
                read = pool.submit(_download, INVOICE, internal_key, pair)
            try:
                assert paused.wait(10)
                assert get_client().delete(path, headers=headers).status_code == 200
                assert _upload(owner, _skill_zip_for(INVOICE, description=DESCRIPTION_B)).status_code == 200
                assert _reservation().generation != pair['generation']
            finally:
                release.set()
    finally:
        event.remove(db.async_engine.sync_engine, hook, pause)
    if endpoint == 'listing':
        assert _pair(entry) == pair and read.result() == previous
    elif endpoint == 'session':
        # The selected snapshot may include the old package, never the new private bytes.
        result = read.result()
        assert (result.status_code == 200 and result.content == body) or (
            result.status_code == 404 and b'PK\x03\x04' not in result.content
        )
        assert get_client().get(download, headers=reader_headers).status_code == 404
    else:
        _conflict(read.result())
    assert INVOICE not in _config_names(reader.email, internal_key)
