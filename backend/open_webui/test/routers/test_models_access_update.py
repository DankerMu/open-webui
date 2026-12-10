"""POST /api/v1/models/model/access/update applies the agent publish rules (#1065).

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


def _read(principal_id):
    return {'principal_type': 'user', 'principal_id': principal_id, 'permission': 'read'}


PUBLIC = [_read('*')]


@pytest.fixture
def made():
    from open_webui.models.groups import Groups
    from open_webui.models.models import Models

    made = {'users': [], 'groups': [], 'models': []}
    yield made

    async def cleanup():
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


def _row(made, owner, *, base=None, grants=()):
    from open_webui.models.models import ModelForm, Models

    model_id = _unique('access-update')
    made['models'].append(model_id)
    form = ModelForm(id=model_id, base_model_id=base, name=model_id, meta={}, params={}, access_grants=list(grants))
    return asyncio.run(Models.insert_new_model(form, owner.id))


def _stored(model_id):
    from open_webui.models.models import Models

    row = asyncio.run(Models.get_model_by_id(model_id))
    grants = row and sorted((g.principal_type, g.principal_id, g.permission) for g in row.access_grants)
    return row and (row.base_model_id, grants)


def _post(caller, model_id, grants, **extra):
    headers = _session_headers(caller.id) if caller else {}
    return get_client().post(URL, json={'id': model_id, 'access_grants': grants, **extra}, headers=headers)


def test_refused_publish_answers_400_and_keeps_the_stored_grants(made):
    admin, other = _user(made, 'admin'), _user(made)
    llm = _row(made, other)
    agent = _row(made, admin, base=llm.id, grants=[_read(other.id)])
    before = _stored(agent.id)

    response = _post(admin, agent.id, PUBLIC)

    assert response.status_code == 400
    detail = response.json()['detail']
    assert detail['code'] == 'agent_publish_blocked' and detail['message']
    entry = {'agent_id': agent.id, 'kind': 'llm', 'id': llm.id, 'reason': 'unpublished', 'owned': False}
    assert detail['missing'] == [entry]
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
