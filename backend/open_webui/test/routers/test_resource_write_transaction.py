"""A knowledge base's, Skill's or tool's columns and grants are written in one transaction on update (#1175).

The route cases write in the harness database shared with the development server; the ``rows`` fixture deletes every
user, knowledge, Skill and tool row a case wrote, with their grants, and drops the tool modules a case left in the
app's tools cache. The caller is an administrator, so the failing grant (principal ``\\ud800``, which the database
cannot bind) reaches the store unfiltered. The store cases run on group 41's isolated engine with session sharing on.
"""

from __future__ import annotations

import asyncio
import sys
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


def _table(kind):
    from open_webui.models.knowledge import Knowledge
    from open_webui.models.skills import Skill
    from open_webui.models.tools import Tool

    return {'knowledge': Knowledge, 'skill': Skill, 'tool': Tool}[kind.name]


def _tools_cache():
    return getattr(get_client().app.state, 'TOOLS', {})


@pytest.fixture
def rows():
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


def _admin(rows):
    admin = asyncio.run(_insert_user(role='admin', prefix='resource-write'))
    rows['users'].append(admin.id)
    return admin


def _insert(rows, kind, owner):
    """Store a row through the model layer with one read grant to its owner, so a kept grant shows a rollback."""
    from open_webui.models.knowledge import KnowledgeForm, Knowledges
    from open_webui.models.skills import SkillForm, Skills
    from open_webui.models.tools import ToolForm, ToolMeta, Tools

    name, grants = _unique('resource-write'), [_read(owner.id)]
    if kind is KNOWLEDGE:
        form = KnowledgeForm(name=name, description='before', access_grants=grants)
        row = Knowledges.insert_new_knowledge(owner.id, form)
    elif kind is SKILL:
        form = SkillForm(id=name, name=name, description='before', content='before', access_grants=grants)
        row = Skills.insert_new_skill(owner.id, form)
    else:
        meta, content = ToolMeta(description='before'), _tool_source('before')
        form = ToolForm(id=name, name=name, content=content, meta=meta, access_grants=grants)
        row = Tools.insert_new_tool(owner.id, form, specs=[])
    resource_id = asyncio.run(row).id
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


def _stored(kind, resource_id):
    """The stored columns of ``kind.columns`` and the sorted (principal, permission) grants, read directly."""
    from open_webui.internal.db import get_async_db_context
    from open_webui.models.access_grants import AccessGrant
    from sqlalchemy import select

    table = _table(kind)

    async def run():
        async with get_async_db_context() as db:
            columns = [getattr(table, name) for name in kind.columns]
            row = (await db.execute(select(*columns).filter_by(id=resource_id))).one()
            grants = select(AccessGrant.principal_id, AccessGrant.permission).filter_by(
                resource_type=kind.name, resource_id=resource_id
            )
            return row, sorted(map(tuple, (await db.execute(grants)).all()))

    row, grants = asyncio.run(run())
    values = tuple(value['description'] if name == 'meta' else value for name, value in zip(kind.columns, row))
    return values, grants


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
def test_a_failed_grant_write_rolls_the_shared_session_back(isolated, kind):
    async def scenario(session, sessions):
        await _seed(session, kind, 'kept')
        before = await _state(sessions, kind)
        result = await _update(kind, 'kept', [_read('other'), BAD], session)
        return result, before, await _state(sessions, kind), await _usable(session)

    result, before, after, usable = isolated(scenario)
    assert before == ([('kept', 'kept')], [('kept', 'reader')])
    assert (result, after, usable) == (None, before, 'usable')
