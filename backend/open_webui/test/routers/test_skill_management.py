"""Native skill writes require current workspace permission and resource authority (#1285)."""

import asyncio

import pytest
from open_webui.test.ocu_harness import _session_headers, _unique, get_client
from open_webui.test.routers import test_models_access_update
from open_webui.test.routers.test_models_access_update import _read, _send, _user
from open_webui.test.routers.test_resource_write_transaction import SKILL, _grants
from open_webui.test.utils.test_agent_publish import _insert_skill

made = test_models_access_update.made
denied = test_models_access_update.denied
BASE = '/api/v1/skills'
WRITES = pytest.mark.parametrize('action', ['update', 'access/update', 'toggle', 'delete'])


def _stored(skill_id):
    from open_webui.models.skills import Skills

    return asyncio.run(Skills.get_skill_by_id(skill_id))


@pytest.fixture
def published(monkeypatch):
    from open_webui import events

    captured = []

    class Sink:
        async def handle_event(self, app, event, *, request):
            if event.resource == 'skill':
                captured.append((event.event, event.subject['id'], event.data['name']))

    monkeypatch.setattr(events, 'EVENT_SINKS', [Sink()])
    return captured


@pytest.mark.parametrize(
    'role,manage,can_import,status',
    [
        ('user', False, True, 401),
        ('user', False, False, 401),
        ('user', True, False, 200),
        ('admin', False, False, 200),
        ('pending', True, True, 401),
        (None, True, True, 401),
    ],
)
def test_create_requires_management_even_for_imports(made, denied, published, role, manage, can_import, status):
    denied['workspace', 'skills'] = manage
    denied['workspace', 'skills_import'] = can_import
    caller = _user(made, role) if role else None
    key = _unique('native')
    made['skills'].append(key)
    result = _send(caller, f'{BASE}/create', {'id': key, 'name': key, 'content': 'new'})
    assert result.status_code == status
    stored = _stored(key)
    if status == 200:
        assert (stored.user_id, stored.content) == (caller.id, 'new')
        assert published == [('skill.created', key, key)]
    else:
        assert stored is None and not _grants(SKILL, key)
        assert not published


def _subject(made, relationship):
    from open_webui.models.groups import GroupForm, Groups

    owner = _user(made)
    role = relationship if relationship in ('admin', 'pending') else 'user'
    caller = owner if relationship in ('owner', 'anonymous') else _user(made, role)
    grants = []
    if relationship == 'group':
        group = asyncio.run(Groups.insert_new_group(owner.id, GroupForm(name=_unique('writers'), description='')))
        made['groups'].append(group.id)
        assert asyncio.run(Groups.add_users_to_group(group.id, [caller.id]))
        grants.append({'principal_type': 'group', 'principal_id': group.id, 'permission': 'write'})
    if relationship in ('reader', 'writer', 'pending'):
        grants.append(_read(caller.id))
        if relationship != 'reader':
            grants.append({**_read(caller.id), 'permission': 'write'})
    skill = asyncio.run(_insert_skill(made, owner, 'skill', grants=grants, active=False))
    return None if relationship == 'anonymous' else caller, skill.id


def _write(caller, key, action, owner_id):
    url = f'{BASE}/id/{key}/{action}'
    if action == 'delete':
        return get_client().delete(url, headers=_session_headers(caller.id) if caller else {})
    payload = {
        'update': {'id': key, 'name': key, 'content': 'edited', 'is_active': False},
        'access/update': {'access_grants': [_read(owner_id)]},
        'toggle': None,
    }
    return _send(caller, url, payload[action])


@WRITES
@pytest.mark.parametrize(
    'relationship,manage,status',
    [
        ('owner', True, 200),
        ('writer', True, 200),
        ('group', True, 200),
        ('admin', False, 200),
        ('owner', False, 401),
        ('writer', False, 401),
        ('group', False, 401),
        ('reader', True, 401),
        ('stranger', True, 401),
        ('pending', True, 401),
        ('anonymous', True, 401),
    ],
)
def test_native_writes_check_both_permissions(
    made, denied, published, monkeypatch, relationship, manage, status, action
):
    from open_webui.routers import skills

    monkeypatch.setattr(skills, 'BYPASS_ADMIN_ACCESS_CONTROL', False)
    caller, key = _subject(made, relationship)
    before = _stored(key)
    denied['workspace', 'skills'] = manage
    denied['workspace', 'skills_import'] = True
    denied['access_grants', 'allow_users'] = True
    result = _write(caller, key, action, before.user_id)
    assert result.status_code == status
    after = _stored(key)
    if status == 401:
        assert after == before
        assert not published
    elif action == 'delete':
        assert after is None and not _grants(SKILL, key)
        assert published == [('skill.deleted', key, before.name)]
    else:
        assert after.user_id == before.user_id
        assert after.is_active == (action == 'toggle')
        assert after.content == ('edited' if action == 'update' else before.content)
        if action == 'access/update':
            assert _grants(SKILL, key) == [(before.user_id, 'read')]
        else:
            assert after.access_grants == before.access_grants
        if action == 'toggle':
            assert _write(caller, key, action, before.user_id).status_code == 200
            assert _stored(key).is_active is False
            assert published == [('skill.enabled', key, before.name), ('skill.disabled', key, before.name)]
        else:
            assert published == [('skill.updated', key, after.name)]


@WRITES
def test_missing_skill_still_returns_not_found(made, denied, action):
    denied['workspace', 'skills'] = False
    caller = _user(made)
    assert _write(caller, _unique('missing'), action, caller.id).status_code == 404


@pytest.mark.parametrize('relationship,status', [('owner', 200), ('reader', 200), ('admin', 200), ('stranger', 401)])
def test_detail_read_does_not_require_management(made, denied, relationship, status):
    denied['workspace', 'skills'] = False
    caller, key = _subject(made, relationship)
    result = get_client().get(f'{BASE}/id/{key}', headers=_session_headers(caller.id))
    assert result.status_code == status
    if status == 200:
        assert result.json()['id'] == key
