"""The agent publish rules of utils/agent_publish.py, against rows in the harness database (#1065).

Every case goes through the one function the models router calls, so the grant filter runs
first as it does on the route. The harness database is shared with the development server:
the fixture deletes every user, group, model row and grant it wrote. A case that must not be
checked stands on a private or absent LLM or lists an unpublished member, so a check that ran
would refuse it.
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

    async def model(owner, *, base=None, grants=None, row_id=None, meta=None):
        row_id = row_id or _unique('publish-model')
        made['models'].append(row_id)
        form = ModelForm(
            id=row_id, base_model_id=base, name=f'{row_id} name', meta=meta or {}, params={}, access_grants=grants
        )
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


def _entry(agent, dependency_id, reason, kind='llm', **owned):
    return {'agent_id': agent.id, 'kind': kind, 'id': dependency_id, 'reason': reason, 'owned': False, **owned}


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


def _team(*members):
    return {'team': {'members': list(members)}}


async def _member(rows, owner, *, published=False):
    """An agent of ``owner`` on a public LLM: published or not."""
    llm = await rows.model(owner, grants=PUBLIC)
    return await rows.model(owner, base=llm.id, grants=PUBLIC if published else None)


async def _team_agent(rows, caller, meta, *, base=None, row_id=None):
    base = base or (await rows.model(await rows.user(), grants=PUBLIC)).id
    return await rows.model(caller, base=base, meta=meta, row_id=row_id)


async def test_published_member_passes(rows, caller):
    member = await _member(rows, await rows.user(), published=True)
    agent = await _team_agent(rows, caller, _team(member.id))

    assert await _publish(caller, agent) == PUBLIC


@pytest.mark.parametrize('owner', ['caller', 'other'])
async def test_unpublished_member_is_named_only_when_the_caller_owns_it(rows, caller, owner):
    member = await _member(rows, caller if owner == 'caller' else await rows.user())
    agent = await _team_agent(rows, caller, _team(member.id))

    owned = {'owned': True, 'name': member.name} if owner == 'caller' else {}
    assert await _refused(caller, agent) == [_entry(agent, member.id, 'unpublished', 'agent', **owned)]


@pytest.mark.parametrize('target', ['absent', 'own-llm', 'other-llm'])
async def test_member_without_an_agent_row_is_not_found(rows, caller, target):
    if target == 'absent':
        member_id = _unique('absent-agent')
    else:
        member_id = (await rows.model(caller if target == 'own-llm' else await rows.user(), grants=PUBLIC)).id
    agent = await _team_agent(rows, caller, _team(member_id))

    assert await _refused(caller, agent) == [_entry(agent, member_id, 'not_found', 'agent')]


async def test_agent_listing_itself_is_self(rows, caller):
    agent_id = _unique('publish-team')
    agent = await _team_agent(rows, caller, _team(agent_id), row_id=agent_id)

    assert await _refused(caller, agent) == [_entry(agent, agent_id, 'self', 'agent')]


@pytest.mark.parametrize(
    'shape',
    [
        lambda m: _team(),
        lambda m: {'team': m},
        lambda m: {'team': [m]},
        lambda m: {'team': {'members': m}},
        lambda m: _team('', None, 3, {'id': m}, [m]),
    ],
    ids=['empty-list', 'team-string', 'team-list', 'members-string', 'entries-not-strings'],
)
async def test_malformed_member_lists_name_nothing(rows, caller, shape):
    member = await _member(rows, await rows.user())
    agent = await _team_agent(rows, caller, shape(member.id))

    assert await _publish(caller, agent) == PUBLIC


async def test_each_member_is_named_once_in_order_after_the_llm(rows, caller):
    other = await rows.user()
    llm = await rows.model(other)
    first, second = await _member(rows, other), _unique('absent-agent')
    agent = await _team_agent(rows, caller, _team(first.id, second, first.id), base=llm.id)

    assert await _refused(caller, agent) == [
        _entry(agent, llm.id, 'unpublished'),
        _entry(agent, first.id, 'unpublished', 'agent'),
        _entry(agent, second, 'not_found', 'agent'),
    ]


async def test_members_are_read_from_a_model_form(rows, caller):
    from open_webui.models.models import ModelForm

    member = await _member(rows, await rows.user())
    llm = await rows.model(await rows.user(), grants=PUBLIC)
    form = ModelForm(id=_unique('publish-form'), base_model_id=llm.id, name='form', meta=_team(member.id), params={})

    assert await _refused(caller, form) == [_entry(form, member.id, 'unpublished', 'agent')]


async def test_unpublished_team_is_not_checked(rows, caller):
    agent = await _team_agent(rows, caller, _team((await _member(rows, await rows.user())).id))

    assert await _publish(caller, agent, []) == []


async def test_members_are_read_in_one_query(rows, caller, monkeypatch):
    from open_webui.models.models import Models

    other = await rows.user()
    members = [(await _member(rows, other, published=True)).id for _ in range(3)]
    agent_id = _unique('publish-team')
    agent = await _team_agent(rows, caller, _team(*members, agent_id), row_id=agent_id)
    calls = []
    for method in ('get_model_by_id', 'get_models_by_ids'):

        async def record(ids, *args, _real=getattr(Models, method), _method=method, **kwargs):
            calls.append((_method, ids))
            return await _real(ids, *args, **kwargs)

        monkeypatch.setattr(Models, method, record)

    assert await _refused(caller, agent) == [_entry(agent, agent_id, 'self', 'agent')]
    assert [call for call in calls if call[0] == 'get_models_by_ids'] == [('get_models_by_ids', members)]
    assert not [call for call in calls if call[0] == 'get_model_by_id' and call[1] in [*members, agent_id]]
