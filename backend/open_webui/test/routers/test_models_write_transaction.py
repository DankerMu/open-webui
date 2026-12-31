"""A model row and its grants are written in one transaction on create, update, import and sync (#1107).

The route cases write in the harness database shared with the development server; the fixtures of
``test_models_access_update`` delete every user and model row a case wrote. Their failing grant names the lone
surrogate ``\\ud800`` as principal, which the database cannot bind, so the body goes out as escaped JSON.

The real ``Models.sync_models`` deletes every row its payload omits, so it never runs on the harness database: the
route case replaces it, and the store cases run it on an isolated in-memory engine, with session sharing on and the
harness session factory replaced by one that records each call and raises.
"""

from __future__ import annotations

import asyncio
import json

import pytest
from open_webui.constants import ERROR_MESSAGES
from open_webui.test.ocu_harness import _session_headers, _unique, get_client
from open_webui.test.routers import test_models_access_update
from open_webui.test.routers.test_models_access_update import (
    CREATE,
    IMPORT,
    PUBLIC,
    UPDATE,
    _accepted,
    _column,
    _form,
    _new,
    _read,
    _row,
    _send,
    _stored,
    _sync,
    _synced,
    _user,
)

# Shared fixtures, bound by name so pytest resolves them here; their module owns their definitions.
made = test_models_access_update.made
events = test_models_access_update.events
synced = test_models_access_update.synced

BAD = _read('\ud800')
FAILED = ERROR_MESSAGES.DEFAULT()


def _raw(caller, url, body):
    """Post ``body`` as escaped JSON: httpx's ``json=`` cannot encode a lone surrogate."""
    headers = {**_session_headers(caller.id), 'Content-Type': 'application/json'}
    return get_client().post(url, content=json.dumps(body).encode('ascii'), headers=headers)


def _columns(model_id):
    """The stored name and meta description, read directly, with the stored grants; None without a row."""
    from open_webui.internal.db import get_async_db_context
    from open_webui.models.models import Model
    from sqlalchemy import select

    async def run():
        async with get_async_db_context() as db:
            return (await db.execute(select(Model.name, Model.meta).filter_by(id=model_id))).first()

    row = asyncio.run(run())
    return row and (row.name, row.meta['description'], _stored(model_id)[1])


def _stored_row(made, admin):
    """A row with a non-empty grant, so grants that survive a failed write show the staged delete rolled back."""
    model = _row(made, admin, grants=[_read(admin.id)], meta={'description': 'before'})
    assert _columns(model.id) == (model.id, 'before', [('user', admin.id, 'read')])
    return model.id


def _changed(model_id, grants):
    return {**_form(model_id, None), 'name': 'renamed', 'meta': {'description': 'after'}, 'access_grants': grants}


def test_a_failed_grant_write_on_update_answers_500_and_keeps_the_row(made, events):
    admin = _user(made, 'admin')
    model_id = _stored_row(made, admin)
    before = _columns(model_id)

    response = _raw(admin, UPDATE, _changed(model_id, [*PUBLIC, BAD]))

    assert (response.status_code, response.json(), _columns(model_id), events) == (500, {'detail': FAILED}, before, [])


def test_a_failed_grant_write_on_create_answers_500_and_stores_no_row(made, events):
    admin = _user(made, 'admin')
    model_id = _new(made)

    response = _raw(admin, CREATE, _changed(model_id, [*PUBLIC, BAD]))

    assert (response.status_code, response.json(), _columns(model_id), events) == (500, {'detail': FAILED}, None, [])


@pytest.mark.parametrize('existing', [True, False], ids=['existing-row', 'new-row'])
def test_a_failed_grant_write_on_import_answers_500_and_keeps_the_row(made, events, existing):
    admin = _user(made, 'admin')
    model_id = _stored_row(made, admin) if existing else _new(made)
    before = _columns(model_id)

    response = _raw(admin, IMPORT, {'models': [_changed(model_id, [*PUBLIC, BAD])]})

    assert (response.status_code, response.json(), _columns(model_id), events) == (500, {'detail': FAILED}, before, [])


@pytest.mark.parametrize('path', ['update', 'import-existing'])
def test_a_failed_grant_write_keeps_a_published_agent_on_its_base_and_meta(made, events, path):
    """No wildcard is requested, so no publish rule runs and only the rollback keeps X on its public base."""
    admin = _user(made, 'admin')
    public_llm, private_llm = _row(made, admin, grants=PUBLIC).id, _row(made, _user(made)).id
    agent = _row(made, admin, base=public_llm, grants=PUBLIC, meta={'description': 'before'}).id
    before = (public_llm, (agent, 'before', [('user', '*', 'read')]))
    assert (_column(agent), _columns(agent)) == before
    body = {**_changed(agent, [BAD]), 'base_model_id': private_llm}

    response = _raw(admin, UPDATE, body) if path == 'update' else _raw(admin, IMPORT, {'models': [body]})

    after = (_column(agent), _columns(agent))
    assert (response.status_code, response.json(), events, after) == (500, {'detail': FAILED}, [], before)


def test_a_failed_sync_answers_500_and_publishes_no_event(made, events, monkeypatch):
    from open_webui.routers import models as router

    async def failed(user_id, models, db=None):
        return None

    monkeypatch.setattr(router.Models, 'sync_models', failed)
    response = _sync(_user(made, 'admin'), failed, _synced(_new(made)))

    assert (response.status_code, response.json(), events) == (500, {'detail': FAILED}, [])


def test_valid_writes_store_their_columns_and_grants_together(made, events, synced):
    admin = _user(made, 'admin')
    model_id, imported = _new(made), _new(made)
    mine, public = [_read(admin.id)], [('user', '*', 'read')]

    created = _send(admin, CREATE, {**_changed(model_id, mine), 'meta': {'description': 'before'}})
    assert (created.status_code, created.json()['name']) == (200, 'renamed')
    assert _columns(model_id) == ('renamed', 'before', [('user', admin.id, 'read')])
    updated = _send(admin, UPDATE, {**_changed(model_id, PUBLIC), 'name': 'updated'})
    assert (updated.status_code, updated.json()['name']) == (200, 'updated')
    assert _columns(model_id) == ('updated', 'after', public)
    assert _send(admin, IMPORT, {'models': [_changed(model_id, mine), _changed(imported, PUBLIC)]}).json() is True
    assert _columns(model_id) == ('renamed', 'after', [('user', admin.id, 'read')])
    assert _columns(imported) == ('renamed', 'after', public)
    rows = [_synced(model_id)]
    _accepted(_sync(admin, synced, *rows), synced, events[3:], rows)
    assert events[:3] == [
        ('model.created', {'name': 'renamed'}),
        ('model.updated', {'name': 'updated'}),
        ('model.imported', {'count': 2, 'model_ids': [model_id, imported]}),
    ]


def _selection_table():
    from open_webui.internal.db import engine
    from sqlalchemy import MetaData, Table

    return Table('agent_knowledge_config', MetaData(), autoload_with=engine)


@pytest.fixture
def isolated(monkeypatch):
    """Run ``scenario(session, sessions)`` on an in-memory engine holding models, grants and personal choices.

    Session sharing is on, so the store works in the session it is given; an opened harness session is recorded and
    raises, and the case fails on the record even when the store swallows the error.
    """
    import open_webui.internal.db as db_mod
    from open_webui.models.access_grants import AccessGrant
    from open_webui.models.models import Model
    from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
    from sqlalchemy.pool import StaticPool

    opened = []

    def harness_session():
        opened.append('get_async_db')
        raise AssertionError('the harness session factory was opened')

    monkeypatch.setattr(db_mod, 'DATABASE_ENABLE_SESSION_SHARING', True)
    monkeypatch.setattr(db_mod, 'get_async_db', harness_session)

    def run(scenario):
        async def main():
            engine = create_async_engine('sqlite+aiosqlite://', poolclass=StaticPool)
            try:
                async with engine.begin() as conn:
                    tables = [Model.__table__, AccessGrant.__table__]
                    await conn.run_sync(db_mod.Base.metadata.create_all, tables=tables)
                    await conn.run_sync(_selection_table().create)
                sessions = async_sessionmaker(engine, expire_on_commit=False, autoflush=False)
                async with sessions() as session:
                    return await scenario(session, sessions)
            finally:
                await engine.dispose()

        result = asyncio.run(main())
        assert opened == []
        return result

    return run


async def _seed(session, model_id, principal):
    """Store a row named after its id with one read grant to ``principal``."""
    from open_webui.models.access_grants import AccessGrant
    from open_webui.models.models import Model

    row = {'user_id': 'owner', 'meta': {}, 'params': {}, 'is_active': True, 'created_at': 0, 'updated_at': 0}
    session.add(Model(id=model_id, name=model_id, **row))
    grant = {'resource_type': 'model', 'resource_id': model_id, 'principal_type': 'user', 'permission': 'read'}
    session.add(AccessGrant(id=_unique('grant'), principal_id=principal, created_at=0, **grant))
    await session.commit()


async def _state(sessions):
    """Every row's (id, name) and every grant's (resource id, principal id), read in a fresh session."""
    from open_webui.models.access_grants import AccessGrant
    from open_webui.models.models import Model
    from sqlalchemy import select

    async with sessions() as db:
        rows = (await db.execute(select(Model.id, Model.name))).all()
        grants = (await db.execute(select(AccessGrant.resource_id, AccessGrant.principal_id))).all()
    return sorted(map(tuple, rows)), sorted(map(tuple, grants))


def _payload(model_id, name, principal):
    """A sync payload row with one read grant to ``principal``."""
    from open_webui.models.access_grants import AccessGrantModel
    from open_webui.models.models import ModelModel

    grant = {'id': _unique('grant'), 'resource_type': 'model', 'resource_id': model_id, 'created_at': 0}
    grants = [AccessGrantModel(**grant, principal_type='user', principal_id=principal, permission='read')]
    row = {'user_id': 'owner', 'params': {}, 'meta': {}, 'is_active': True, 'created_at': 0, 'updated_at': 0}
    return ModelModel(id=model_id, name=name, access_grants=grants, **row)


async def _usable(session):
    """'usable' when the session runs a statement, else the name of what it raised."""
    from sqlalchemy import select

    try:
        await session.execute(select(1))
    except Exception as error:  # PendingRollbackError from a session left unrolled; reported for the assertion
        return type(error).__name__
    return 'usable'


def test_a_failed_grant_write_rolls_the_whole_sync_back(isolated):
    from open_webui.models.models import Models

    async def scenario(session, sessions):
        await _seed(session, 'kept', 'reader')
        before = await _state(sessions)
        payload = [_payload('kept', 'renamed', 'other'), _payload('added', 'added', BAD['principal_id'])]
        result = await Models.sync_models('admin', payload, db=session)
        return result, before, await _state(sessions), await _usable(session)

    result, before, after, usable = isolated(scenario)
    assert before == ([('kept', 'kept')], [('kept', 'reader')])
    assert (result, after, usable) == (None, before, 'usable')


def test_a_failed_grant_write_on_update_rolls_the_shared_session_back(isolated):
    from open_webui.models.models import ModelForm, Models

    async def scenario(session, sessions):
        await _seed(session, 'kept', 'reader')
        before = await _state(sessions)
        form = ModelForm(id='kept', name='renamed', meta={}, params={}, access_grants=[_read('other'), BAD])
        result = await Models.update_model_by_id('kept', form, db=session)
        return result, before, await _state(sessions), await _usable(session)

    result, before, after, usable = isolated(scenario)
    assert before == ([('kept', 'kept')], [('kept', 'reader')])
    assert (result, after, usable) == (None, before, 'usable')


def test_an_id_synced_twice_keeps_the_grants_of_its_last_row(isolated):
    from open_webui.models.models import Models

    async def scenario(session, sessions):
        await _seed(session, 'kept', 'reader')
        payload = [_payload('kept', 'first', 'one'), _payload('kept', 'last', 'two')]
        result = await Models.sync_models('admin', payload, db=session)
        return [model.id for model in result], await _state(sessions)

    assert isolated(scenario) == (['kept'], ([('kept', 'last')], [('kept', 'two')]))


def test_a_sync_deletes_an_omitted_row_with_its_grants(isolated):
    from open_webui.models.models import Models

    async def scenario(session, sessions):
        await _seed(session, 'kept', 'reader')
        await _seed(session, 'gone', 'reader')
        before = await _state(sessions)
        result = await Models.sync_models('admin', [_payload('kept', 'kept', 'other')], db=session)
        return before, [model.id for model in result], await _state(sessions)

    before, result, after = isolated(scenario)
    assert before == ([('gone', 'gone'), ('kept', 'kept')], [('gone', 'reader'), ('kept', 'reader')])
    assert (result, after) == (['kept'], ([('kept', 'kept')], [('kept', 'other')]))
