"""The models router applies the agent publish rules on access update (#1065), create, update (#1066), import (#1070)
and sync (#1071). Every sync case posts through ``_sync``, which requires ``Models.sync_models`` to be the recorder:
the real one deletes every model row its payload omits.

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
IMPORT = '/api/v1/models/import'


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
            await Knowledges.delete_knowledge_by_id(knowledge_id)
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


def _blocked(response, agent_id, dependency_id, kind='llm', reason='unpublished'):
    assert response.status_code == 400
    detail = response.json()['detail']
    assert detail['code'] == 'agent_publish_blocked' and detail['message']
    assert set(response.json()) == {'detail'} and set(detail) == {'code', 'message', 'missing'}
    entry = {'agent_id': agent_id, 'kind': kind, 'id': dependency_id, 'reason': reason, 'owned': False}
    assert detail['missing'] == [entry]


@pytest.fixture
def denied(monkeypatch):
    """Set default permissions, keyed (section, name), in this process; the harness row is left as smoke needs it."""
    from open_webui.models.config import Config

    stored_get, overrides = Config.get, {}

    async def get(key, default=None, **kwargs):
        value = await stored_get(key, default, **kwargs)
        if key == 'user.permissions':
            value = dict(value)
            for (section, name), allowed in overrides.items():
                value[section] = {**value[section], name: allowed}
        return value

    monkeypatch.setattr(Config, 'get', staticmethod(get))
    return overrides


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
    denied['sharing', 'public_models'] = False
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
    denied['workspace', 'models'] = False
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


def _new(made):
    """An id no row has yet, registered for cleanup before any request can store it."""
    made['models'].append(model_id := _unique('access-update'))
    return model_id


def _import(caller, *rows):
    return _send(caller, IMPORT, {'models': list(rows)})


@pytest.fixture
def events(monkeypatch):
    from open_webui.routers import models as router

    published = []

    async def record(request, event, **kwargs):
        published.append((event.name, kwargs.get('data')))

    monkeypatch.setattr(router, 'publish_event', record)
    return published


def test_metadata_only_import_keeps_the_grants_of_a_published_agent(made):
    from open_webui.models.models import Models

    admin = _user(made, 'admin')
    public_llm = _row(made, admin, grants=PUBLIC).id
    agent = _row(made, admin, base=public_llm, grants=PUBLIC)

    assert _import(admin, {'id': agent.id, 'meta': {'description': 'imported'}}).json() is True
    assert _stored(agent.id) == (public_llm, [('user', '*', 'read')])
    assert asyncio.run(Models.get_model_by_id(agent.id)).meta.description == 'imported'


@pytest.mark.parametrize('valid_first', [False, True], ids=['alone', 'after-a-valid-agent'])
def test_an_entry_without_a_name_answers_500_and_stores_nothing(made, events, valid_first):
    admin = _user(made, 'admin')
    valid, nameless = _new(made), _new(made)
    rows = [_form(valid, _row(made, admin, grants=PUBLIC).id)] * valid_first + [{'id': nameless, 'meta': {}}]

    assert _import(admin, *rows).status_code == 500
    assert _stored(valid) is None and _stored(nameless) is None and events == []


@pytest.mark.parametrize('case', ['new-llm', 'new-member', 'valid-agent'])
def test_refused_import_answers_400_and_stores_nothing(made, events, case):
    admin = _user(made, 'admin')
    public_llm, private_llm = _row(made, admin, grants=PUBLIC).id, _row(made, _user(made)).id
    first, agent = _new(made), _new(made)
    first_row, base, meta, dependency = {
        'new-llm': (_form(first, None, access_grants=PUBLIC), first, {}, (first, 'llm', 'not_found')),
        'new-member': (
            _form(first, public_llm, access_grants=PUBLIC),
            public_llm,
            {'team': {'members': [first]}},
            (first, 'agent', 'not_found'),
        ),
        'valid-agent': (_form(first, public_llm), private_llm, {}, (private_llm, 'llm', 'unpublished')),
    }[case]

    response = _import(admin, first_row, {**_form(agent, base, access_grants=PUBLIC), 'meta': meta})
    _blocked(response, agent, *dependency)
    assert _stored(first) is None and _stored(agent) is None and events == []


def test_valid_import_stores_the_rows_and_publishes_one_event(made, events):
    admin = _user(made, 'admin')
    public_llm = _row(made, admin, grants=PUBLIC).id
    agent, llm = _new(made), _new(made)

    assert _import(admin, _form(agent, public_llm, access_grants=PUBLIC), _form(llm, None)).json() is True
    assert _stored(agent) == (public_llm, [('user', '*', 'read')]) and _stored(llm) == (None, [])
    assert events == [('model.imported', {'count': 2, 'model_ids': [agent, llm]})]


def test_member_imported_before_its_team_succeeds(made):
    admin = _user(made, 'admin')
    public_llm = _row(made, admin, grants=PUBLIC).id
    member, team = _new(made), _new(made)
    team_row = {**_form(team, public_llm, access_grants=PUBLIC), 'meta': {'team': {'members': [member]}}}

    assert _import(admin, _form(member, public_llm, access_grants=PUBLIC)).json() is True
    assert _import(admin, team_row).json() is True
    assert _stored(team) == (public_llm, [('user', '*', 'read')])


@pytest.mark.parametrize(
    'rows',
    [[{}], [{'access_grants': None}], [{'access_grants': PUBLIC}], [{'access_grants': []}, {}]],
    ids=['absent', 'null', 'wildcard', 'empty-then-absent'],
)
def test_import_of_a_published_agent_onto_a_private_llm_is_refused(made, rows):
    admin, other = _user(made, 'admin'), _user(made)
    llm = _row(made, other)
    agent = _row(made, admin, base=_row(made, admin, grants=PUBLIC).id, grants=PUBLIC)
    before = _stored(agent.id)

    _blocked(_import(admin, *(_form(agent.id, llm.id, **grants) for grants in rows)), agent.id, llm.id)
    assert _stored(agent.id) == before


@pytest.mark.parametrize('second', [{'access_grants': None}, {}], ids=['null', 'absent'])
def test_a_later_row_of_an_id_does_not_keep_grants_an_earlier_row_stored(made, second):
    admin = _user(made, 'admin')
    public_llm, private_llm = _row(made, admin, grants=PUBLIC).id, _row(made, _user(made)).id
    agent = _row(made, admin, base=public_llm)

    rows = [_form(agent.id, public_llm, access_grants=PUBLIC), _form(agent.id, private_llm, **second)]
    assert _import(admin, *rows).json() is True
    assert _stored(agent.id) == (private_llm, [])


def test_unpublishing_rows_and_llm_rows_are_not_checked(made):
    admin = _user(made, 'admin')
    public_llm, private_llm = _row(made, admin, grants=PUBLIC).id, _row(made, _user(made)).id
    violator = _row(made, admin, base=public_llm, grants=PUBLIC)
    member = _row(made, admin, base=public_llm, grants=PUBLIC)
    llm, team = _new(made), _new(made)
    team_row = {**_form(team, public_llm, access_grants=PUBLIC), 'meta': {'team': {'members': [member.id]}}}

    rows = [_form(violator.id, private_llm, access_grants=[]), _form(llm, None, access_grants=PUBLIC)]
    assert _import(admin, *rows, team_row, _form(member.id, public_llm, access_grants=[])).json() is True
    assert _stored(violator.id) == (private_llm, []) and _stored(member.id) == (public_llm, [])
    assert _stored(team) == (public_llm, [('user', '*', 'read')])
    assert _stored(llm) == (None, [('user', '*', 'read')])


def test_import_by_a_writer_who_may_not_publish_checks_the_stored_grants(made, denied):
    denied['sharing', 'public_models'], denied['workspace', 'models_import'] = False, True
    employee, admin, other = _user(made), _user(made, 'admin'), _user(made)
    llm, public_llm = _row(made, other).id, _row(made, other, grants=PUBLIC).id
    agent = _row(made, employee, base=_row(made, employee, grants=PUBLIC).id, grants=PUBLIC)
    foreign = _row(made, admin, base=public_llm, grants=PUBLIC)
    before, foreign_before = _stored(agent.id), _stored(foreign.id)

    _blocked(_import(employee, _form(agent.id, llm)), agent.id, llm)
    assert _stored(agent.id) == before
    assert _import(employee, _form(foreign.id, llm)).json() is True
    assert _stored(foreign.id) == foreign_before
    assert _import(employee, _form(agent.id, public_llm)).json() is True
    assert _stored(agent.id) == (public_llm, [('user', '*', 'read')])


def test_a_new_id_named_twice_is_inserted_once(made):
    admin = _user(made, 'admin')
    public_llm = _row(made, admin, grants=PUBLIC).id
    agent = _new(made)

    assert _import(admin, _form(agent, public_llm, access_grants=PUBLIC), _form(agent, None)).json() is True
    assert _stored(agent) == (public_llm, [('user', '*', 'read')])


SYNC = '/api/v1/models/sync'


class _SyncRecorder(list):
    """Stands in for ``Models.sync_models``: records each payload and returns the rows it was given."""

    async def __call__(self, user_id, models, db=None):
        self.append([model.model_dump(mode='json') for model in models])
        return models


@pytest.fixture
def synced(monkeypatch):
    from open_webui.routers import models as router

    recorder = _SyncRecorder()
    monkeypatch.setattr(router.Models, 'sync_models', recorder)
    return recorder


def _sync(caller, synced, *rows):
    """The only way a case posts the sync: the real ``Models.sync_models`` rewrites the whole harness table."""
    from open_webui.routers import models as router

    assert router.Models.sync_models is synced
    return _send(caller, SYNC, {'models': list(rows)})


def _synced(model_id, base=None, *, public=True, meta=None, owner='sync-owner'):
    """A full ``ModelModel`` payload row, its grants full ``AccessGrantModel`` rows."""
    from open_webui.models.access_grants import AccessGrantModel
    from open_webui.models.models import ModelModel

    grant = {'id': f'{model_id}-read', 'resource_type': 'model', 'resource_id': model_id, 'created_at': 0}
    grants = [AccessGrantModel(**grant, **PUBLIC[0])] if public else []
    row = {'user_id': owner, 'name': model_id, 'params': {}, 'is_active': True, 'updated_at': 0, 'created_at': 0}
    model = ModelModel(id=model_id, base_model_id=base, meta=meta or {}, access_grants=grants, **row)
    return model.model_dump(mode='json')


def _accepted(response, synced, events, rows):
    ids = [row['id'] for row in rows]
    assert (response.status_code, response.json()) == (200, rows)
    assert synced == [rows] and events == [('model.synced', {'count': len(rows), 'model_ids': ids})]


def test_sync_by_a_non_administrator_answers_401_unchanged(made, synced, events):
    response = _sync(_user(made), synced, _synced(_new(made)))

    assert (response.status_code, response.json()) == (401, {'detail': ERROR_MESSAGES.ACCESS_PROHIBITED})
    assert synced == [] and events == []


@pytest.mark.parametrize('count', [2, 0], ids=['two-llms', 'empty'])
def test_sync_without_an_agent_hands_the_payload_over(made, synced, events, count):
    rows = [_synced(_new(made), public=False), _synced(_new(made))][:count]

    _accepted(_sync(_user(made, 'admin'), synced, *rows), synced, events, rows)


# Rows by name: stored rows (base, published, *members) are written first, then the payload rows
# (name, base, published, members) are sent; a refusal names (agent, dependency, kind, reason).
SYNC_CASES = {
    'private-llm': ({}, [('L', None, False), ('A', 'L')], ('A', 'L', 'llm', 'unpublished')),
    'private-llm-under-an-unpublished-agent': ({}, [('L', None, False), ('A', 'L', False)], None),
    'team-with-its-member': ({}, [('L',), ('B', 'L'), ('T', 'L', True, ['B'])], None),
    'unpublished-member': (
        {},
        [('L',), ('B', 'L', False), ('T', 'L', True, ['B'])],
        ('T', 'B', 'agent', 'unpublished'),
    ),
    'omitted-stored-member': ({'S': (None, True), 'M': ('S', True), 'X': ('S', True, ['M'])}, [('L',)], None),
    'stored-public-llm-absent': ({'L': (None, True)}, [('A', 'L')], ('A', 'L', 'llm', 'not_found')),
    'stored-private-llm-held-public': ({'L': (None, False)}, [('L',), ('A', 'L')], None),
    'stored-published-member-absent': (
        {'S': (None, True), 'M': ('S', True)},
        [('L',), ('T', 'L', True, ['M'])],
        ('T', 'M', 'agent', 'not_found'),
    ),
    'stored-unpublished-member-held-published': (
        {'S': (None, True), 'M': ('S', False)},
        [('L',), ('M', 'L'), ('T', 'L', True, ['M'])],
        None,
    ),
    'chain-in-the-payload': ({}, [('L',), ('B', 'L'), ('A', 'B')], None),
    'chain-leaves-the-payload': ({'L': (None, True)}, [('A', 'B'), ('B', 'L')], ('A', 'L', 'llm', 'not_found')),
    'llm-private-then-public': ({}, [('A', 'L'), ('L', None, False), ('L',)], None),
    'llm-public-then-private': ({}, [('A', 'L'), ('L',), ('L', None, False)], ('A', 'L', 'llm', 'unpublished')),
    'member-unpublished-then-published': ({}, [('L',), ('T', 'L', True, ['M']), ('M', 'L', False), ('M', 'L')], None),
    'member-published-then-unpublished': (
        {},
        [('L',), ('T', 'L', True, ['M']), ('M', 'L'), ('M', 'L', False)],
        ('T', 'M', 'agent', 'unpublished'),
    ),
    'stored-agent-unpublished-then-published': (
        {'S': (None, True), 'A': ('S', False)},
        [('L',), ('A', 'L', False), ('A', 'L')],
        None,
    ),
    'agent-broken-then-unpublished': (
        {},
        [('L',), ('P', None, False), ('A', 'P'), ('A', 'L', False)],
        ('A', 'P', 'llm', 'unpublished'),
    ),
    'agent-unpublished-then-broken': (
        {},
        [('L',), ('P', None, False), ('A', 'L', False), ('A', 'P')],
        ('A', 'P', 'llm', 'unpublished'),
    ),
}


@pytest.mark.parametrize('case', SYNC_CASES)
def test_sync_checks_the_published_agents_against_its_payload(made, synced, events, case):
    stored, payload, refusal = SYNC_CASES[case]
    admin, other, ids = _user(made, 'admin'), _user(made), {}

    def named(name):
        if name not in ids:
            ids[name] = _new(made)
        return ids[name]

    def team(members):
        return {'team': {'members': [named(member) for member in members]}} if members else None

    for name, (base, published, *members) in stored.items():
        meta = team(members[0] if members else ())
        ids[name] = _row(made, other, base=base and ids[base], grants=PUBLIC if published else [], meta=meta).id

    def row(name, base=None, published=True, members=()):
        return _synced(named(name), base and named(base), public=published, meta=team(members))

    rows = [row(*spec) for spec in payload]
    response = _sync(admin, synced, *rows)

    if refusal is None:
        _accepted(response, synced, events, rows)
    else:
        agent, dependency, kind, reason = refusal
        _blocked(response, ids[agent], ids[dependency], kind, reason)
        assert synced == [] and events == []


@pytest.mark.parametrize('kind', ['skill', 'knowledge'])
def test_sync_checks_the_stored_skills_and_knowledge_bases(made, synced, events, kind):
    from open_webui.models.knowledge import KnowledgeForm, Knowledges
    from open_webui.models.skills import SkillForm, Skills

    admin, other = _user(made, 'admin'), _user(made)
    if kind == 'skill':
        made['skills'].append(dependency := _unique('sync-skill'))
        assert asyncio.run(Skills.insert_new_skill(other.id, SkillForm(id=dependency, name=dependency, content='')))
        meta = {'skillIds': [dependency]}
    else:
        form = KnowledgeForm(name=_unique('sync-knowledge'), description='', access_grants=[])
        made['knowledge'].append(dependency := asyncio.run(Knowledges.insert_new_knowledge(other.id, form)).id)
        meta = {'knowledge': [{'type': 'collection', 'id': dependency}]}
    llm, agent = _new(made), _new(made)

    _blocked(_sync(admin, synced, _synced(llm), _synced(agent, llm, meta=meta)), agent, dependency, kind)
    assert synced == [] and events == []


def test_sync_names_a_payload_row_the_caller_owns(made, synced, events):
    admin = _user(made, 'admin')
    llm, agent = _new(made), _new(made)

    response = _sync(admin, synced, _synced(llm, public=False, owner=admin.id), _synced(agent, llm))
    entry = {'agent_id': agent, 'kind': 'llm', 'id': llm, 'reason': 'unpublished', 'owned': True, 'name': llm}
    assert response.status_code == 400 and response.json()['detail']['missing'] == [entry]
    assert synced == [] and events == []


# An empty base_model_id is no base model (#1109). The column is read past ``ModelModel``, which reads '' as None.
WRITE_PATHS = ['create', 'update', 'import-new', 'import-existing']


def _column(model_id, empty=False):
    """The stored ``base_model_id``; ``empty`` first writes '' into it."""
    from open_webui.internal.db import get_async_db_context
    from open_webui.models.models import Model
    from sqlalchemy import select, update

    async def run():
        async with get_async_db_context() as db:
            if empty:
                await db.execute(update(Model).filter_by(id=model_id).values(base_model_id=''))
                await db.commit()
            return (await db.execute(select(Model.base_model_id).filter_by(id=model_id))).scalar_one()

    return asyncio.run(run())


def _write(made, admin, path, base=None, *, own=False):
    """Send ``base`` (``own``: the row's own id) through one write path as the administrator; answers the row id.

    An updated row is stored with NULL; an imported existing row holds another base, so a skipped row cannot read NULL.
    """
    if path in ('create', 'import-new'):
        model_id = _new(made)
    else:
        model_id = _row(made, admin, base=_row(made, admin).id if path == 'import-existing' else None).id
    body = _form(model_id, model_id if own else base)
    if path.startswith('import'):
        response = _import(admin, body)
    else:
        response = _send(admin, CREATE if path == 'create' else UPDATE, body)
    assert response.status_code == 200 and response.json() not in (None, False)
    return model_id


@pytest.mark.parametrize('path', WRITE_PATHS)
def test_an_empty_base_model_is_stored_as_null(made, path):
    assert _column(_write(made, _user(made, 'admin'), path, '')) is None


@pytest.mark.parametrize('path', WRITE_PATHS)
def test_a_set_base_model_is_stored_as_sent_and_its_own_id_as_null(made, path):
    admin = _user(made, 'admin')
    llm = _row(made, admin).id

    assert _column(_write(made, admin, path, llm)) == llm
    assert _column(_write(made, admin, path, own=True)) is None


def test_a_stored_empty_base_model_is_stored_as_null_by_the_next_update(made):
    admin = _user(made, 'admin')
    model_id = _row(made, admin).id
    assert _column(model_id, empty=True) == ''

    assert _send(admin, UPDATE, {'id': model_id, 'name': 'renamed', 'meta': {}, 'params': {}}).status_code == 200
    assert _column(model_id) is None


def test_a_stored_empty_base_model_reads_as_null(made):
    from open_webui.models.models import Models

    admin = _user(made, 'admin')
    model_id = _row(made, admin).id
    assert _column(model_id, empty=True) == ''

    assert asyncio.run(Models.get_model_by_id(model_id)).base_model_id is None
    read = get_client().get('/api/v1/models/model', params={'id': model_id}, headers=_session_headers(admin.id))
    assert (read.status_code, read.json()['id'], read.json()['base_model_id']) == (200, model_id, None)


def test_sync_hands_an_empty_base_model_over_as_null(made, synced, events):
    row = {**_synced(model_id := _new(made)), 'base_model_id': ''}
    response = _sync(_user(made, 'admin'), synced, row)

    expected = [{**row, 'base_model_id': None}]
    assert synced == [expected]
    assert (response.status_code, response.json()) == (200, expected)
    assert events == [('model.synced', {'count': 1, 'model_ids': [model_id]})]


def _created_public_with_an_empty_base(made, admin):
    model_id = _new(made)
    response = _send(admin, CREATE, _form(model_id, '', access_grants=PUBLIC))
    assert (response.status_code, response.json()['id']) == (200, model_id)
    return model_id


def test_an_empty_base_model_on_create_runs_no_publish_rule(made):
    admin = _user(made, 'admin')

    assert _stored(_created_public_with_an_empty_base(made, admin))[1] == [('user', '*', 'read')]


def test_the_agent_list_does_not_show_a_row_with_an_empty_base_model(made):
    admin = _user(made, 'admin')
    model_id = _created_public_with_an_empty_base(made, admin)

    listed = get_client().get('/api/v1/models/list', params={'query': model_id}, headers=_session_headers(admin.id))
    assert listed.status_code == 200
    assert (listed.json()['total'], [item['id'] for item in listed.json()['items']]) == (0, [])
