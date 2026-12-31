"""Personal selections follow the agent's identity and its model transaction (#1445)."""

from asyncio import run
from operator import itemgetter

import pytest
from open_webui.internal.db import engine
from open_webui.models.files import Files
from open_webui.models.models import Model, ModelForm, Models
from open_webui.test.routers import test_agent_file_access
from open_webui.test.routers import test_models_access_update as routes
from open_webui.test.routers import test_models_write_transaction as writes
from sqlalchemy import select, text, update

made, isolated, uploaded_file = routes.made, writes.isolated, test_agent_file_access.uploaded_file
DELETE = '/api/v1/models/model/delete'


def _rows(agent_ids, users, file_id):
    return [
        dict(user_id=user, agent_id=agent, knowledge=[{'type': 'file', 'id': file_id}], updated_at=i)
        for agent in agent_ids
        for i, user in enumerate(users, start=1)
    ]


@pytest.fixture
def choices(made, uploaded_file):
    admin, reader = routes._user(made, 'admin'), routes._user(made)
    original = uploaded_file(admin)
    target, other = [routes._row(made, admin, base='llm', meta={'knowledgeMode': 'user'}).id for _ in range(2)]
    table = writes._selection_table()
    rows = _rows([target, other], [admin.id, reader.id], original.id)
    where = table.c.agent_id.in_([target, other])

    def check(remaining):
        with engine.connect() as conn:
            actual = conn.execute(select(table).where(where)).mappings().all()
        expected = [row for row in rows if row['agent_id'] == other or remaining]
        order = itemgetter('agent_id', 'user_id')
        assert sorted(actual, key=order) == sorted(expected, key=order)
        assert run(Files.get_file_by_id(original.id)) == original

    with engine.begin() as conn:
        conn.execute(table.insert(), rows)
    try:
        yield admin, reader, target, check
    finally:
        with engine.begin() as conn:
            conn.execute(table.delete().where(where))


def test_single_delete_and_import_recreation_start_without_prior_choices(choices):
    admin, reader, target, check = choices
    assert routes._send(reader, DELETE, {'id': target}).status_code == 401
    check(True)
    assert routes._send(admin, DELETE, {'id': target}).json() is True
    assert routes._stored(target) is None
    check(False)
    assert routes._import(admin, routes._form(target, 'another')).json() is True
    assert routes._stored(target) == ('another', [])
    check(False)
    assert routes._send(admin, DELETE, {'id': target}).json() is True


@pytest.mark.parametrize('entry', ['import', 'update'])
def test_edits_keep_every_choice_until_conversion_to_an_llm(choices, entry):
    admin, reader, target, check = choices
    assert routes._send(reader, routes.UPDATE, routes._form(target, '')).status_code == 400
    check(True)
    for active in (False, True):
        assert routes._send(admin, routes.TOGGLE, id=target).json()['is_active'] is active
        check(True)
    for mode, base in [('bundled', 'other'), ('user', 'llm'), ('user', None)]:
        body = {**routes._form(target, base), 'meta': {'knowledgeMode': mode}, 'user_id': reader.id}
        if entry == 'import':
            assert routes._import(admin, body).json() is True
        else:
            assert routes._send(admin, routes.UPDATE, body).status_code == 200
        assert routes._stored(target) == (base, [])
        check(base is not None)


async def _seed_agents(session):
    for model_id in ('a', 'b'):
        await writes._seed(session, model_id, 'reader')
    # Existing agents without generation metadata.
    await session.execute(update(Model).values(base_model_id='llm'))
    await session.execute(writes._selection_table().insert(), _rows(['a', 'b'], ['one', 'two'], 'file'))
    await session.commit()


async def _stored_choices(sessions):
    async with sessions() as reader:
        table = writes._selection_table()
        rows = await reader.execute(select(table).order_by(table.c.agent_id, table.c.user_id))
        return rows.mappings().all()


def test_missing_single_id_cannot_request_deletion_of_all_agents(isolated):
    async def scenario(session, sessions):
        await _seed_agents(session)
        before = await _snapshot(sessions)
        assert await Models.delete_model_by_id(None, db=session) is False
        assert await _snapshot(sessions) == before

    isolated(scenario)


def test_delete_all_drops_models_grants_and_choices_together(isolated):
    async def scenario(session, sessions):
        await _seed_agents(session)
        assert await Models.delete_all_models(db=session)
        assert await writes._state(sessions) == ([], [])
        assert await _stored_choices(sessions) == []
        assert await Models.delete_all_models(db=session)

    isolated(scenario)


@pytest.mark.parametrize('change', ['omit', 'owner', 'kind', 'empty'])
def test_sync_uses_original_owner_and_final_kind_and_removes_omitted_choices(isolated, change):
    async def scenario(session, sessions):
        await _seed_agents(session)
        if change == 'owner':
            await session.execute(update(Model).filter_by(id='b').values(user_id='previous'))
            await session.commit()
        a, b = [writes._payload(key, key, 'reader') for key in ('a', 'b')]
        agent = {'base_model_id': 'other'}
        batch = [a, a.model_copy(update=agent)]
        if change == 'owner':
            batch.append(b.model_copy(update=agent))
        elif change == 'kind':
            batch.extend([b.model_copy(update=agent), b])
        elif change == 'empty':
            batch = []
        result = await Models.sync_models('owner', batch, db=session)
        assert {model.id for model in result} == {model.id for model in batch}
        expected = _rows(['a'], ['one', 'two'], 'file') if batch else []
        assert await _stored_choices(sessions) == expected

    isolated(scenario)


async def _snapshot(sessions):
    async with sessions() as reader:
        models = (await reader.execute(select(Model.__table__).order_by(Model.id))).all()
    return models, await writes._state(sessions), await _stored_choices(sessions)


@pytest.mark.parametrize('operation', ['single', 'all', 'update', 'owner', 'omit'])
def test_failure_rolls_back_identity_grants_and_choices(isolated, operation):
    async def scenario(session, sessions):
        await _seed_agents(session)
        before = await _snapshot(sessions)
        table = 'model' if operation in ('single', 'all') else 'agent_knowledge_config'
        trigger = f"CREATE TRIGGER fail AFTER DELETE ON {table} BEGIN SELECT RAISE(ABORT,'fail'); END"
        await session.execute(text(trigger))
        await session.commit()
        if operation == 'single':
            assert await Models.delete_model_by_id('a', db=session) is False
        elif operation == 'all':
            assert await Models.delete_all_models(db=session) is False
        elif operation == 'update':
            form = ModelForm(**routes._form('a', None, access_grants=[]))
            assert await Models.update_model_by_id('a', form, db=session) is None
        else:
            batch = [writes._payload(key, key, 'other').model_copy(update={'base_model_id': 'llm'}) for key in 'ab']
            if operation == 'omit':
                assert await Models.sync_models('owner', batch[:1], db=session) is None
            else:
                assert await Models.sync_models('replacement', batch, db=session) is None
        assert not session.in_transaction()
        assert await _snapshot(sessions) == before

    isolated(scenario)
