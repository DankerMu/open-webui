"""A personal agent lends no file rights through stale attachments or personal choices (#1442)."""

import asyncio
from uuid import uuid4

import pytest
from open_webui.constants import ERROR_MESSAGES
from open_webui.test.ocu_harness import _session_headers, get_client
from open_webui.test.routers import test_models_access_update
from open_webui.test.routers.test_models_access_update import PUBLIC, _read, _row, _stored, _user
from sqlalchemy import MetaData, Table, update

made = test_models_access_update.made


@pytest.fixture
def uploaded_file(made):
    from open_webui.models.files import FileForm, Files

    created = []

    def insert(owner):
        file_id = str(uuid4())
        form = FileForm(id=file_id, filename='private.txt', path=file_id, data={'content': f'private {file_id}'})
        file = asyncio.run(Files.insert_new_file(owner.id, form))
        assert file
        created.append(file.id)
        return file

    yield insert
    for file_id in created:
        assert asyncio.run(Files.delete_file_by_id(file_id))


def _file_item(file):
    return {'type': 'file', 'id': file.id}


def _stale_agent(made, owner, grants, *files):
    """Seed stored legacy metadata independently of any cleaning done by current model writers."""
    from open_webui.internal.db import engine
    from open_webui.models.models import Model

    agent = _row(made, owner, base=_row(made, owner).id, grants=grants)
    meta = {'knowledgeMode': 'user', 'knowledge': [_file_item(file) for file in files]}
    with engine.begin() as conn:
        conn.execute(update(Model).where(Model.id == agent.id).values(meta=meta))
    return agent


def _rights(user, file):
    from open_webui.utils.access_control.files import has_access_to_file

    async def read_write():
        return await has_access_to_file(file.id, 'read', user), await has_access_to_file(file.id, 'write', user)

    return asyncio.run(read_write())


def _content(user, file):
    return get_client().get(f'/api/v1/files/{file.id}/data/content', headers=_session_headers(user.id))


def _assert_hidden(user, file):
    response = _content(user, file)
    assert (response.status_code, response.json()) == (404, {'detail': ERROR_MESSAGES.NOT_FOUND})
    assert _rights(user, file) == (False, False)


@pytest.mark.parametrize('share', ['user', 'group', 'public'])
def test_personal_agent_sharing_does_not_expose_any_stale_attachment(made, uploaded_file, share):
    from open_webui.models.files import Files

    owner, reader = _user(made), _user(made, publisher=share == 'group')
    files = [uploaded_file(owner), uploaded_file(owner)]
    if share == 'group':
        grant = {**_read(made['groups'][0]), 'principal_type': 'group'}
    else:
        grant = _read(reader.id if share == 'user' else '*')
    grants = [grant, {**grant, 'permission': 'write'}]
    agent = _stale_agent(made, owner, grants, *files)
    before = _stored(agent.id)
    for file in files:
        _assert_hidden(reader, file)
        assert _content(owner, file).json() == file.data
        assert asyncio.run(Files.get_file_by_id(file.id)) == file
    assert _stored(agent.id) == before

    # The same grants still work for direct, bundled attachments owned by the agent's author.
    _row(made, owner, base=agent.base_model_id, grants=grants, meta={'knowledge': [_file_item(files[0])]})
    assert _rights(reader, files[0]) == (True, True)
    _assert_hidden(reader, files[1])


def test_owning_the_personal_agent_does_not_grant_access_to_another_owners_file(made, uploaded_file):
    owner = _user(made)
    file = uploaded_file(_user(made))
    _stale_agent(made, owner, [], file)
    path = f'/api/v1/files/{file.id}'
    assert get_client().get(path).status_code == 401
    assert get_client().get(path, headers=_session_headers(owner.id)).status_code == 404
    _assert_hidden(owner, file)


def test_personal_agent_write_grant_cannot_modify_its_authors_file(made, uploaded_file):
    owner, writer = _user(made), _user(made)
    file = uploaded_file(owner)
    _stale_agent(made, owner, [{**_read(writer.id), 'permission': 'write'}], file)
    assert _rights(writer, file) == (False, False)
    response = get_client().post(
        f'/api/v1/files/{file.id}/data/content/update', headers=_session_headers(writer.id), json={'content': 'changed'}
    )
    assert response.status_code == 404
    assert _content(owner, file).json() == file.data


def test_only_the_independent_bundled_grant_survives_until_revoked(made, uploaded_file):
    from open_webui.models.access_grants import AccessGrants
    from open_webui.models.models import Models
    from open_webui.utils.access_control.files import has_access_to_file

    owner, allowed, denied = _user(made), _user(made), _user(made)
    file = uploaded_file(owner)
    agent = _stale_agent(made, owner, PUBLIC, file)
    bundled = _row(
        made, owner, base=agent.base_model_id, grants=[_read(allowed.id)], meta={'knowledge': [_file_item(file)]}
    )

    async def concurrent_reads():
        return await asyncio.gather(*(has_access_to_file(file.id, 'read', user) for user in (allowed, denied)))

    assert asyncio.run(concurrent_reads()) == [True, False]
    assert asyncio.run(Models.get_model_owners_attaching_file(file.id)) == {bundled.id: owner.id}
    assert _content(allowed, file).json() == file.data
    _assert_hidden(denied, file)
    asyncio.run(AccessGrants.set_access_grants('model', bundled.id, []))
    _assert_hidden(allowed, file)


def test_personal_choice_grants_neither_the_chooser_nor_other_users_access(made, uploaded_file):
    from open_webui.internal.db import engine

    owner, chooser, reader = _user(made), _user(made), _user(made)
    file = uploaded_file(_user(made))
    agent = _stale_agent(made, owner, PUBLIC)
    selections = Table('agent_knowledge_config', MetaData(), autoload_with=engine)
    with engine.begin() as conn:
        conn.execute(
            selections.insert().values(
                user_id=chooser.id, agent_id=agent.id, knowledge=[_file_item(file)], updated_at=1
            )
        )
    try:
        for user in (owner, chooser, reader):
            _assert_hidden(user, file)
    finally:
        with engine.begin() as conn:
            conn.execute(selections.delete().where(selections.c.agent_id == agent.id))


@pytest.mark.parametrize(
    'mode', [{}, *({'knowledgeMode': value} for value in ('bundled', 'USER', 'user ', None, ['user']))]
)
def test_bundled_or_unrecognized_mode_shares_only_direct_files_without_lending_write_access(made, uploaded_file, mode):
    owner, reader = _user(made), _user(made)
    direct, unrelated = uploaded_file(_user(made)), uploaded_file(owner)
    knowledge = [
        None,
        {'type': 'collection', 'id': unrelated.id},
        {'type': 'note', 'id': unrelated.id},
        _file_item(direct),
    ]
    grants = [_read(reader.id), {**_read(reader.id), 'permission': 'write'}]
    llm = _row(made, owner, grants=grants, meta={'knowledge': [_file_item(unrelated)]})
    _row(made, owner, base=llm.id, grants=grants, meta={**mode, 'knowledge': knowledge})
    assert _rights(reader, direct) == (True, False)
    assert _content(reader, direct).json() == direct.data
    _assert_hidden(reader, unrelated)
