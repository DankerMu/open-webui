"""The agent publish rules of utils/agent_publish.py, against rows in the harness database (#1065).

Every case goes through the one function the models router calls, so the grant filter runs
first as it does on the route. The harness database is shared with the development server:
the fixture deletes every user, group, model row and grant it wrote. A case that must not be
checked stands on a private or absent LLM or lists an unpublished member, so a check that ran
would refuse it.
"""

from __future__ import annotations

import re
from functools import partial
from types import SimpleNamespace

import pytest
from fastapi import HTTPException
from open_webui.test.ocu_harness import _delete_user, _insert_user, _SelectRecorder, _unique

PUBLIC = [{'principal_type': 'user', 'principal_id': '*', 'permission': 'read'}]


@pytest.fixture(scope='module', autouse=True)
def _config():
    # open_webui.config runs the migrations and sets the Config defaults the grant filter reads.
    import open_webui.config  # noqa: F401


async def _insert_skill(made, owner, kind, *, grants=PUBLIC, display=None, active=True):
    """A native Skill (id, name), an uploaded Skill (name, display name or name) or a knowledge base of ``owner``."""
    from open_webui.models.access_grants import AccessGrants
    from open_webui.models.knowledge import KnowledgeForm, Knowledges
    from open_webui.models.ocu_skills import OcuSkills
    from open_webui.models.skills import SkillForm, Skills

    if kind == 'knowledge':
        form = KnowledgeForm(name=_unique('publish-knowledge'), description='', access_grants=grants)
        knowledge = await Knowledges.insert_new_knowledge(owner.id, form)
        made['knowledge'].append(knowledge.id)
        return SimpleNamespace(id=knowledge.id, name=form.name)
    skill_id = _unique('publish-skill')
    if kind == 'skill':
        made['skills'].append(skill_id)
        form = SkillForm(id=skill_id, name=f'{skill_id} name', content='', is_active=active, access_grants=grants)
        assert await Skills.insert_new_skill(owner.id, form) is not None
        return SimpleNamespace(id=skill_id, name=form.name)
    made['uploaded'].append(skill_id)
    await OcuSkills.upsert(name=skill_id, description='', data=b'PK', created_by=owner.id)
    if grants:
        await AccessGrants.set_access_grants('ocu_skill', skill_id, grants)
    if display:
        await OcuSkills.set_display_name(skill_id, display, actor=owner.id, is_admin=True)
    return SimpleNamespace(id=skill_id, name=display or skill_id)


async def _delete_skills(made):
    from open_webui.models.knowledge import Knowledges
    from open_webui.models.ocu_skills import OcuSkills
    from open_webui.models.skills import Skills

    for knowledge_id in made['knowledge']:
        await Knowledges.delete_knowledge_by_id(knowledge_id)
    for skill_id in made['skills']:
        await Skills.delete_skill_by_id(skill_id)
    if made['uploaded']:
        from open_webui.internal.db import get_async_db
        from open_webui.models.ocu_skills import OcuSkillNameOwner
        from sqlalchemy import delete

        for name in made['uploaded']:
            await OcuSkills.delete_with_grants_and_disables(name, actor='cleanup', is_admin=True)
        async with get_async_db() as db:
            await db.execute(delete(OcuSkillNameOwner).where(OcuSkillNameOwner.name.in_(made['uploaded'])))
            await db.commit()


@pytest.fixture
async def rows():
    from open_webui.models.groups import GroupForm, Groups
    from open_webui.models.models import ModelForm, Models

    made = {'users': [], 'groups': [], 'models': [], 'skills': [], 'uploaded': [], 'knowledge': []}

    async def group(member, permissions=None):
        form = GroupForm(name=_unique('publish-group'), description='', permissions=permissions)
        made_group = await Groups.insert_new_group(member.id, form)
        made['groups'].append(made_group.id)
        await Groups.add_users_to_group(made_group.id, [member.id])
        return made_group

    async def user(role='user', *, publisher=False):
        person = await _insert_user(role=role, prefix='publish')
        made['users'].append(person.id)
        if publisher:
            await group(person, {'sharing': {'public_models': True}})
        return person

    async def model(owner, *, base=None, grants=None, row_id=None, meta=None):
        row_id = row_id or _unique('publish-model')
        made['models'].append(row_id)
        form = ModelForm(
            id=row_id, base_model_id=base, name=f'{row_id} name', meta=meta or {}, params={}, access_grants=grants
        )
        return await Models.insert_new_model(form, owner.id)

    yield SimpleNamespace(user=user, model=model, group=group, skill=partial(_insert_skill, made))
    await _delete_skills(made)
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
    """The refusal is its own type, an HTTPException with status 400, so import can re-raise it past its catch-all."""
    from open_webui.utils.agent_publish import AgentPublishBlocked

    with pytest.raises(AgentPublishBlocked) as refusal:
        await _publish(caller, agent)
    assert isinstance(refusal.value, HTTPException) and refusal.value.status_code == 400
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


KINDS = ['skill', 'uploaded_skill']
STORED = [*KINDS, 'knowledge']
BINDING = {'skill': 'skillIds', 'uploaded_skill': 'ocuSkills', 'knowledge': 'knowledge'}
TABLE = {'skill': 'skill', 'uploaded_skill': 'ocu_skill', 'knowledge': 'knowledge'}
CONTENT = {'skill': 'content', 'uploaded_skill': 'data', 'knowledge': 'meta'}


def _binds(kind, value):
    """``value`` as the agent binds it; a knowledge base is a ``collection`` item, whose own name is a decoy."""
    if kind == 'knowledge':
        value = [{'type': 'collection', 'id': knowledge_id, 'name': 'Item name'} for knowledge_id in value]
    return {BINDING[kind]: value}


async def _private_skill(rows, kind, owner=None):
    return await rows.skill(owner or await rows.user(), kind, grants=[])


@pytest.mark.parametrize('kind', STORED)
async def test_public_skills_pass(rows, caller, kind):
    skills = [(await rows.skill(owner, kind)).id for owner in (caller, await rows.user())]
    agent = await _team_agent(rows, caller, _binds(kind, skills))

    assert await _publish(caller, agent) == PUBLIC


@pytest.mark.parametrize('kind', STORED)
@pytest.mark.parametrize('owner', ['caller', 'other'])
async def test_private_skill_is_named_only_when_the_caller_owns_it(rows, caller, kind, owner):
    skill = await _private_skill(rows, kind, caller if owner == 'caller' else None)
    agent = await _team_agent(rows, caller, _binds(kind, [skill.id]))

    owned = {'owned': True, 'name': skill.name} if owner == 'caller' else {}
    assert await _refused(caller, agent) == [_entry(agent, skill.id, 'unpublished', kind, **owned)]


async def test_uploaded_skill_is_named_by_its_display_name(rows, caller):
    skill = await rows.skill(caller, 'uploaded_skill', grants=[], display='Shown name')
    agent = await _team_agent(rows, caller, _binds('uploaded_skill', [skill.id]))

    expected = _entry(agent, skill.id, 'unpublished', 'uploaded_skill', owned=True, name='Shown name')
    assert await _refused(caller, agent) == [expected]


@pytest.mark.parametrize('kind', STORED)
async def test_each_failed_skill_is_named_once_in_order(rows, caller, kind):
    private, public = await _private_skill(rows, kind), await rows.skill(caller, kind)
    unknown, later = _unique('absent'), _unique('absent')
    agent = await _team_agent(rows, caller, _binds(kind, [unknown, private.id, public.id, private.id, unknown, later]))

    assert await _refused(caller, agent) == [
        _entry(agent, unknown, 'not_found', kind),
        _entry(agent, private.id, 'unpublished', kind),
        _entry(agent, later, 'not_found', kind),
    ]


@pytest.mark.parametrize('kind', KINDS)
@pytest.mark.parametrize(
    'shape',
    [lambda s: s, lambda s: {'id': s}, lambda s: ['', None, 3, {'id': s}, [s]]],
    ids=['string', 'object', 'entries-not-strings'],
)
async def test_malformed_skill_lists_name_nothing(rows, caller, kind, shape):
    agent = await _team_agent(rows, caller, _binds(kind, shape((await _private_skill(rows, kind)).id)))

    assert await _publish(caller, agent) == PUBLIC


@pytest.mark.parametrize('kind', STORED)
async def test_skills_are_read_from_a_model_form(rows, caller, kind):
    from open_webui.models.models import ModelForm

    skill = await _private_skill(rows, kind)
    llm = await rows.model(await rows.user(), grants=PUBLIC)
    meta = _binds(kind, [skill.id])
    form = ModelForm(id=_unique('publish-form'), base_model_id=llm.id, name='form', meta=meta, params={})

    assert await _refused(caller, form) == [_entry(form, skill.id, 'unpublished', kind)]


async def test_unpublished_agent_binding_private_skills_is_not_checked(rows, caller):
    meta = {}
    for kind in STORED:
        meta.update(_binds(kind, [(await _private_skill(rows, kind)).id]))
    agent = await _team_agent(rows, caller, meta)

    assert await _publish(caller, agent, []) == []


@pytest.mark.parametrize('kind', STORED)
@pytest.mark.parametrize('principal', ['user', 'group'])
async def test_read_grant_short_of_everyone_is_unpublished(rows, caller, kind, principal):
    principal_id = caller.id if principal == 'user' else (await rows.group(caller)).id
    grants = [{'principal_type': principal, 'principal_id': principal_id, 'permission': 'read'}]
    skill = await rows.skill(await rows.user(), kind, grants=grants)
    agent = await _team_agent(rows, caller, _binds(kind, [skill.id]))

    assert await _refused(caller, agent) == [_entry(agent, skill.id, 'unpublished', kind)]


async def test_inactive_native_and_disabled_uploaded_public_skills_pass(rows, caller):
    from open_webui.models.ocu_skills import OcuSkills

    native = await rows.skill(await rows.user(), 'skill', active=False)
    uploaded = await rows.skill(await rows.user(), 'uploaded_skill')
    await OcuSkills.set_enabled(caller.id, uploaded.id, False)
    agent = await _team_agent(rows, caller, {'skillIds': [native.id], 'ocuSkills': [uploaded.id]})

    assert await _publish(caller, agent) == PUBLIC


async def test_failures_of_the_five_kinds_follow_in_order(rows, caller):
    other = await rows.user()
    llm, member = await rows.model(other), await _member(rows, other)
    native, uploaded = await _private_skill(rows, 'skill'), await _private_skill(rows, 'uploaded_skill')
    knowledge = await _private_skill(rows, 'knowledge')
    meta = {**_binds('knowledge', [knowledge.id]), 'ocuSkills': [uploaded.id], 'skillIds': [native.id]}
    agent = await _team_agent(rows, caller, {**meta, **_team(member.id)}, base=llm.id)

    assert await _refused(caller, agent) == [
        _entry(agent, llm.id, 'unpublished'),
        _entry(agent, member.id, 'unpublished', 'agent'),
        _entry(agent, native.id, 'unpublished', 'skill'),
        _entry(agent, uploaded.id, 'unpublished', 'uploaded_skill'),
        _entry(agent, knowledge.id, 'unpublished', 'knowledge'),
    ]


async def _lookups(caller, agent, kind, monkeypatch, grants=PUBLIC):
    """The SELECTs whose FROM names exactly the kind's table, and the grant calls of its resource type."""
    from open_webui.models.access_grants import AccessGrants

    calls, real = [], AccessGrants.get_grants_by_resources

    async def record(resource_type, resource_ids, *args, **kwargs):
        calls.append((resource_type, list(resource_ids)))
        return await real(resource_type, resource_ids, *args, **kwargs)

    monkeypatch.setattr(AccessGrants, 'get_grants_by_resources', record)
    with _SelectRecorder() as recorder:
        try:
            await _publish(caller, agent, grants)
        except HTTPException:
            pass  # The refusal is asserted by the other cases; these only count the lookups.
    table = TABLE[kind]
    selects = [s for s in recorder.statements if re.match(r'\s*SELECT\b', s, re.I)]
    selects = [s for s in selects if table in re.findall(r'\bFROM\s+(\w+)', s, re.I)]
    return selects, [ids for resource_type, ids in calls if resource_type == table]


@pytest.mark.parametrize('kind', STORED)
async def test_skills_are_read_in_one_query_without_their_content(rows, caller, kind, monkeypatch):
    names = [(await rows.skill(caller, kind)).id, (await _private_skill(rows, kind)).id, _unique('absent')]
    agent = await _team_agent(rows, caller, _binds(kind, [*names, names[0]]))

    selects, grant_calls = await _lookups(caller, agent, kind, monkeypatch)
    assert len(selects) == 1, selects
    assert f'{TABLE[kind]}.{CONTENT[kind]}' not in selects[0]
    assert grant_calls == [names]


@pytest.mark.parametrize('kind', KINDS)
@pytest.mark.parametrize('value', [[], 'not-a-list'], ids=['empty', 'not-a-list'])
async def test_skill_list_naming_nothing_runs_no_lookup(rows, caller, kind, value, monkeypatch):
    agent = await _team_agent(rows, caller, _binds(kind, value))

    assert await _lookups(caller, agent, kind, monkeypatch) == ([], [])


def _items(*items):
    return {'knowledge': list(items)}


@pytest.mark.parametrize(
    'shape',
    [
        *[lambda k, t=t: _items({'type': t, 'id': k}) for t in ('file', 'note', 'chat', 'folder')],
        *[lambda k, v=v: _items({'type': 'collection', **v}) for v in ({}, {'id': ''}, {'id': 3}, {'id': [None]})],
        lambda k: _items(k, [k], {'id': k}, {'collection_name': k}, {'collection_names': [k]}),
        lambda k: {'knowledge': None},
    ],
    ids=['file', 'note', 'chat', 'folder', 'no-id', 'empty-id', 'number-id', 'list-id', 'not-collections', 'none'],
)
async def test_knowledge_items_that_name_no_collection_are_not_checked(rows, caller, shape):
    agent = await _team_agent(rows, caller, shape((await _private_skill(rows, 'knowledge')).id))

    assert await _publish(caller, agent) == PUBLIC


async def test_knowledge_mode_user_does_not_exempt(rows, caller):
    knowledge = await _private_skill(rows, 'knowledge')
    agent = await _team_agent(rows, caller, {**_binds('knowledge', [knowledge.id]), 'knowledgeMode': 'user'})

    assert await _refused(caller, agent) == [_entry(agent, knowledge.id, 'unpublished', 'knowledge')]


async def test_private_native_skill_then_private_knowledge_base(rows, caller):
    native, knowledge = await _private_skill(rows, 'skill'), await _private_skill(rows, 'knowledge')
    agent = await _team_agent(rows, caller, {**_binds('knowledge', [knowledge.id]), 'skillIds': [native.id]})

    expected = [
        _entry(agent, native.id, 'unpublished', 'skill'),
        _entry(agent, knowledge.id, 'unpublished', 'knowledge'),
    ]
    assert await _refused(caller, agent) == expected


async def test_unknown_member_native_skill_and_knowledge_base_are_not_found(rows, caller):
    member, native, knowledge = _unique('absent-agent'), _unique('absent-skill'), _unique('absent-knowledge')
    agent = await _team_agent(rows, caller, {**_binds('knowledge', [knowledge]), 'skillIds': [native], **_team(member)})

    assert await _refused(caller, agent) == [
        _entry(agent, member, 'not_found', 'agent'),
        _entry(agent, native, 'not_found', 'skill'),
        _entry(agent, knowledge, 'not_found', 'knowledge'),
    ]


@pytest.mark.parametrize(
    'value', [[{'type': 'file', 'id': 'f'}, {'type': 'note', 'id': 'n'}], None], ids=['no-collection', 'none']
)
async def test_knowledge_naming_no_collection_runs_no_lookup(rows, caller, value, monkeypatch):
    agent = await _team_agent(rows, caller, {'knowledge': value})

    assert await _lookups(caller, agent, 'knowledge', monkeypatch) == ([], [])


def _payload_row(row_id, base=None, meta=None):
    """A published ``ModelModel`` row as a sync payload carries it."""
    from open_webui.models.models import ModelModel

    grant = {'id': f'{row_id}-read', 'resource_type': 'model', 'resource_id': row_id, 'created_at': 0, **PUBLIC[0]}
    row = {'user_id': 'sync-owner', 'name': row_id, 'params': {}, 'is_active': True, 'updated_at': 0, 'created_at': 0}
    return ModelModel(id=row_id, base_model_id=base, meta=meta or {}, access_grants=[grant], **row)


async def test_sync_reads_no_model_row(rows):
    """The same rows are stored, so a check that read the model table would pass and show its SELECT."""
    from open_webui.utils.agent_publish import check_sync_publish

    owner = await rows.user()
    llm, agent, member, team = (_unique('publish-sync') for _ in range(4))
    for row_id, base in ((llm, None), (agent, llm), (member, llm)):
        await rows.model(owner, base=base, grants=PUBLIC, row_id=row_id)
    payload = [_payload_row(llm), _payload_row(agent, llm), _payload_row(member, llm)]

    with _SelectRecorder() as recorder:
        assert await check_sync_publish(owner, [*payload, _payload_row(team, agent, _team(member))]) is None
    selects = [s for s in recorder.statements if re.match(r'\s*SELECT\b', s, re.I)]
    assert not [s for s in selects if 'model' in re.findall(r'\bFROM\s+(\w+)', s, re.I)], selects


async def _dependents(agent, grants=None, confirmed=False):
    """The ``dependents`` of the member refusal (409), or ``None`` when the write may go ahead."""
    from open_webui.utils.agent_publish import check_member_dependents

    try:
        await check_member_dependents(agent, grants, confirmed)
    except HTTPException as refusal:
        assert refusal.status_code == 409 and set(refusal.detail) == {'code', 'message', 'dependents'}
        assert refusal.detail['code'] == 'agent_has_dependents' and refusal.detail['message']
        return refusal.detail['dependents']
    return None


async def test_published_teams_that_list_the_agent_are_its_dependents_by_id(rows):
    owner = await rows.user()
    llm = (await rows.model(owner, grants=PUBLIC)).id
    agent_id, team_id = _unique('publish-member'), _unique('publish-team')
    agent = await rows.model(owner, base=llm, grants=PUBLIC, row_id=agent_id, meta=_team(agent_id))
    teams = [await rows.model(owner, base=llm, grants=PUBLIC, meta=_team(agent_id), row_id=team_id + s) for s in 'ba']
    for base, grants, meta in (
        (llm, None, _team(agent_id)),
        (None, PUBLIC, _team(agent_id)),
        (llm, PUBLIC, {'team': agent_id}),
        (llm, PUBLIC, {'team': [agent_id]}),
        (llm, PUBLIC, {'team': {'members': agent_id}}),
        (llm, PUBLIC, _team({'id': agent_id}, [agent_id])),
        (llm, PUBLIC, _team(_unique('publish-member'))),
    ):
        await rows.model(owner, base=base, grants=grants, meta=meta)

    assert await _dependents(agent, []) == [{'id': team.id, 'name': team.name} for team in teams[::-1]]


@pytest.mark.parametrize(
    'case', ['keeps-published', 'no-grants', 'unpublished-agent', 'llm', 'confirmed', 'unpublishes']
)
async def test_dependents_are_read_only_for_an_unconfirmed_unpublish_of_a_published_agent(rows, case):
    owner = await rows.user()
    llm = await rows.model(owner, grants=PUBLIC)
    agent = llm if case == 'llm' else await _member(rows, owner, published=case != 'unpublished-agent')
    team = await rows.model(owner, base=llm.id, grants=PUBLIC, meta=_team(agent.id))
    grants = {'keeps-published': PUBLIC, 'no-grants': None}.get(case, [])

    with _SelectRecorder() as recorder:
        dependents = await _dependents(agent, grants, case == 'confirmed')
    selects = [s for s in recorder.statements if re.match(r'\s*SELECT\b', s, re.I)]
    reads = [s for s in selects if 'model' in re.findall(r'\bFROM\s+(\w+)', s, re.I)]
    expected = [{'id': team.id, 'name': team.name}] if case == 'unpublishes' else None
    assert (bool(reads), dependents) == (case == 'unpublishes', expected), reads
