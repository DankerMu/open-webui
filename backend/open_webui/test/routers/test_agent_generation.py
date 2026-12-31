"""Identity belongs to the stored agent, never to an editable definition (#1444)."""

from asyncio import run
from types import SimpleNamespace
from uuid import UUID

import pytest
from open_webui.models import models
from open_webui.models.models import Model, ModelForm, ModelModel, Models
from open_webui.test.ocu_harness import _session_headers, get_client
from open_webui.test.routers import test_models_access_update as routes
from open_webui.test.routers import test_models_agent_hidden
from open_webui.test.routers import test_models_write_transaction as writes
from open_webui.test.routers.test_models_default_metadata import _read_entries
from sqlalchemy import select, update

made, isolated, listed = routes.made, writes.isolated, test_models_agent_hidden.listed
KEY = '_agent_generation'
FORGED = '00000000000040008000000000000000'


def _meta(model_id):
    return run(Models.get_model_meta_by_id(model_id))[0]


def _agent(model_id, generation=FORGED, base='llm'):
    return {**routes._form(model_id, base), 'meta': {KEY: generation, 'description': 'kept'}, 'user_id': 'spoof'}


def test_recreate_in_same_second_rejects_replayed_generation(made, monkeypatch):
    admin, model_id = routes._user(made, 'admin'), routes._new(made)
    monkeypatch.setattr(models, 'time', SimpleNamespace(time=lambda: 100))
    previous = FORGED
    for attempt in range(2):
        if attempt:
            assert routes._send(admin, '/api/v1/models/model/delete', {'id': model_id}).json() is True
        response = routes._send(admin, routes.CREATE, _agent(model_id, previous))
        assert response.status_code == 200
        row = response.json()
        assert (row['user_id'], row['created_at']) == (admin.id, 100)
        current = _meta(model_id)[KEY]
        assert UUID(current).version == 4 and current != previous and KEY not in row['meta']
        previous = current


def test_edits_preserve_the_agent_until_it_becomes_an_llm(made):
    admin, other = routes._user(made, 'admin'), routes._user(made)
    model_id = routes._row(made, admin, base='llm', meta={KEY: FORGED}).id
    before = _meta(model_id)[KEY]
    assert routes._send(other, routes.UPDATE, _agent(model_id, None)).status_code == 400
    assert _meta(model_id)[KEY] == before
    for mode in ('user', 'bundled', 'user'):
        body = _agent(model_id, {'invalid': True}, base='another')
        body['meta']['knowledgeMode'] = mode
        updated = routes._send(admin, routes.UPDATE, body)
        assert updated.status_code == 200 and KEY not in updated.json()['meta']
        assert _meta(model_id)[KEY] == before and _meta(model_id)['knowledgeMode'] == mode
    for active in (False, True):
        assert routes._send(admin, routes.TOGGLE, id=model_id).json()['is_active'] is active
        assert _meta(model_id)[KEY] == before
    assert routes._send(admin, routes.UPDATE, _agent(model_id, before, '')).status_code == 200
    assert KEY not in _meta(model_id)
    assert routes._send(admin, routes.UPDATE, _agent(model_id, before)).status_code == 200
    assert _meta(model_id)[KEY] != before


def test_import_ignores_copied_identity_on_insert_and_replace(made):
    admin = routes._user(made, 'admin')
    source, target = routes._new(made), routes._new(made)
    assert routes._import(admin, _agent(source)).json() is True
    original = _meta(source)[KEY]
    assert routes._import(admin, _agent(source, None), _agent(target, original)).json() is True
    assert _meta(source)[KEY] == original and _meta(target)[KEY] not in (original, FORGED)
    assert _meta(target)['description'] == 'kept'
    for path in ('model', 'list', 'export'):
        params = {'id': source, 'query': source}
        response = get_client().get('/api/v1/models/' + path, headers=_session_headers(admin.id), params=params)
        assert response.status_code == 200 and source in response.text and KEY not in response.text


def test_chat_registry_and_listing_do_not_inherit_a_forged_generation(listed, made, monkeypatch):
    for entries in _read_entries(listed, made, monkeypatch, '/api/models', {KEY: FORGED}, {KEY: 'fake'}):
        assert all(KEY not in meta for meta in entries.values())


async def _snapshot(sessions):
    async with sessions() as reader:
        return (await reader.execute(select(Model.user_id, Model.meta).filter_by(id='a'))).one()


def test_sync_uses_the_stored_owner_and_final_kind_and_rolls_back_together(isolated):
    async def scenario(session, sessions):
        agent = ModelModel(**_agent('a'), created_at=0, updated_at=0, is_active=True)
        llm = agent.model_copy(update={'base_model_id': None})
        previous = None
        for owner, batch in [('first', [agent]), ('first', [llm, agent]), ('second', [agent])]:
            result = await Models.sync_models(owner, batch, db=session)
            assert len(result) == 1 and KEY not in result[0].meta.model_dump()
            stored_owner, meta = await _snapshot(sessions)
            assert stored_owner == owner and meta[KEY] != FORGED
            if len(batch) == 2:
                assert meta[KEY] == previous
            elif owner == 'second':
                assert meta[KEY] != previous
            previous = meta[KEY]
        before = await _snapshot(sessions)
        bad = writes._payload('bad', 'bad', writes.BAD['principal_id'])
        assert await Models.sync_models('third', [agent, bad], db=session) is None
        assert await _snapshot(sessions) == before
        assert await Models.sync_models('second', [llm], db=session)
        assert KEY not in (await _snapshot(sessions)).meta
        assert await Models.sync_models('second', [agent], db=session)
        assert (await _snapshot(sessions)).meta[KEY] != previous

    isolated(scenario)


def test_existing_agent_without_a_generation_keeps_its_initial_identity(isolated):
    async def scenario(session, sessions):
        await writes._seed(session, 'a', 'reader')
        await session.execute(update(Model).values(base_model_id='llm'))
        await session.commit()
        for _ in range(2):
            assert await Models.get_model_by_id('a', db=session)
            assert KEY not in (await _snapshot(sessions)).meta
        form = ModelForm(**_agent('a'))
        assert await Models.update_model_by_id('a', form, db=session)
        assert (await _snapshot(sessions)).meta[KEY] == 'initial:a'
        item = ModelModel(**_agent('a'), created_at=1, updated_at=2, is_active=True)
        assert await Models.sync_models('owner', [item], db=session)
        assert (await _snapshot(sessions)).meta[KEY] == 'initial:a'

    isolated(scenario)


@pytest.mark.parametrize('operation', ['read', 'update', 'sync'])
def test_a_stale_session_cannot_restore_the_previous_generation(isolated, operation):
    async def scenario(session, sessions):
        await writes._seed(session, 'a', 'reader')
        old = {KEY: FORGED, 'knowledge': [{'data': {'content': 'extracted'}}]}
        await session.execute(update(Model).values(base_model_id='llm', meta=old))
        await session.commit()
        stale = await session.get(Model, 'a')
        current = '00000000000040008000000000000001'
        async with sessions() as writer:
            await writer.execute(update(Model).values(meta={KEY: current}, user_id='replacement'))
            await writer.commit()
        assert stale.meta == old
        if operation == 'read':
            assert await Models.get_model_by_id('a', db=session)
        elif operation == 'update':
            assert await Models.update_model_by_id('a', ModelForm(**_agent('a')), db=session)
        else:
            payload = ModelModel(**_agent('a'), created_at=0, updated_at=0, is_active=True)
            assert await Models.sync_models('replacement', [payload], db=session)
        assert (await _snapshot(sessions)).meta[KEY] == current

    isolated(scenario)


def test_a_vanished_model_leaves_no_grants_for_a_later_recreation(isolated):
    async def scenario(session, sessions):
        form = ModelForm(**_agent('a'), access_grants=routes.PUBLIC)
        assert await Models.update_model_by_id('a', form, db=session) is None
        assert await writes._state(sessions) == ([], [])

    isolated(scenario)


def test_read_cleanup_preserves_the_private_generation_only_in_storage(isolated):
    async def scenario(session, sessions):
        await writes._seed(session, 'a', 'reader')
        meta = {KEY: FORGED, 'knowledge': [{'data': {'content': 'extracted', 'kept': 1}}]}
        await session.execute(update(Model).values(base_model_id='llm', meta=meta))
        await session.commit()
        row = await Models.get_model_by_id('a', db=session)
        assert (await _snapshot(sessions)).meta == {KEY: FORGED, 'knowledge': [{'data': {'kept': 1}}]}
        assert KEY not in row.meta.model_dump()

    isolated(scenario)
