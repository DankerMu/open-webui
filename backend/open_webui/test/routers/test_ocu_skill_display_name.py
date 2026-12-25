"""Uploaded-skill display names: management, personal listings and the internal contract that ignores them."""

from __future__ import annotations

import asyncio
import json
from unittest.mock import patch

import pytest
from open_webui.test.ocu_harness import _installed, _SelectRecorder, _session_headers, get_client
from open_webui.test.routers import test_ocu_skill_delete, test_ocu_skill_internal_routes, test_ocu_skills
from open_webui.test.routers.test_models_access_update import _read
from open_webui.test.routers.test_ocu_skill_delete import _access, _delete, _hold_first_write, _snapshot
from open_webui.test.routers.test_ocu_skill_internal_routes import _user_config
from open_webui.test.routers.test_ocu_skill_user_routes import _set_bypass, _toggle, _user_listing
from open_webui.test.routers.test_ocu_skills import (
    ADMIN_PATH,
    DESCRIPTION_B,
    EVERYONE_READ,
    INVOICE,
    SKILLS_PATH,
    _registry_state,
    _skill_zip_for,
    _upload,
)
from sqlalchemy.ext.asyncio import AsyncSession

# Shared fixtures, bound by name so pytest resolves them here; their modules own their definitions.
admin = test_ocu_skills.admin
member = test_ocu_skills.member
seeded_grants = test_ocu_skills.seeded_grants
registry = test_ocu_skills.registry
internal_key = test_ocu_skill_internal_routes.internal_key
user_matrix = test_ocu_skill_delete.user_matrix
sharing = test_ocu_skill_delete.sharing
denied = test_ocu_skill_delete.denied
package = test_ocu_skill_delete.package

INVOICE_DISPLAY_NAME = '发票生成'


def _store_display_name(name: str, display_name: str) -> None:
    from open_webui.internal.db import get_async_db
    from sqlalchemy import text

    async def write():
        async with get_async_db() as db:
            query = text('UPDATE ocu_skill SET display_name = :display_name WHERE name = :name')
            await db.execute(query, {'display_name': display_name, 'name': name})
            await db.commit()

    asyncio.run(write())


def _display_names(items: list[dict]) -> dict[str, str | None]:
    return {item['name']: item['display_name'] for item in items}


def _admin_listing(admin) -> list[dict]:
    response = get_client().get(ADMIN_PATH, headers=_session_headers(admin.id))
    assert response.status_code == 200, response.text
    return response.json()


def _access_update(admin) -> dict:
    path, headers = f'{SKILLS_PATH}/a/access', _session_headers(admin.id)
    response = get_client().post(path, json={'access_grants': [EVERYONE_READ]}, headers=headers)
    assert response.status_code == 200, response.text
    return response.json()


def _toggled(user, name: str) -> dict:
    response = _toggle(user, name, False)
    assert response.status_code == 200, response.text
    return response.json()


def test_every_webui_listing_carries_a_null_display_name_for_an_existing_skill(admin, member, seeded_grants):
    assert _display_names(_admin_listing(admin)) == {'a': None, 'b': None}
    assert _access_update(admin)['display_name'] is None
    assert _display_names(_user_listing(member)) == {'a': None}
    toggled = _toggled(member, 'a')
    assert (toggled['name'], toggled['enabled'], toggled['display_name']) == ('a', False, None)


def test_a_stored_display_name_reaches_every_webui_listing(admin, member, seeded_grants, monkeypatch):
    _store_display_name('a', INVOICE_DISPLAY_NAME)
    # Bypass lets the administrator's granted list hold both skills: one named, one not.
    _set_bypass(monkeypatch, True)

    assert _display_names(_admin_listing(admin)) == {'a': INVOICE_DISPLAY_NAME, 'b': None}
    assert _access_update(admin)['display_name'] == INVOICE_DISPLAY_NAME
    assert _display_names(_user_listing(admin)) == {'a': INVOICE_DISPLAY_NAME, 'b': None}
    assert _display_names(_user_listing(member)) == {'a': INVOICE_DISPLAY_NAME}
    toggled = _toggled(member, 'a')
    assert (toggled['name'], toggled['enabled'], toggled['display_name']) == ('a', False, INVOICE_DISPLAY_NAME)


def test_internal_user_config_keeps_its_keys_when_a_skill_has_a_display_name(member, seeded_grants, internal_key):
    _store_display_name('a', INVOICE_DISPLAY_NAME)

    with _installed(member.id, 'a'):
        config = _user_config(member.email, internal_key)

    assert set(config) == {'email', 'enabled_skills'}
    assert [item['name'] for item in config['enabled_skills']] == ['a']
    assert [set(item) for item in config['enabled_skills']] == [
        {'name', 'description', 'category', 'generation', 'zip_sha256'}
    ]


LENGTH_DETAIL = 'display name must be at most 32 characters'
ANGLE_DETAIL = 'display name must not contain < or >'
CONTROL_DETAIL = 'display name must not contain control characters'
SURROGATE_DETAIL = 'display name must not contain surrogate characters'
FORMAT_DETAIL = 'display name must not contain invisible format characters'
VISIBLE_DETAIL = 'display name must contain a visible character'


def _set(user, name: str, body):
    headers = {} if user is None else _session_headers(user.id)
    return get_client().post(f'{SKILLS_PATH}/{name}/display-name', json=body, headers=headers)


def _set_raw(admin, name: str, body: dict):
    # httpx's json= cannot encode a lone surrogate; json.dumps escapes it as \ud800.
    headers = {**_session_headers(admin.id), 'Content-Type': 'application/json'}
    content = json.dumps(body).encode('ascii')
    return get_client().post(f'{SKILLS_PATH}/{name}/display-name', content=content, headers=headers)


def _admin_display_name(admin, name: str = 'a') -> str | None:
    return _display_names(_admin_listing(admin))[name]


def _admin_item_for(admin, name: str) -> dict:
    return {item['name']: item for item in _admin_listing(admin)}[name]


@pytest.mark.parametrize('submitted', ['\u3000 发票生成\t\n', ' 发票生成'], ids=['ideographic-and-edge-cc', 'leading'])
def test_set_trims_and_writes_only_the_display_name(admin, seeded_grants, submitted):
    from open_webui.models.ocu_skills import OcuSkills

    before_item, before_state = _admin_item_for(admin, 'a'), _registry_state()
    before_row = asyncio.run(OcuSkills.get_metadata('a'))

    response = _set(admin, 'a', {'display_name': submitted})

    assert response.status_code == 200, response.text
    body = response.json()
    assert body == {**before_item, 'display_name': INVOICE_DISPLAY_NAME}
    assert body == _admin_item_for(admin, 'a')
    assert (body['updated_at'], body['access_grants']) == (seeded_grants['now'], [EVERYONE_READ])
    after_row = asyncio.run(OcuSkills.get_metadata('a'))
    assert after_row == before_row.model_copy(update={'display_name': INVOICE_DISPLAY_NAME})
    assert _registry_state() == before_state


@pytest.mark.parametrize(
    'submitted,stored',
    [
        ('发' * 32, '发' * 32),
        ('  ' + '发' * 32 + '  ', '发' * 32),
        ('发票|生成', '发票|生成'),
        ('发票 生成', '发票 生成'),
        ('e\u0301', 'e\u0301'),
        ('📄发票', '📄发票'),
    ],
    ids=['32-cjk', '32-cjk-padded', 'pipe', 'inner-space', 'letter-and-combining-mark', 'symbol'],
)
def test_accepted_names_are_stored_as_trimmed(admin, seeded_grants, submitted, stored):
    response = _set(admin, 'a', {'display_name': submitted})

    assert response.status_code == 200, response.text
    assert response.json()['display_name'] == stored
    assert _admin_display_name(admin) == stored


def test_display_names_need_not_be_unique(admin, seeded_grants):
    for name in ('a', 'b'):
        response = _set(admin, name, {'display_name': INVOICE_DISPLAY_NAME})
        assert response.status_code == 200, response.text

    assert _display_names(_admin_listing(admin)) == {'a': INVOICE_DISPLAY_NAME, 'b': INVOICE_DISPLAY_NAME}


@pytest.mark.parametrize(
    'submitted,detail',
    [
        ('发' * 33, LENGTH_DETAIL),
        ('发<票', ANGLE_DETAIL),
        ('发>票', ANGLE_DETAIL),
        ('发\n票', CONTROL_DETAIL),
        ('发\t票', CONTROL_DETAIL),
        # NUL is neither a line break nor a tab: the rule is Unicode category Cc, not a blacklist.
        ('发\x00票', CONTROL_DETAIL),
        ('发\u202e票', FORMAT_DETAIL),
        ('发\u2066票', FORMAT_DETAIL),
        ('发\u200b票', FORMAT_DETAIL),
        ('发\u200d票', FORMAT_DETAIL),
        # str.strip() keeps edge format characters.
        ('\ufeff发票', FORMAT_DETAIL),
        ('发票\u200b', FORMAT_DETAIL),
        # Also lacks a visible character: Cf is checked first (#804 item 3).
        ('\u200b', FORMAT_DETAIL),
        ('\u0301', VISIBLE_DETAIL),
        ('\u0301\u0302', VISIBLE_DETAIL),
        # Each breaks two rules; the first in design Decision 3 order wins.
        ('<\u200b', ANGLE_DETAIL),
        ('发\n\u200b票', CONTROL_DETAIL),
        ('\u200b\u0301', FORMAT_DETAIL),
        ('发' * 32 + '\u200b', LENGTH_DETAIL),
    ],
    ids=[
        '33-cjk',
        'lt',
        'gt',
        'newline',
        'tab',
        'nul',
        'rlo',
        'lri',
        'zwsp',
        'zwj',
        'leading-bom',
        'trailing-zwsp',
        'zwsp-alone',
        'combining-mark',
        'combining-marks',
        'angle-before-format',
        'control-before-format',
        'format-before-visible',
        'length-before-format',
    ],
)
def test_rule_violation_is_400_with_its_reason_and_keeps_the_name(admin, seeded_grants, submitted, detail):
    _store_display_name('a', INVOICE_DISPLAY_NAME)

    response = _set(admin, 'a', {'display_name': submitted})

    assert (response.status_code, response.json()) == (400, {'detail': detail})
    assert _admin_display_name(admin) == INVOICE_DISPLAY_NAME


@pytest.mark.parametrize(
    'submitted,detail',
    [
        ('发\ud800票', SURROGATE_DETAIL),
        ('\udc00发', SURROGATE_DETAIL),
        # Each breaks two rules; the first in design Decision 3 order wins.
        ('发\n\ud800', CONTROL_DETAIL),
        ('\ud800\u200b', SURROGATE_DETAIL),
        ('\ud800', SURROGATE_DETAIL),
    ],
    ids=['inside', 'leading', 'control-before-surrogate', 'surrogate-before-format', 'surrogate-before-visible'],
)
def test_lone_surrogate_is_400_not_a_failed_write_and_keeps_the_name(admin, seeded_grants, submitted, detail):
    _store_display_name('a', INVOICE_DISPLAY_NAME)

    response = _set_raw(admin, 'a', {'display_name': submitted})

    assert (response.status_code, response.json()) == (400, {'detail': detail})
    assert _admin_display_name(admin) == INVOICE_DISPLAY_NAME


def test_a_name_stored_before_the_rule_is_listed_as_is(admin, member, seeded_grants):
    # The rule is write-only: listings do not re-check a stored name (design Decision 3).
    _store_display_name('a', '发\u200b票')

    assert _admin_display_name(admin) == '发\u200b票'
    assert _display_names(_user_listing(member)) == {'a': '发\u200b票'}


@pytest.mark.parametrize('submitted', ['', '   ', '\t', None], ids=['empty', 'spaces', 'tab', 'null'])
def test_clear_stores_null(admin, seeded_grants, submitted):
    _store_display_name('a', INVOICE_DISPLAY_NAME)

    response = _set(admin, 'a', {'display_name': submitted})

    assert response.status_code == 200, response.text
    assert response.json()['display_name'] is None
    assert _admin_display_name(admin) is None


@pytest.mark.parametrize(
    'body', [{}, {'display_name': 123}, {'display_name': True}, []], ids=['missing', 'number', 'boolean', 'array']
)
def test_malformed_body_is_422_and_keeps_the_name(admin, seeded_grants, body):
    _store_display_name('a', INVOICE_DISPLAY_NAME)

    assert _set(admin, 'a', body).status_code == 422
    assert _admin_display_name(admin) == INVOICE_DISPLAY_NAME


def test_unknown_name_is_404_after_validation_and_creates_nothing(admin, seeded_grants):
    from open_webui.models.ocu_skills import OcuSkills

    # Body validation (422), then the rule (400), then the setter (404).
    assert _set(admin, 'ghost', {}).status_code == 422
    rejected = _set(admin, 'ghost', {'display_name': '<x>'})
    assert (rejected.status_code, rejected.json()) == (400, {'detail': ANGLE_DETAIL})

    response = _set(admin, 'ghost', {'display_name': INVOICE_DISPLAY_NAME})

    assert response.status_code == 404
    assert asyncio.run(OcuSkills.get_metadata('ghost')) is None
    assert list(_display_names(_admin_listing(admin))) == ['a', 'b']


@pytest.mark.parametrize('body', [{'display_name': '新名'}, {}], ids=['valid-body', 'missing-key'])
@pytest.mark.parametrize('caller', ['user-role', 'no-session'])
def test_read_only_or_unauthenticated_caller_cannot_change_the_name(admin, member, seeded_grants, caller, body):
    _store_display_name('a', INVOICE_DISPLAY_NAME)

    response = _set(member if caller == 'user-role' else None, 'a', body)

    assert response.status_code == (401 if caller == 'no-session' else 403 if body else 422)
    assert _admin_display_name(admin) == INVOICE_DISPLAY_NAME


def test_set_does_not_select_skill_data(admin, seeded_grants):
    with _SelectRecorder() as recorder:
        response = _set(admin, 'a', {'display_name': INVOICE_DISPLAY_NAME})

    assert response.status_code == 200, response.text
    recorder.assert_no_skill_data_select()


@pytest.mark.usefixtures('registry')
def test_replace_upload_keeps_the_display_name(admin):
    assert _upload(admin, _skill_zip_for(INVOICE)).status_code == 200
    assert _set(admin, INVOICE, {'display_name': INVOICE_DISPLAY_NAME}).status_code == 200
    before = _admin_item_for(admin, INVOICE)

    assert _upload(admin, _skill_zip_for(INVOICE, description=DESCRIPTION_B)).status_code == 200

    after = _admin_item_for(admin, INVOICE)
    assert after['display_name'] == INVOICE_DISPLAY_NAME
    assert after['zip_sha256'] != before['zip_sha256'] and after['description'] == DESCRIPTION_B


@pytest.mark.usefixtures('registry')
def test_delete_then_reupload_starts_without_a_display_name(admin):
    assert _upload(admin, _skill_zip_for(INVOICE)).status_code == 200
    assert _set(admin, INVOICE, {'display_name': INVOICE_DISPLAY_NAME}).status_code == 200

    deleted = get_client().delete(f'{SKILLS_PATH}/{INVOICE}', headers=_session_headers(admin.id))
    assert (deleted.status_code, deleted.json()) == (200, True)
    assert _upload(admin, _skill_zip_for(INVOICE)).status_code == 200

    assert _admin_display_name(admin, INVOICE) is None


@pytest.mark.usefixtures('sharing')
@pytest.mark.parametrize('enabled', [True, False])
def test_owner_can_label_and_clear_without_receiving_grants(package, user_matrix, internal_key, denied, enabled):
    denied['workspace', 'skills'] = True
    denied['sharing', 'skills'] = denied['sharing', 'public_skills'] = False
    owner, reader, manager = package, user_matrix['M'], user_matrix['X']
    assert _access(manager, [_read(reader.id)]).status_code == 200
    if not enabled:
        assert _toggle(owner, INVOICE, False).status_code == 200
    config = _user_config(owner.email, internal_key)
    reservation, state, choices, row = _snapshot()
    for submitted, stored in [
        (' 发票|模板 ', '发票|模板'),
        ('发' * 32, '发' * 32),
        ('  ', None),
        ('重设', '重设'),
        ('', None),
        ('新名', '新名'),
        (None, None),
    ]:
        with _SelectRecorder() as recorder:
            result = _set(owner, INVOICE, {'display_name': submitted})
        assert result.status_code == 200
        assert result.json() == {
            'name': INVOICE,
            'description': f'{INVOICE} description',
            'display_name': stored,
            'enabled': enabled,
        }
        recorder.assert_no_skill_data_select()
        assert _snapshot() == (reservation, state, choices, row.model_copy(update={'display_name': stored}))
        assert _user_config(owner.email, internal_key) == config

    with _SelectRecorder() as recorder:
        result = _set(manager, INVOICE, {'display_name': '管理员'})
    assert result.status_code == 200
    assert result.json() == _admin_item_for(manager, INVOICE)
    assert result.json()['access_grants'] == [_read(reader.id)]
    recorder.assert_no_skill_data_select()


def test_owner_validation_errors_leave_unregistered_skill_unchanged(package, denied):
    denied['workspace', 'skills'] = True
    before = _snapshot()
    for body in ({}, {'display_name': 1}, {'display_name': False}, []):
        assert _set(package, INVOICE, body).status_code == 422
    for value, detail in [
        ('发' * 33, LENGTH_DETAIL),
        ('<', ANGLE_DETAIL),
        ('a\nb', CONTROL_DETAIL),
        ('\ud800', SURROGATE_DETAIL),
        ('\u200b', FORMAT_DETAIL),
        ('\u0301', VISIBLE_DETAIL),
    ]:
        response = _set_raw(package, INVOICE, {'display_name': value})
        assert (response.status_code, response.json()) == (400, {'detail': detail})
    assert _snapshot() == before


@pytest.mark.parametrize('caller,status', [('P', 401), ('A', 404), ('M', 403), ('N', 403)])
def test_label_denials_reveal_no_unreadable_name_and_write_nothing(package, user_matrix, denied, caller, status):
    if caller == 'M':
        assert _access(user_matrix['X'], [_read(user_matrix['M'].id)]).status_code == 200
    denied['workspace', 'skills'] = caller != 'N'
    denied['workspace', 'skills_import'] = True
    before = _snapshot()
    request = {'display_name': '不能修改'}
    result = _set(user_matrix[caller], INVOICE, request)
    assert result.status_code == status
    if status == 404:
        missing = _set(user_matrix[caller], 'absent', request)
        assert missing.status_code == 404 and missing.content == result.content
    assert _snapshot() == before


@pytest.mark.usefixtures('sharing')
@pytest.mark.parametrize('caller', ['N', 'X'])
def test_late_label_cannot_change_a_recreated_package(user_matrix, denied, caller):
    denied['workspace', 'skills'] = True
    owner = user_matrix['N']
    body = _skill_zip_for(INVOICE)
    assert _upload(owner, body).status_code == 200
    actor = user_matrix[caller]
    assert _set(actor, INVOICE, {'display_name': '先前名称'}).status_code == 200
    original = _snapshot()
    with _hold_first_write(_set, actor, INVOICE, {'display_name': '迟到'}) as delayed:
        assert _delete(owner).status_code == 200
        assert _upload(owner, body).status_code == 200
        current = _snapshot()
    assert current[0].generation != original[0].generation and current[3].display_name is None
    assert delayed.result().status_code == 404
    assert _snapshot() == current


@pytest.mark.usefixtures('sharing')
def test_waiting_owner_loses_management_before_label_change(package, denied):
    denied['workspace', 'skills'] = True
    assert _set(package, INVOICE, {'display_name': '原名'}).status_code == 200
    before = _snapshot()
    with _hold_first_write(_set, package, INVOICE, {'display_name': None}) as delayed:
        denied['workspace', 'skills'] = False
    assert delayed.result().status_code == 403
    assert _snapshot() == before


@pytest.mark.usefixtures('sharing')
@pytest.mark.parametrize('caller', ['N', 'X'])
def test_label_commit_failure_rolls_back_name_and_reservation(package, user_matrix, denied, caller):
    denied['workspace', 'skills'] = caller == 'N'
    before = _snapshot()
    assert before[0] is None
    actor = user_matrix[caller]
    with patch.object(AsyncSession, 'commit', side_effect=RuntimeError('commit failed')):
        with pytest.raises(RuntimeError, match='commit failed'):
            _set(actor, INVOICE, {'display_name': '新名'})
    assert _snapshot() == before
    assert _set(actor, INVOICE, {'display_name': '重试'}).status_code == 200
    assert _snapshot()[0].owner_id == package.id
