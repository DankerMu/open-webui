"""The models router applies the agent publish rules on access update (#1065), create and update (#1066).

Rows live in the harness database shared with the development server; the fixture deletes
every user, group, model row and grant a case wrote, the row the administrator insert creates
included. The unchanged answers stand on a published agent over a private LLM, and the employee
holds sharing.public_models through its own group whatever the stored defaults say, so a check
that ran before the write-permission check would answer with the publish refusal instead.
"""

from __future__ import annotations

import asyncio

import pytest
from open_webui.constants import ERROR_MESSAGES
from open_webui.test.ocu_harness import _delete_user, _insert_user, _session_headers, _unique, get_client

URL = '/api/v1/models/model/access/update'
CREATE, UPDATE, TOGGLE = '/api/v1/models/create', '/api/v1/models/model/update', '/api/v1/models/model/toggle'


def _read(principal_id):
    return {'principal_type': 'user', 'principal_id': principal_id, 'permission': 'read'}


PUBLIC = [_read('*')]


@pytest.fixture
def made():
    from open_webui.models.groups import Groups
    from open_webui.models.knowledge import Knowledges
    from open_webui.models.models import Models
    from open_webui.models.skills import Skills

    made = {'users': [], 'groups': [], 'models': [], 'skills': [], 'knowledge': []}
    yield made

    async def cleanup():
        for knowledge_id in made['knowledge']:
            assert await Knowledges.delete_knowledge_by_id(knowledge_id)
        for skill_id in made['skills']:
            await Skills.delete_skill_by_id(skill_id)
        for model_id in made['models']:
            await Models.delete_model_by_id(model_id)
        for user_id in made['users']:
            await _delete_user(user_id)
        for group_id in made['groups']:
            await Groups.delete_group_by_id(group_id)

    asyncio.run(cleanup())


def _user(made, role='user', *, publisher=False):
    from open_webui.models.groups import GroupForm, Groups

    person = asyncio.run(_insert_user(role=role, prefix='access-update'))
    made['users'].append(person.id)
    if publisher:
        form = GroupForm(name=person.id, description='', permissions={'sharing': {'public_models': True}})
        group = asyncio.run(Groups.insert_new_group(person.id, form))
        made['groups'].append(group.id)
        asyncio.run(Groups.add_users_to_group(group.id, [person.id]))
    return person


def _row(made, owner, *, base=None, grants=(), meta=None):
    from open_webui.models.models import ModelForm, Models

    model_id = _unique('access-update')
    made['models'].append(model_id)
    form = ModelForm(
        id=model_id, base_model_id=base, name=model_id, meta=meta or {}, params={}, access_grants=list(grants)
    )
    return asyncio.run(Models.insert_new_model(form, owner.id))


def _stored(model_id):
    from open_webui.models.models import Models

    row = asyncio.run(Models.get_model_by_id(model_id))
    grants = row and sorted((g.principal_type, g.principal_id, g.permission) for g in row.access_grants)
    return row and (row.base_model_id, grants)


def _send(caller, url, body=None, **params):
    headers = _session_headers(caller.id) if caller else {}
    return get_client().post(url, json=body, params=params, headers=headers)


def _post(caller, model_id, grants, **extra):
    return _send(caller, URL, {'id': model_id, 'access_grants': grants, **extra})


def _form(model_id, base, **grants):
    return {'id': model_id, 'base_model_id': base, 'name': model_id, 'meta': {}, 'params': {}, **grants}


def _blocked(response, agent_id, dependency_id, kind='llm'):
    assert response.status_code == 400
    detail = response.json()['detail']
    assert detail['code'] == 'agent_publish_blocked' and detail['message']
    assert set(response.json()) == {'detail'} and set(detail) == {'code', 'message', 'missing'}
    entry = {'agent_id': agent_id, 'kind': kind, 'id': dependency_id, 'reason': 'unpublished', 'owned': False}
    assert detail['missing'] == [entry]


@pytest.fixture
def denied(monkeypatch):
    """Turn default permissions off in this process; the harness row turns them on and smoke relies on it."""
    from open_webui.models.config import Config

    stored_get, off = Config.get, []

    async def get(key, default=None):
        value = await stored_get(key, default)
        if key == 'user.permissions':
            value = dict(value)
            for section, name in off:
                value[section] = {**value[section], name: False}
        return value

    monkeypatch.setattr(Config, 'get', staticmethod(get))
    return off


def test_refused_publish_answers_400_and_keeps_the_stored_grants(made):
    admin, other = _user(made, 'admin'), _user(made)
    llm = _row(made, other)
    agent = _row(made, admin, base=llm.id, grants=[_read(other.id)])
    before = _stored(agent.id)

    _blocked(_post(admin, agent.id, PUBLIC), agent.id, llm.id)
    assert _stored(agent.id) == before


def test_refused_publish_names_an_unpublished_member_of_another_user(made):
    admin, other = _user(made, 'admin'), _user(made)
    member = _row(made, other, base=_row(made, other, grants=PUBLIC).id)
    team = {'team': {'members': [member.id]}}
    agent = _row(made, admin, base=_row(made, admin, grants=PUBLIC).id, grants=[_read(other.id)], meta=team)
    before = _stored(agent.id)

    _blocked(_post(admin, agent.id, PUBLIC), agent.id, member.id, 'agent')
    assert _stored(agent.id) == before


def test_refused_publish_names_a_private_native_skill_of_another_user(made):
    from open_webui.models.skills import SkillForm, Skills

    admin, other = _user(made, 'admin'), _user(made)
    skill_id = _unique('access-update-skill')
    made['skills'].append(skill_id)
    assert asyncio.run(Skills.insert_new_skill(other.id, SkillForm(id=skill_id, name=skill_id, content='')))
    meta = {'skillIds': [skill_id]}
    agent = _row(made, admin, base=_row(made, admin, grants=PUBLIC).id, grants=[_read(other.id)], meta=meta)
    before = _stored(agent.id)

    _blocked(_post(admin, agent.id, PUBLIC), agent.id, skill_id, 'skill')
    assert _stored(agent.id) == before


def test_refused_publish_names_a_private_knowledge_base_of_another_user(made):
    from open_webui.models.knowledge import KnowledgeForm, Knowledges

    admin, other = _user(made, 'admin'), _user(made)
    form = KnowledgeForm(name=_unique('access-update-knowledge'), description='', access_grants=[])
    knowledge = asyncio.run(Knowledges.insert_new_knowledge(other.id, form))
    made['knowledge'].append(knowledge.id)
    meta = {'knowledge': [{'type': 'collection', 'id': knowledge.id}]}
    agent = _row(made, admin, base=_row(made, admin, grants=PUBLIC).id, grants=[_read(other.id)], meta=meta)
    before = _stored(agent.id)

    _blocked(_post(admin, agent.id, PUBLIC), agent.id, knowledge.id, 'knowledge')
    assert _stored(agent.id) == before


def test_publish_on_a_public_llm_and_an_unpublish_succeed(made):
    admin = _user(made, 'admin')
    public_agent = _row(made, admin, base=_row(made, admin, grants=PUBLIC).id)
    private_agent = _row(made, admin, base=_row(made, admin).id, grants=PUBLIC)

    assert _post(admin, public_agent.id, PUBLIC).status_code == 200
    assert _stored(public_agent.id)[1] == [('user', '*', 'read')]
    assert _post(admin, private_agent.id, []).status_code == 200
    assert _stored(private_agent.id)[1] == []


def test_llm_rows_are_made_public_without_a_check(made):
    admin = _user(made, 'admin')
    llm = _row(made, admin)
    absent = _unique('access-update-provider')
    made['models'].append(absent)

    assert _post(admin, llm.id, PUBLIC).status_code == 200
    assert _post(admin, absent, PUBLIC, name='Provider LLM').status_code == 200
    assert _stored(llm.id) == _stored(absent) == (None, [('user', '*', 'read')])


def test_unchanged_refusals_reveal_no_dependency(made):
    admin, employee = _user(made, 'admin'), _user(made, publisher=True)
    agent = _row(made, admin, base=_row(made, admin).id)
    absent = _unique('access-update-absent')

    for caller, model_id, status, detail in (
        (None, agent.id, 401, 'Not authenticated'),
        (employee, agent.id, 400, ERROR_MESSAGES.ACCESS_PROHIBITED),
        (employee, absent, 403, ERROR_MESSAGES.ACCESS_PROHIBITED),
    ):
        response = _post(caller, model_id, PUBLIC)
        assert (response.status_code, response.json()) == (status, {'detail': detail})
    assert _stored(agent.id)[1] == []
    assert _stored(absent) is None


def test_refused_create_answers_400_and_leaves_no_row(made):
    admin, other = _user(made, 'admin'), _user(made)
    llm = _row(made, other)
    agent_id = _unique('access-update-create')
    made['models'].append(agent_id)

    _blocked(_send(admin, CREATE, _form(agent_id, llm.id, access_grants=PUBLIC)), agent_id, llm.id)
    assert _stored(agent_id) is None


@pytest.mark.parametrize('grants', [{'access_grants': PUBLIC}, {}], ids=['same-grants', 'no-grants'])
def test_update_of_a_published_agent_onto_a_private_llm_is_refused(made, grants):
    admin, other = _user(made, 'admin'), _user(made)
    llm = _row(made, other)
    agent = _row(made, admin, base=_row(made, admin, grants=PUBLIC).id, grants=PUBLIC)
    before = _stored(agent.id)

    _blocked(_send(admin, UPDATE, _form(agent.id, llm.id, **grants)), agent.id, llm.id)
    assert _stored(agent.id) == before


def test_refused_publish_by_update_keeps_the_row_and_its_grants(made):
    admin, other = _user(made, 'admin'), _user(made)
    llm = _row(made, other)
    agent = _row(made, admin, base=_row(made, admin, grants=PUBLIC).id, grants=[_read(other.id)])
    before = _stored(agent.id)

    _blocked(_send(admin, UPDATE, _form(agent.id, llm.id, access_grants=PUBLIC)), agent.id, llm.id)
    assert _stored(agent.id) == before


@pytest.mark.parametrize('dropped', [('base_model_id', 'access_grants'), ()], ids=['bare-edit', 'same-fields'])
def test_edit_of_an_existing_violator_is_refused(made, dropped):
    admin, other = _user(made, 'admin'), _user(made)
    llm = _row(made, other)
    agent = _row(made, admin, base=llm.id, grants=PUBLIC)
    before = _stored(agent.id)
    body = {**_form(agent.id, llm.id, access_grants=PUBLIC), 'meta': {'description': 'edited'}}

    _blocked(_send(admin, UPDATE, {k: v for k, v in body.items() if k not in dropped}), agent.id, llm.id)
    assert _stored(agent.id) == before


def test_edit_of_an_unpublished_agent_on_a_private_llm_is_not_checked(made):
    admin = _user(made, 'admin')
    llm = _row(made, _user(made))
    agent = _row(made, admin, base=llm.id)

    assert _send(admin, UPDATE, {**_form(agent.id, llm.id), 'meta': {'description': 'edited'}}).status_code == 200
    assert _stored(agent.id) == (llm.id, [])


def test_stored_grants_are_checked_unfiltered_for_a_writer_who_may_not_publish(made, denied):
    denied.append(('sharing', 'public_models'))
    employee = _user(made)
    llm = _row(made, _user(made))
    public_llm = _row(made, employee, grants=PUBLIC)
    agent = _row(made, employee, base=public_llm.id, grants=PUBLIC)

    assert _send(employee, UPDATE, _form(agent.id, public_llm.id)).status_code == 200
    assert _stored(agent.id) == (public_llm.id, [('user', '*', 'read')])
    _blocked(_send(employee, UPDATE, _form(agent.id, llm.id)), agent.id, llm.id)
    assert _stored(agent.id) == (public_llm.id, [('user', '*', 'read')])


def test_valid_create_and_update_succeed_and_empty_grants_unpublish(made):
    admin = _user(made, 'admin')
    public_llm, private_llm = _row(made, admin, grants=PUBLIC), _row(made, admin)
    agent_id = _unique('access-update-create')
    made['models'].append(agent_id)
    violator = _row(made, admin, base=private_llm.id, grants=PUBLIC)

    assert _send(admin, CREATE, _form(agent_id, public_llm.id, access_grants=PUBLIC)).status_code == 200
    assert _send(admin, UPDATE, _form(agent_id, public_llm.id, access_grants=PUBLIC)).status_code == 200
    assert _stored(agent_id) == (public_llm.id, [('user', '*', 'read')])
    assert _send(admin, UPDATE, _form(violator.id, private_llm.id, access_grants=[])).status_code == 200
    assert _stored(violator.id) == (private_llm.id, [])


def test_toggle_of_a_published_agent_on_a_private_llm_is_not_checked(made):
    employee = _user(made)
    agent = _row(made, employee, base=_row(made, _user(made)).id, grants=PUBLIC)

    for active in (False, True):
        response = _send(employee, TOGGLE, id=agent.id)
        assert (response.status_code, response.json()['is_active']) == (200, active)
    assert _stored(agent.id)[1] == [('user', '*', 'read')]


def test_create_and_update_keep_their_unchanged_answers(made, denied):
    denied.append(('workspace', 'models'))
    admin, employee = _user(made, 'admin'), _user(made, publisher=True)
    llm = _row(made, admin)
    agent = _row(made, admin, base=llm.id)
    new_id = _unique('access-update-create')
    made['models'].append(new_id)

    for caller, url, model_id, status, detail in (
        (None, CREATE, new_id, 401, 'Not authenticated'),
        (employee, CREATE, new_id, 401, ERROR_MESSAGES.UNAUTHORIZED),
        (None, UPDATE, agent.id, 401, 'Not authenticated'),
        (employee, UPDATE, agent.id, 400, ERROR_MESSAGES.ACCESS_PROHIBITED),
    ):
        response = _send(caller, url, _form(model_id, llm.id, access_grants=PUBLIC))
        assert (response.status_code, response.json()) == (status, {'detail': detail})
    assert _stored(new_id) is None
    assert _stored(agent.id) == (llm.id, [])
