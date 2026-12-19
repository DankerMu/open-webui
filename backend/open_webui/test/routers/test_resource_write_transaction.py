"""A knowledge base's, Skill's or tool's columns and grants are written in one transaction on create (#1193) and on
update (#1175).

The route cases write in the harness database shared with the development server; the ``rows`` fixture deletes every
user, knowledge, Skill and tool row a case wrote, with their grants, and drops the tool modules and tool cache
directories a case left behind. The caller is an administrator, so the failing grant (principal ``\\ud800``, which
the database cannot bind) reaches the store unfiltered. The store cases run on group 41's isolated engine with
session sharing on.
"""

from __future__ import annotations

import asyncio
import shutil
import sys
import uuid
from dataclasses import dataclass

import pytest
from open_webui.constants import ERROR_MESSAGES
from open_webui.test.ocu_harness import _delete_user, _insert_user, _unique, get_client
from open_webui.test.routers import test_models_write_transaction
from open_webui.test.routers.test_models_access_update import PUBLIC, _read
from open_webui.test.routers.test_models_write_transaction import BAD, _raw, _usable

# Group 41's fixture, bound by name so pytest resolves it here; its module owns its definition.
isolated = test_models_write_transaction.isolated


def _tool_source(mark):
    return f"class Tools:\n    mark = '{mark}'\n"


@dataclass(frozen=True)
class Kind:
    name: str  # resource type of the grants and key of the ``rows`` fixture
    url: str
    detail: str
    columns: tuple[str, ...]  # stored columns read back; 'meta' stands for meta['description']
    after: tuple[str, ...]  # the values of ``columns`` that ``_body`` sends


KNOWLEDGE = Kind(
    'knowledge', '/api/v1/knowledge/{id}/update', ERROR_MESSAGES.ID_TAKEN, ('name', 'description'), ('renamed', 'after')
)
SKILL = Kind(
    'skill',
    '/api/v1/skills/id/{id}/update',
    ERROR_MESSAGES.DEFAULT('Error updating skill'),
    ('name', 'description', 'content'),
    ('renamed', 'after', 'after'),
)
TOOL = Kind(
    'tool',
    '/api/v1/tools/id/{id}/update',
    ERROR_MESSAGES.DEFAULT('Error updating tools'),
    ('name', 'meta', 'content'),
    ('renamed', 'after', _tool_source('after')),
)
KINDS = pytest.mark.parametrize('kind', [KNOWLEDGE, SKILL, TOOL], ids=lambda kind: kind.name)
# Each create route's url and the detail of its 400 when the insert returns None.
CREATE = {
    KNOWLEDGE: ('/api/v1/knowledge/create', ERROR_MESSAGES.CREATE_KNOWLEDGE_ERROR),
    SKILL: ('/api/v1/skills/create', ERROR_MESSAGES.DEFAULT('Error creating skill')),
    TOOL: ('/api/v1/tools/create', ERROR_MESSAGES.DEFAULT('Error creating tools')),
}


def _table(kind):
    from open_webui.models.knowledge import Knowledge
    from open_webui.models.skills import Skill
    from open_webui.models.tools import Tool

    return {'knowledge': Knowledge, 'skill': Skill, 'tool': Tool}[kind.name]


def _tools_cache():
    return getattr(get_client().app.state, 'TOOLS', {})


@pytest.fixture
def rows():
    from open_webui.config import CACHE_DIR
    from open_webui.models.knowledge import Knowledges
    from open_webui.models.skills import Skills
    from open_webui.models.tools import Tools

    rows = {'users': [], 'knowledge': [], 'skill': [], 'tool': []}
    yield rows

    async def cleanup():
        for knowledge_id in rows['knowledge']:
            await Knowledges.delete_knowledge_by_id(knowledge_id)
        for skill_id in rows['skill']:
            await Skills.delete_skill_by_id(skill_id)
        for tool_id in rows['tool']:
            await Tools.delete_tool_by_id(tool_id)
        for user_id in rows['users']:
            await _delete_user(user_id)

    asyncio.run(cleanup())
    for tool_id in rows['tool']:
        _tools_cache().pop(tool_id, None)
        sys.modules.pop(f'tool_{tool_id}', None)
        cache = CACHE_DIR / 'tools' / tool_id  # a successful create makes it
        if cache.is_dir():
            shutil.rmtree(cache)


def _admin(rows):
    admin = asyncio.run(_insert_user(role='admin', prefix='resource-write'))
    rows['users'].append(admin.id)
    return admin


def _new(kind, owner_id, name, grants, db=None):
    """The model-layer insert of a row named ``name`` (also the id of a Skill or tool), its columns set to 'before'."""
    from open_webui.models.knowledge import KnowledgeForm, Knowledges
    from open_webui.models.skills import SkillForm, Skills
    from open_webui.models.tools import ToolForm, ToolMeta, Tools

    if kind is KNOWLEDGE:
        form = KnowledgeForm(name=name, description='before', access_grants=grants)
        return Knowledges.insert_new_knowledge(owner_id, form, db=db)
    if kind is SKILL:
        form = SkillForm(id=name, name=name, description='before', content='before', access_grants=grants)
        return Skills.insert_new_skill(owner_id, form, db=db)
    meta, content = ToolMeta(description='before'), _tool_source('before')
    form = ToolForm(id=name, name=name, content=content, meta=meta, access_grants=grants)
    return Tools.insert_new_tool(owner_id, form, specs=[], db=db)


def _insert(rows, kind, owner):
    """Store a row through the model layer with one read grant to its owner, so a kept grant shows a rollback."""
    resource_id = asyncio.run(_new(kind, owner.id, _unique('resource-write'), [_read(owner.id)])).id
    rows[kind.name].append(resource_id)
    return resource_id


def _body(kind, resource_id, grants):
    """An update that renames the row and changes its other columns; a tool's content stays a valid ``class Tools``."""
    body = {'id': resource_id, 'name': 'renamed', 'description': 'after', 'access_grants': grants}
    if kind is SKILL:
        body['content'] = 'after'
    if kind is TOOL:
        body = {**body, 'content': _tool_source('after'), 'meta': {'description': 'after'}}
    return body


def _all(statement):
    """The rows ``statement`` selects, read directly in a fresh harness session."""
    from open_webui.internal.db import get_async_db_context

    async def run():
        async with get_async_db_context() as db:
            return (await db.execute(statement)).all()

    return asyncio.run(run())


def _ids(kind, **where):
    """The ids of the stored rows of ``kind`` that match ``where``."""
    from sqlalchemy import select

    return [row.id for row in _all(select(_table(kind).id).filter_by(**where))]


def _grants(kind, resource_id):
    """The sorted (principal, permission) grants stored under ``resource_id``."""
    from open_webui.models.access_grants import AccessGrant
    from sqlalchemy import select

    grants = select(AccessGrant.principal_id, AccessGrant.permission)
    return sorted(map(tuple, _all(grants.filter_by(resource_type=kind.name, resource_id=resource_id))))


def _stored(kind, resource_id):
    """The stored columns of ``kind.columns`` and the sorted (principal, permission) grants, read directly."""
    from sqlalchemy import select

    table = _table(kind)
    (row,) = _all(select(*[getattr(table, name) for name in kind.columns]).filter_by(id=resource_id))
    values = tuple(value['description'] if name == 'meta' else value for name, value in zip(kind.columns, row))
    return values, _grants(kind, resource_id)


@KINDS
def test_a_failed_grant_write_answers_400_and_keeps_the_columns_and_grants(rows, kind):
    admin = _admin(rows)
    resource_id = _insert(rows, kind, admin)
    before = _stored(kind, resource_id)
    assert before[1] == [(admin.id, 'read')]

    response = _raw(admin, kind.url.format(id=resource_id), _body(kind, resource_id, [*PUBLIC, BAD]))

    assert (response.status_code, response.json(), _stored(kind, resource_id)) == (400, {'detail': kind.detail}, before)


def test_a_failed_tool_update_leaves_the_tools_cache_as_it_was(rows):
    admin = _admin(rows)
    tool_id = _insert(rows, TOOL, admin)
    before = _tools_cache().get(tool_id)

    response = _raw(admin, TOOL.url.format(id=tool_id), _body(TOOL, tool_id, [*PUBLIC, BAD]))

    assert (response.status_code, _tools_cache().get(tool_id)) == (400, before)


@KINDS
def test_a_valid_update_stores_the_columns_and_grants_together(rows, kind, monkeypatch):
    from open_webui.routers import knowledge as knowledge_router

    async def embedded(request, knowledge_id, name, description):  # the embedding API and vector store are external
        return True

    monkeypatch.setattr(knowledge_router, 'embed_knowledge_base_metadata', embedded)
    admin = _admin(rows)
    resource_id = _insert(rows, kind, admin)

    response = _raw(admin, kind.url.format(id=resource_id), _body(kind, resource_id, PUBLIC))

    assert (response.status_code, response.json()['name']) == (200, 'renamed')
    assert _stored(kind, resource_id) == (kind.after, [('*', 'read')])
    if kind is TOOL:
        assert _tools_cache()[resource_id].mark == 'after'


def test_a_grant_less_tool_update_stores_the_content_and_keeps_the_grants(rows):
    from open_webui.models.tools import Tools

    admin = _admin(rows)
    tool_id = _insert(rows, TOOL, admin)

    updated = asyncio.run(Tools.update_tool_by_id(tool_id, {'content': _tool_source('plugin')}))

    assert updated.content == _tool_source('plugin')
    assert _stored(TOOL, tool_id) == ((tool_id, 'before', _tool_source('plugin')), [(admin.id, 'read')])


def _create(rows, kind, admin, resource_id, grants):
    """Post a create of ``resource_id``; return the answer and the ids of the rows stored under it.

    Every row it may store is in the cleanup before any assertion: a Skill's or tool's id before the request, so the
    tool's module and cache directory go too, and a knowledge row by its name, since the route draws its id.
    """
    body = _body(kind, resource_id, grants)
    if kind is KNOWLEDGE:
        body['name'] = resource_id
    else:
        rows[kind.name].append(resource_id)
    response = _raw(admin, CREATE[kind][0], body)
    if kind is KNOWLEDGE:
        found = _ids(kind, name=resource_id)
        rows[kind.name].extend(found)
        return response, found
    return response, _ids(kind, id=resource_id)


@KINDS
def test_a_failed_grant_write_on_create_answers_400_and_stores_nothing(rows, kind):
    admin = _admin(rows)
    # A tool id must be a Python identifier, so it takes no hyphens.
    resource_id = f'resource_write_{uuid.uuid4().hex}' if kind is TOOL else _unique('resource-write')

    response, found = _create(rows, kind, admin, resource_id, [*PUBLIC, BAD])

    assert (response.status_code, response.json(), found) == (400, {'detail': CREATE[kind][1]}, [])
    if kind is KNOWLEDGE:
        return  # the route answers no id to look grants up by; the store case proves none is stored
    assert _grants(kind, resource_id) == []
    retried, _ = _create(rows, kind, admin, resource_id, PUBLIC)
    assert (retried.status_code, _stored(kind, resource_id)) == (200, (kind.after, [('*', 'read')]))


def test_a_failed_tool_create_leaves_no_cache_entry_or_directory(rows):
    from open_webui.config import CACHE_DIR

    admin = _admin(rows)
    tool_id = f'resource_write_{uuid.uuid4().hex}'

    response, _ = _create(rows, TOOL, admin, tool_id, [*PUBLIC, BAD])

    assert (response.status_code, response.json()) == (400, {'detail': CREATE[TOOL][1]})
    assert (tool_id in _tools_cache(), (CACHE_DIR / 'tools' / tool_id).exists()) == (False, False)


def test_a_losing_tool_create_keeps_the_stored_tools_module_and_grants(rows, monkeypatch):
    from open_webui.config import CACHE_DIR
    from open_webui.models.tools import Tools

    admin = _admin(rows)
    tool_id = f'resource_write_{uuid.uuid4().hex}'
    stored, _ = _create(rows, TOOL, admin, tool_id, PUBLIC)
    assert stored.status_code == 200
    winner = _tools_cache()[tool_id]
    assert (winner.mark, (CACHE_DIR / 'tools' / tool_id).is_dir()) == ('after', True)

    async def unseen(id, db=None):  # the losing create read the id before the winner stored it
        return None

    monkeypatch.setattr(Tools, 'get_tool_by_id', unseen)
    response = _raw(admin, CREATE[TOOL][0], {**_body(TOOL, tool_id, PUBLIC), 'content': _tool_source('loser')})

    assert (response.status_code, response.json()) == (400, {'detail': CREATE[TOOL][1]})
    assert (_tools_cache()[tool_id] is winner, winner.mark) == (True, 'after')
    assert _stored(TOOL, tool_id) == (TOOL.after, [('*', 'read')])


def _create_external(rows, admin, url, name, body):
    """Post an external create of the knowledge base ``name``; return the status, the body and the ids stored under it.

    Every row found goes into the cleanup before any assertion. Each caller patches the connection lookup or store, so
    no case reads or writes the real external connections config.
    """
    source = {'name': 'c', 'config': {'content_field': 'payload.text'}}
    response = _raw(admin, url, {'name': name, 'source': source, 'access_grants': [*PUBLIC, BAD], **body})
    found = _ids(KNOWLEDGE, name=name)
    rows['knowledge'].extend(found)
    return response.status_code, response.json(), found


def test_a_failed_external_knowledge_create_answers_400_and_stores_nothing(rows, monkeypatch):
    from open_webui.routers import knowledge as knowledge_router

    connection_id = str(uuid.uuid4())

    async def stored_connection(id):  # the route reads only the provider; qdrant needs no vector field
        return {'id': id, 'provider': 'qdrant'} if id == connection_id else None

    monkeypatch.setattr(knowledge_router, '_get_external_connection_by_id', stored_connection)
    name = _unique('resource-write')

    answer = _create_external(
        rows, _admin(rows), '/api/v1/knowledge/external/knowledge/create', name, {'connection_id': connection_id}
    )

    assert answer == (400, {'detail': ERROR_MESSAGES.CREATE_KNOWLEDGE_ERROR}, [])


def test_a_failed_external_source_create_removes_its_connection_and_answers_400(rows, monkeypatch):
    from open_webui.routers import knowledge as knowledge_router

    sentinel = {'id': 'kept'}  # the rollback reads every stored connection's id
    store, calls = [sentinel], []

    async def tested(request, connection, source, query, count, user):  # the provider is external
        return {'documents': ['d']}

    async def connections():
        return list(store)

    async def set_connections(connections):
        calls.append(list(connections))
        store[:] = list(connections)

    monkeypatch.setattr(knowledge_router, '_get_external_source_test_result', tested)
    monkeypatch.setattr(knowledge_router, '_get_external_connections', connections)
    monkeypatch.setattr(knowledge_router, '_set_external_connections', set_connections)
    name = _unique('resource-write')
    connection = {'name': 'c', 'provider': 'qdrant', 'endpoint': 'http://unused'}

    answer = _create_external(
        rows,
        _admin(rows),
        '/api/v1/knowledge/external/source/create',
        name,
        {'connection': connection, 'test_query': 'q'},
    )

    assert answer == (400, {'detail': ERROR_MESSAGES.CREATE_KNOWLEDGE_ERROR}, [])
    assert (store, len(calls), calls[1]) == ([sentinel], 2, [sentinel])
    kept, added = calls[0]
    assert (kept, {key: added[key] for key in connection}) == (sentinel, connection)


async def _seed(session, kind, resource_id):
    """Create the resource tables on the isolated connection, then store a row with one read grant to 'reader'."""
    from open_webui.internal.db import Base
    from open_webui.models.access_grants import AccessGrant

    tables = [_table(each).__table__ for each in (KNOWLEDGE, SKILL, TOOL)]
    await (await session.connection()).run_sync(Base.metadata.create_all, tables=tables)
    extra = {'skill': {'content': '', 'meta': {}}, 'tool': {'content': '', 'specs': [], 'meta': {}}}.get(kind.name, {})
    session.add(_table(kind)(id=resource_id, name=resource_id, created_at=0, updated_at=0, **extra))
    grant = {'resource_type': kind.name, 'resource_id': resource_id, 'principal_type': 'user', 'permission': 'read'}
    session.add(AccessGrant(id=_unique('grant'), principal_id='reader', created_at=0, **grant))
    await session.commit()


async def _state(sessions, kind):
    """Every row's (id, name) and every grant's (resource id, principal id), read in a fresh session."""
    from open_webui.models.access_grants import AccessGrant
    from sqlalchemy import select

    table = _table(kind)
    async with sessions() as db:
        found = (await db.execute(select(table.id, table.name))).all()
        grants = (await db.execute(select(AccessGrant.resource_id, AccessGrant.principal_id))).all()
    return sorted(map(tuple, found)), sorted(map(tuple, grants))


def _update(kind, resource_id, grants, session):
    from open_webui.models.knowledge import KnowledgeForm, Knowledges
    from open_webui.models.skills import Skills
    from open_webui.models.tools import Tools

    if kind is KNOWLEDGE:
        form = KnowledgeForm(name='renamed', description='', access_grants=grants)
        return Knowledges.update_knowledge_by_id(resource_id, form, db=session)
    store = Skills.update_skill_by_id if kind is SKILL else Tools.update_tool_by_id
    return store(resource_id, {'name': 'renamed', 'access_grants': grants}, db=session)


@KINDS
@pytest.mark.parametrize('write', ['update', 'create'])
def test_a_failed_grant_write_rolls_the_shared_session_back(isolated, kind, write):
    async def scenario(session, sessions):
        await _seed(session, kind, 'kept')
        before = await _state(sessions, kind)
        grants = [_read('other'), BAD]
        if write == 'update':
            result = await _update(kind, 'kept', grants, session)
        else:
            result = await _new(kind, 'owner', 'created', grants, db=session)
        return result, before, await _state(sessions, kind), await _usable(session)

    result, before, after, usable = isolated(scenario)
    assert before == ([('kept', 'kept')], [('kept', 'reader')])
    assert (result, after, usable) == (None, before, 'usable')
