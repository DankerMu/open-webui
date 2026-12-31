"""Self-configured agents must stay closed even when hiding bindings leaves an empty list (#1443)."""

import asyncio
import copy
import json

import pytest
from open_webui.test.ocu_harness import _SelectRecorder, _unique, get_client
from open_webui.test.routers import test_messages_model_access, test_models_access_update
from open_webui.test.routers.test_models_access_update import PUBLIC, _blocked, _post, _row, _send, _user
from open_webui.test.routers.test_resource_write_transaction import _all
from sqlalchemy import event, select
from starlette.requests import Request

world = test_messages_model_access.world
made = test_models_access_update.made
denied = test_models_access_update.denied
READERS = set(
    'kb_exec list_knowledge search_knowledge_files grep_knowledge_files query_knowledge_files '
    'list_knowledge_bases search_knowledge_bases query_knowledge_bases view_knowledge_file '
    'list_chat_files query_chat_files grep_chat_files view_file search_notes view_note replace_note_content'.split()
)
OLD = {'type': 'image', 'id': 'old-image', 'url': 'data:image/png;base64,YQ=='}
FILE = {'type': 'file', 'id': 'old-file', 'url': '/old-url', 'name': 'old-name'}


def _collection(made, user):
    from open_webui.models.knowledge import KnowledgeForm, Knowledges

    form = KnowledgeForm(name=_unique('private'), description='', access_grants=[])
    kb = asyncio.run(Knowledges.insert_new_knowledge(user.id, form))
    made['knowledge'].append(kb.id)
    return {'type': 'collection', 'id': kb.id, 'name': kb.name, 'context': 'full'}


@pytest.fixture
def agent(world, made):
    a = _collection(made, _user(made))
    world['other'] = _collection(made, world['caller'])
    meta = {'knowledgeMode': 'user', 'knowledge': [a, FILE], 'ocuSkills': [], 'description': 'kept'}
    return _row(made, world['caller'], base=world['ids']['convert_allowed'], meta=meta)


def _get(world, path, **params):
    response = get_client().get(path, headers=world['headers'], params=params)
    assert response.status_code == 200
    return response.json()


def _entry(items, row):
    return next(item for item in items if item['id'] == row.id)


@pytest.mark.parametrize('path', ['model', 'list', 'export'])
def test_no_author_binding_in_workspace_responses(world, agent, path, denied):
    from open_webui.models.models import Model

    denied['workspace', 'models_export'] = True
    response = _get(world, '/api/v1/models/' + path, id=agent.id)
    if path != 'model':
        response = _entry(response['items'] if path == 'list' else response, agent)
    assert 'knowledge' not in response['meta']
    assert response['meta']['knowledgeMode'] == 'user' and response['meta']['description'] == 'kept'
    assert _all(select(Model.meta).where(Model.id == agent.id))[0][0]['knowledge'] == agent.meta.knowledge


def test_projection_does_not_exempt_publish(made):
    admin = _user(made, 'admin')
    kb = _collection(made, _user(made))
    meta = {'knowledgeMode': 'user', 'knowledge': [kb]}
    row = _row(made, admin, base=_row(made, admin, grants=PUBLIC).id, meta=meta)
    _blocked(_post(admin, row.id, PUBLIC), row.id, kb['id'], 'knowledge')


@pytest.mark.parametrize('kb_exec', [False, True])
def test_cold_hot_and_refreshed_registry_never_open_all_tools(world, agent, monkeypatch, kb_exec):
    from open_webui import env
    from open_webui.models.config import Config

    get_many = Config.get_many

    async def cached(*keys):
        values = await get_many(*keys)
        return {**values, 'models.base_models_cache': True} if 'models.base_models_cache' in keys else values

    monkeypatch.setattr(Config, 'get_many', staticmethod(cached))
    monkeypatch.setattr(env, 'ENABLE_KB_EXEC', kb_exec)
    for path, refresh in (('/api/models', False), ('/api/v1/models', False), ('/api/models', True)):
        previous = world['app'].state.BASE_MODELS
        item = _entry(_get(world, path, refresh=refresh)['data'], agent)
        assert (previous is world['app'].state.BASE_MODELS) == (path == '/api/v1/models')
        for entry in (item, world['app'].state.MODELS[agent.id]):
            assert 'knowledge' not in entry['info']['meta']
            assert entry['info']['meta']['knowledgeMode'] == 'user'
        payload = {
            'model': agent.id,
            'model_item': {'info': {'meta': {'knowledgeMode': 'bundled'}}},
            'messages': [{'role': 'user', 'content': 'hello'}],
            'session_id': _unique('session'),
        }
        assert _send(world['caller'], '/api/chat/completions', payload).status_code == 200
        sent = world['upstream'].completions[-1]
        names = {tool['function']['name'] for tool in sent['tools']}
        assert 'get_current_timestamp' in names and names.isdisjoint(READERS)
        assert sent['messages'] == payload['messages']


@pytest.fixture
def history(world, agent, request):
    from open_webui.models.chats import ChatForm, Chats
    from open_webui.models.folders import FolderForm, Folders
    from open_webui.models.notes import NoteForm, Notes

    uid = world['caller'].id
    files = {'files': [world['other']]}
    folder = asyncio.run(Folders.insert_new_folder(uid, FolderForm(name='folder', data=files)))
    request.addfinalizer(lambda: asyncio.run(Folders.delete_folder_by_id_and_user_id(folder.id, uid)))
    note = asyncio.run(Notes.insert_new_note(uid, NoteForm(title='private', data=files)))
    request.addfinalizer(lambda: asyncio.run(Notes.delete_note_by_id(note.id)))
    prior = {'id': 'first', 'role': 'user', 'content': 'earlier', 'files': [OLD, FILE]}
    last = {'id': 'next', 'role': 'user', 'content': 'again', 'parentId': 'first'}
    form = ChatForm(
        chat={'history': {'messages': {'first': prior, 'next': last}, 'currentId': 'next'}}, folder_id=folder.id
    )
    meta = {'internal': True, 'type': 'note', 'note_id': note.id}
    chat = asyncio.run(Chats.insert_new_chat(_unique('saved'), uid, form, internal_meta=meta))
    request.addfinalizer(lambda: asyncio.run(Chats.delete_chat_by_id(chat.id)))
    return chat.id


def _payload(world, model, chat_id='', mode='native'):
    from open_webui.utils.middleware import process_chat_payload

    files = [world['other'], FILE] if chat_id else []
    metadata = {
        'model': model,
        'user_id': world['caller'].id,
        'chat_id': chat_id,
        'message_id': None,
        'session_id': 'session',
        'params': {'function_calling': mode},
        'files': files,
        'user_message_id': 'next',
        'user_message': {'files': files},
    }
    request = Request({'type': 'http', 'app': world['app'], 'headers': [], 'state': {'metadata': metadata}})
    messages = [{'role': 'user', 'content': 'again'}]
    form = {'model': model['id'], 'metadata': metadata, 'messages': messages, 'files': files}
    return asyncio.run(process_chat_payload(request, form, world['caller'], metadata, model))


@pytest.mark.parametrize('kb_exec', [False, True])
@pytest.mark.parametrize('mode', ['legacy', 'native'])
def test_stale_entry_selected_by_arena_cannot_replay_or_edit(world, agent, history, monkeypatch, kb_exec, mode):
    from open_webui import env

    monkeypatch.setattr(env, 'ENABLE_KB_EXEC', kb_exec)
    _get(world, '/api/models')
    cached = world['app'].state.MODELS[agent.id]
    cached['info']['meta'].update(
        knowledgeMode='bundled', knowledge=agent.meta.knowledge, capabilities={'file_context': mode == 'legacy'}
    )
    before = copy.deepcopy(cached)
    arena = {'id': 'arena', 'owned_by': 'arena', 'info': {'meta': {'model_ids': [agent.id]}}}
    with _SelectRecorder() as recorder:
        form, metadata, events = _payload(world, arena, history, mode)
    assert cached == before and form['model'] == agent.id
    assert not any('note.data' in sql for sql in recorder.statements)
    assert not metadata['files'] and not metadata.get('folder_knowledge') and not metadata['user_message'].get('files')
    assert not metadata['sources'] and not events
    assert 'knowledge' not in metadata['model']['info']['meta']
    assert metadata['model']['info']['meta']['knowledgeMode'] == 'user'
    assert 'get_current_timestamp' in metadata['tools'] and READERS.isdisjoint(metadata['tools'])
    assert [m['content'] for m in form['messages']] == ['earlier', 'again']


@pytest.mark.parametrize('kb_exec', [False, True])
def test_empty_scope_does_not_expose_discovery_or_replay_direct_images(world, made, monkeypatch, kb_exec):
    from open_webui import env

    monkeypatch.setattr(env, 'ENABLE_KB_EXEC', kb_exec)
    row = _row(made, world['caller'], base=world['ids']['convert_allowed'], meta={'knowledgeMode': 'user'})
    messages = [
        {'role': 'user', 'content': [{'type': 'text', 'text': 'old'}, {'type': 'image_url', 'image_url': OLD}]},
        {'role': 'assistant', 'content': 'reply'},
        {'role': 'user', 'content': 'again'},
    ]
    payload = {'model': row.id, 'messages': messages, 'session_id': _unique('session')}
    assert _send(world['caller'], '/api/chat/completions', payload).status_code == 200
    sent = world['upstream'].completions[-1]
    assert READERS.isdisjoint(tool['function']['name'] for tool in sent['tools'])
    assert 'old' in json.dumps(sent['messages']) and OLD['url'] not in json.dumps(sent['messages'])


def test_cannot_confirm_agent_mode_never_enables_discovery(world, agent):
    from open_webui.internal.db import async_engine

    _get(world, '/api/models')
    cached = world['app'].state.MODELS[agent.id]

    def refuse(_conn, _cursor, sql, *_):
        if 'FROM model ' in ' '.join(sql.split()) + ' ':
            raise RuntimeError('model unavailable')

    event.listen(async_engine.sync_engine, 'before_cursor_execute', refuse)
    try:
        with pytest.raises(RuntimeError, match='model unavailable'):
            _payload(world, cached)
    finally:
        event.remove(async_engine.sync_engine, 'before_cursor_execute', refuse)


@pytest.mark.parametrize('mode', ['bundled', 'USER', 1, None])
def test_other_modes_and_plain_models_keep_attachments_and_empty_discovery(world, made, mode):
    base = _row(made, world['caller'], meta={'knowledgeMode': 'user', 'knowledge': [FILE]})
    meta = {'knowledge': [FILE], **({'knowledgeMode': mode} if mode is not None else {})}
    row = _row(made, world['caller'], base=world['ids']['convert_allowed'], meta=meta)
    assert _get(world, '/api/v1/models/model', id=base.id)['meta']['knowledge'] == [FILE]
    _get(world, '/api/models')
    models = world['app'].state.MODELS
    form, metadata, _ = _payload(world, models[row.id])
    assert FILE['id'] in json.dumps(form['messages']) and 'query_knowledge_files' in metadata['tools']
    _, metadata, _ = _payload(world, models[row.base_model_id])
    assert 'query_knowledge_bases' in metadata['tools']


def test_fanout_keeps_attachments_out_of_personal_provider_context(world, agent, monkeypatch):
    from open_webui import main
    from open_webui.routers import openai

    _get(world, '/api/models')
    sent = []
    original = openai.get_headers_and_cookies

    async def observe(*args, **kwargs):
        if len(args) >= 5 and args[4]:
            sent.append((args[4]['model']['id'], args[4].get('files')))
        return await original(*args, **kwargs)

    monkeypatch.setattr(openai, 'get_headers_and_cookies', observe)
    request = Request({'type': 'http', 'app': world['app'], 'headers': [], 'state': {'internal': True}})
    base = agent.base_model_id
    payload = {
        'model': base,
        'messages': [{'role': 'user', 'content': 'hello'}],
        'session_id': 'session',
        'chat_id': 'temporary:test',
        'message_ids': {agent.id: 'personal', base: 'normal'},
        'files': [{'type': 'filesystem', 'id': 'old-file'}],
    }
    asyncio.run(main.chat_completion(request, payload, world['caller']))
    assert sent == [(agent.id, None), (base, [{'type': 'filesystem', 'id': 'old-file'}])]


def test_bundled_agent_keeps_own_binding_after_personal_cache_hit(world, made):
    meta = {'knowledgeMode': 'bundled', 'knowledge': [FILE]}
    row = _row(made, world['caller'], base=world['ids']['convert_allowed'], meta=meta)
    _get(world, '/api/models')
    cached = world['app'].state.MODELS[row.id]
    cached['info']['meta'] = {'knowledgeMode': 'user'}
    form, metadata, _ = _payload(world, cached)
    assert FILE['id'] in json.dumps(form['messages'])
    assert 'query_knowledge_bases' not in metadata['tools']
    assert cached['info']['meta'] == {'knowledgeMode': 'user'}
