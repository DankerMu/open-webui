"""Check the native skill payload sent to the provider by real chat requests (#1298)."""

import asyncio
import json

import pytest
from open_webui.test.ocu_harness import _SelectRecorder, _session_headers, _unique, get_client
from open_webui.test.routers import test_messages_model_access, test_models_access_update
from open_webui.test.routers.test_models_access_update import _read, _row, _send, _user
from open_webui.test.routers.test_ocu_skill_user_routes import _set_bypass
from open_webui.test.routers.test_resource_write_transaction import SKILL, _all, _grants
from open_webui.test.routers.test_skill_center import _native
from open_webui.test.routers.test_skill_center_install import _put
from open_webui.test.routers.test_skill_management import BASE
from sqlalchemy import select

world = test_messages_model_access.world
made = test_models_access_update.made
SOURCES = pytest.mark.parametrize('source', ['selection', 'mention', 'agent'])


@pytest.fixture
def chat(world, made):
    from open_webui.models.access_grants import AccessGrants

    admin, employee = _user(made, 'admin'), world['caller']
    base = world['ids']['convert_allowed']
    asyncio.run(AccessGrants.set_access_grants('model', base, [_read(admin.id)]))
    key = _unique('private')
    agent = _row(made, admin, base=base, grants=[_read(employee.id)], meta={'skillIds': [key]})
    return admin, employee, key, agent.id


def _complete(world, caller, model, prompt, ids, tools):
    payload = {'model': model, 'messages': [{'role': 'user', 'content': prompt}], 'skill_ids': ids}
    if tools:
        payload['session_id'] = _unique('session')
    calls = world['upstream'].completions
    before = len(calls)
    response = _send(caller, '/api/chat/completions', payload)
    assert response.status_code == 200, response.text
    assert len(calls) == before + 1
    request = calls[-1]
    assert 'skill_ids' not in request
    messages = request['messages']
    system = '\n'.join(message['content'] for message in messages if message['role'] == 'system')
    names = {tool['function']['name'] for tool in request.get('tools', [])}
    return system, messages[-1]['content'], names


def _assert_injection(world, chat, caller, source, tools, expected):
    _, _, key, agent = chat
    model = agent if source == 'agent' else world['ids']['convert_allowed']
    prompt = f'hello <${key}|label>' if source == 'mention' else 'hello'
    ids = [key] if source == 'selection' else []
    system, user, names = _complete(world, caller, model, prompt, ids, tools)
    assert user == ('hello label' if source == 'mention' else 'hello')
    body = f'<skill name="原生 {key}">\nprivate body\n</skill>'
    entry = f'<skill>\n<id>{key}</id>\n<name>原生 {key}</name>\n<description></description>\n</skill>'
    assert system.count(body) == int(expected == 'body')
    assert system.count(f'<available_skills>\n{entry}\n</available_skills>') == int(expected == 'manifest')
    assert ('view_skill' in names) == (expected == 'manifest')
    assert system.count('private body') == int(expected == 'body')
    if expected is None:
        assert key not in system


def _assert_state(key, added=()):
    from open_webui.models.skill_installs import SkillUserInstall

    users = select(SkillUserInstall.user_id).where(SkillUserInstall.for_skill('native', key))
    assert _all(users) == [(user.id,) for user in added]
    assert _grants(SKILL, key) == []


@SOURCES
@pytest.mark.parametrize('tools', [True, False])
def test_only_invoking_admin_can_bypass(world, made, chat, source, tools, monkeypatch):
    admin, employee, key, _ = chat
    _native(made, _user(made), key)
    _set_bypass(monkeypatch, True)
    assert _put(admin, 'native', {'added': True}, key).status_code == 200
    expected = 'manifest' if tools and source != 'mention' else 'body'
    _assert_injection(world, chat, admin, source, tools, expected)
    _assert_injection(world, chat, employee, source, tools, None)
    _set_bypass(monkeypatch, False)
    _assert_injection(world, chat, admin, source, tools, None)
    _assert_state(key, [admin])


@SOURCES
def test_unknown_or_inactive_skill_is_never_injected(world, made, chat, source, monkeypatch):
    admin, employee, key, _ = chat
    _set_bypass(monkeypatch, True)
    _assert_injection(world, chat, admin, source, True, None)
    _native(made, employee, key, active=False)
    for caller in [admin, employee]:
        for tools in [True, False]:
            _assert_injection(world, chat, caller, source, tools, None)
    _assert_state(key)


@pytest.mark.parametrize('tools', [True, False])
def test_agent_uses_current_grant_without_adding_skill(world, made, chat, monkeypatch, tools):
    from open_webui.models.access_grants import AccessGrants

    admin, employee, key, _ = chat
    _set_bypass(monkeypatch, False)
    _native(made, _user(made), key, [_read(employee.id), _read(admin.id)])
    for caller in [employee, admin]:
        _assert_injection(world, chat, caller, 'agent', tools, 'manifest' if tools else 'body')
    asyncio.run(AccessGrants.set_access_grants('skill', key, []))
    for caller in [employee, admin]:
        _assert_injection(world, chat, caller, 'agent', tools, None)
    _assert_state(key)


def test_legacy_admin_reads_do_not_enable_injection(world, made, chat, monkeypatch):
    from open_webui.routers import skills
    from open_webui.tools.builtin import view_skill
    from starlette.requests import Request

    admin, employee, key, _ = chat
    _native(made, employee, key)
    _set_bypass(monkeypatch, False)
    monkeypatch.setattr(skills, 'BYPASS_ADMIN_ACCESS_CONTROL', False)
    detail = get_client().get(f'{BASE}/id/{key}', headers=_session_headers(admin.id))
    assert detail.status_code == 200
    assert detail.json()['content'] == 'private body'
    result = asyncio.run(view_skill(key, Request({'type': 'http'}), admin.model_dump()))
    assert json.loads(result)['content'] == 'private body'
    _assert_injection(world, chat, admin, 'mention', True, None)


def test_mention_wins_once_with_sorted_manifest_and_no_unrequested_skill(world, made, chat, monkeypatch):
    admin, employee, key, agent = chat
    _set_bypass(monkeypatch, True)
    first, last, other = _unique('a'), _unique('z'), _unique('unrequested')
    for skill in [first, last, other, key]:
        _native(made, employee, skill)
    with _SelectRecorder() as recorder:
        system, user, names = _complete(world, admin, agent, f'</{key}|label>', [last, key, first, last], True)
    assert len([s for s in recorder.statements if 'skill.content' in s]) == 1
    assert user == 'label'
    assert system.count(f'<skill name="原生 {key}">\nprivate body\n</skill>') == 1
    assert system.count('<id>') == 2
    assert system.index(f'<id>{first}</id>') < system.index(f'<id>{last}</id>')
    assert other not in system
    assert 'view_skill' in names
    system, user, _ = _complete(world, employee, agent, f'<${key}>', [], False)
    assert user == f'原生 {key}'
    assert system.count('private body') == 1
