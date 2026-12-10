"""The agent publish rules of utils/agent_publish.py, against rows in the harness database (#1065).

Every case goes through the one function the models router calls, so the grant filter runs
first as it does on the route. The harness database is shared with the development server:
the fixture deletes every user, group, model row and grant it wrote. A case that must not be
checked stands on a private or absent LLM, so a check that ran would refuse it.
"""

from __future__ import annotations

from types import SimpleNamespace

import pytest
from fastapi import HTTPException
from open_webui.test.ocu_harness import _delete_user, _insert_user, _unique

PUBLIC = [{'principal_type': 'user', 'principal_id': '*', 'permission': 'read'}]


@pytest.fixture(scope='module', autouse=True)
def _config():
    # open_webui.config runs the migrations and sets the Config defaults the grant filter reads.
    import open_webui.config  # noqa: F401


@pytest.fixture
async def rows():
    from open_webui.models.groups import GroupForm, Groups
    from open_webui.models.models import ModelForm, Models

    made = {'users': [], 'groups': [], 'models': []}

    async def user(role='user', *, publisher=False):
        person = await _insert_user(role=role, prefix='publish')
        made['users'].append(person.id)
        if publisher:
            form = GroupForm(name=person.id, description='', permissions={'sharing': {'public_models': True}})
            group = await Groups.insert_new_group(person.id, form)
            made['groups'].append(group.id)
            await Groups.add_users_to_group(group.id, [person.id])
        return person

    async def model(owner, *, base=None, grants=None, row_id=None):
        row_id = row_id or _unique('publish-model')
        made['models'].append(row_id)
        form = ModelForm(id=row_id, base_model_id=base, name=f'{row_id} name', meta={}, params={}, access_grants=grants)
        return await Models.insert_new_model(form, owner.id)

    yield SimpleNamespace(user=user, model=model)
    for model_id in made['models']:
        await Models.delete_model_by_id(model_id)
    for user_id in made['users']:
        await _delete_user(user_id)
    for group_id in made['groups']:
        await Groups.delete_group_by_id(group_id)


@pytest.fixture(params=['admin', 'publisher'])
async def caller(request, rows):
    publisher = request.param == 'publisher'
    return await rows.user('user' if publisher else 'admin', publisher=publisher)


async def _publish(caller, agent, grants=PUBLIC):
    from open_webui.utils.agent_publish import filter_publish_grants

    return await filter_publish_grants(caller, agent, grants)


async def _refused(caller, agent):
    with pytest.raises(HTTPException) as refusal:
        await _publish(caller, agent)
    assert refusal.value.status_code == 400
    detail = refusal.value.detail
    assert detail['code'] == 'agent_publish_blocked'
    assert isinstance(detail['message'], str) and detail['message']
    return detail['missing']


def _entry(agent, dependency_id, reason, **owned):
    return {'agent_id': agent.id, 'kind': 'llm', 'id': dependency_id, 'reason': reason, 'owned': False, **owned}


async def test_published_agent_on_public_llm_passes(rows, caller):
    llm = await rows.model(await rows.user(), grants=PUBLIC)
    agent = await rows.model(caller, base=llm.id)

    assert await _publish(caller, agent) == PUBLIC


async def test_private_llm_is_unpublished(rows, caller):
    llm = await rows.model(await rows.user())
    agent = await rows.model(caller, base=llm.id)

    assert await _refused(caller, agent) == [_entry(agent, llm.id, 'unpublished')]


async def test_llm_without_row_is_not_found(rows, caller):
    absent = _unique('absent-llm')
    agent = await rows.model(caller, base=absent)

    assert await _refused(caller, agent) == [_entry(agent, absent, 'not_found')]


async def test_two_hop_chain_names_the_private_second_hop(rows, caller):
    other = await rows.user()
    second = await rows.model(other)
    first = await rows.model(other, base=second.id, grants=PUBLIC)
    agent = await rows.model(caller, base=first.id)

    assert await _refused(caller, agent) == [_entry(agent, second.id, 'unpublished')]


async def test_every_private_hop_is_an_entry(rows, caller):
    other = await rows.user()
    second = await rows.model(other)
    first = await rows.model(other, base=second.id)
    agent = await rows.model(caller, base=first.id)

    expected = [_entry(agent, first.id, 'unpublished'), _entry(agent, second.id, 'unpublished')]
    assert await _refused(caller, agent) == expected


async def test_rows_naming_each_other_end_the_walk(rows, caller):
    other = await rows.user()
    first_id, second_id = _unique('loop'), _unique('loop')
    await rows.model(other, row_id=first_id, base=second_id, grants=PUBLIC)
    await rows.model(other, row_id=second_id, base=first_id, grants=PUBLIC)
    agent = await rows.model(caller, base=first_id)

    assert await _publish(caller, agent) == PUBLIC


async def test_administrator_is_refused_on_own_private_llm_with_its_name(rows):
    admin = await rows.user('admin')
    llm = await rows.model(admin)
    agent = await rows.model(admin, base=llm.id)

    assert await _refused(admin, agent) == [_entry(agent, llm.id, 'unpublished', owned=True, name=llm.name)]


@pytest.mark.parametrize(
    'grants',
    [
        [{'principal_type': 'user', 'principal_id': 'someone', 'permission': 'read'}],
        [{'principal_type': 'group', 'principal_id': 'some-group', 'permission': 'read'}],
        [],
    ],
    ids=['named-user', 'group-only', 'none'],
)
async def test_agent_without_wildcard_grant_is_not_checked(rows, grants):
    admin = await rows.user('admin')
    agent = await rows.model(admin, base=(await rows.model(admin)).id)

    assert await _publish(admin, agent, grants) == grants


async def test_row_without_base_model_is_not_checked(rows, caller):
    llm = await rows.model(caller)

    assert await _publish(caller, llm) == PUBLIC


async def test_caller_without_public_sharing_loses_the_wildcard_unchecked(rows, monkeypatch):
    from open_webui.models.config import Config

    # The harness row grants sharing.public_models (smoke relies on it); only this process sees the change.
    stored_get = Config.get

    async def get(key, default=None):
        value = await stored_get(key, default)
        if key == 'user.permissions':
            value = {**value, 'sharing': {**value['sharing'], 'public_models': False}}
        return value

    monkeypatch.setattr(Config, 'get', staticmethod(get))
    employee = await rows.user()
    agent = await rows.model(employee, base=_unique('absent-llm'))

    assert await _publish(employee, agent) == []
