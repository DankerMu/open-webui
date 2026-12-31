import asyncio
import json
from unittest.mock import AsyncMock

import pytest
from open_webui.models.config import Config
from open_webui.test.ocu_harness import _SelectRecorder, _unique, get_client
from open_webui.test.routers import test_messages_model_access, test_models_access_update
from open_webui.test.routers.test_models_access_update import PUBLIC, _blocked, _post, _row, _send, _user
from open_webui.test.routers.test_resource_write_transaction import _all
from open_webui.utils import middleware as mw
from sqlalchemy import select
from starlette.requests import Request

world = test_messages_model_access.world
made, denied = test_models_access_update.made, test_models_access_update.denied
READERS = """edit_image kb_exec list_knowledge search_knowledge_files grep_knowledge_files query_knowledge_files
list_knowledge_bases search_knowledge_bases query_knowledge_bases view_knowledge_file
list_chat_files query_chat_files grep_chat_files view_file search_notes view_note replace_note_content""".split()
PROMPT = {'role': 'user', 'content': 'again'}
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
    a, world['other'] = (_collection(made, user) for user in (_user(made), world['caller']))
    meta = {'knowledgeMode': 'user', 'knowledge': [a, FILE], 'ocuSkills': [], 'description': 'kept'}
    return _row(made, world['caller'], base=world['ids']['convert_allowed'], meta=meta)


def _get(world, path=None, **params):
    response = get_client().get(path or '/api/models', headers=world['headers'], params=params)
    assert response.status_code == 200
    return response.json() if path else world['app'].state.MODELS


def _flags(monkeypatch, values):
    enabled = Config.persistent_enabled_for
    monkeypatch.setattr(Config, 'persistent_enabled_for', lambda key: key not in values and enabled(key))
    monkeypatch.setattr(Config, 'DEFAULTS', {**Config.DEFAULTS, **values})


@pytest.fixture(params=[False, True])
def kb_exec(request, monkeypatch):
    monkeypatch.setattr('open_webui.env.ENABLE_KB_EXEC', request.param)


def _entry(items, row):
    return next(item for item in items if item['id'] == row.id)


@pytest.mark.parametrize('path', ['model', 'list', 'export'])
def test_no_author_binding_in_workspace_responses(world, agent, path, denied):
    from open_webui.models.models import Model

    denied['workspace', 'models_export'] = True
    response = _get(world, '/api/v1/models/' + path, id=agent.id)
    rows = response['items'] if path == 'list' else response
    meta = (response if path == 'model' else _entry(rows, agent))['meta']
    assert 'knowledge' not in meta and meta['knowledgeMode'] == 'user' and meta['description'] == 'kept'
    assert _all(select(Model.meta).where(Model.id == agent.id))[0][0]['knowledge'] == agent.meta.knowledge


def test_projection_does_not_exempt_publish(made):
    admin, kb = _user(made, 'admin'), _collection(made, _user(made))
    meta = {'knowledgeMode': 'user', 'knowledge': [kb]}
    row = _row(made, admin, base=_row(made, admin, grants=PUBLIC).id, meta=meta)
    _blocked(_post(admin, row.id, PUBLIC), row.id, kb['id'], 'knowledge')


def test_cold_hot_and_refreshed_registry_never_open_all_tools(world, agent, monkeypatch, kb_exec):
    _flags(monkeypatch, {'models.base_models_cache': True})
    for path, refresh in (('/api/models', False), ('/api/v1/models', False), ('/api/models', True)):
        previous = world['app'].state.BASE_MODELS
        item = _entry(_get(world, path, refresh=refresh)['data'], agent)
        assert (previous is world['app'].state.BASE_MODELS) == (path == '/api/v1/models')
        for entry in (item, world['app'].state.MODELS[agent.id]):
            assert 'knowledge' not in entry['info']['meta'] and entry['info']['meta']['knowledgeMode'] == 'user'
        forged = {'info': {'meta': {'knowledgeMode': 'bundled'}}}
        payload = dict(model=agent.id, model_item=forged, messages=[PROMPT], session_id='session')
        assert _send(world['caller'], '/api/chat/completions', payload).status_code == 200
        sent = world['upstream'].completions[-1]
        names = {tool['function']['name'] for tool in sent['tools']}
        assert 'get_current_timestamp' in names and names.isdisjoint(READERS) and sent['messages'] == [PROMPT]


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
    call = {'type': 'function_call', 'call_id': 'read', 'name': 'view_file', 'status': 'completed'}
    result = dict(type='function_call_output', call_id='read', output=[dict(type='input_text', text='private-body')])
    reply = {'type': 'message', 'content': [{'type': 'output_text', 'text': 'answer'}]}
    turn = dict(id='turn', role='assistant', parentId='first', output=[call, result, reply], content='old-render')
    turn['sources'] = [{'id': 'old-source', 'document': ['private-body']}]
    last = {'id': 'next', 'role': 'user', 'content': 'again', 'parentId': 'turn'}
    safe = dict(call, call_id='clock', name='get_current_timestamp')
    images = [{'type': 'input_image', 'image_url': OLD['url']}, {'type': 'input_text', 'text': 'safe'}]
    timing = dict(result, call_id='clock', output=images)
    output = [safe, timing, dict(safe, call_id='new', status='queued', approved=True)]
    more = {'id': 'more', 'role': 'assistant', 'parentId': 'next', 'output': output, 'content': 'old-render'}
    current = dict(id='current', parentId='next', role='assistant', content='latest')
    history = {m['id']: m for m in (prior, turn, last, more, current)}
    form = ChatForm(chat={'history': {'messages': history, 'currentId': 'next'}}, folder_id=folder.id)
    meta = {'internal': True, 'type': 'note', 'note_id': note.id}
    chat = asyncio.run(Chats.insert_new_chat(_unique('saved'), uid, form, internal_meta=meta))
    request.addfinalizer(lambda: asyncio.run(Chats.delete_chat_by_id(chat.id)))
    return chat.id


def _payload(world, model, chat_id='', mode='native', resume=False, **features):
    files = [world['other'], FILE] if chat_id else []
    meta = dict(model=model, user_id=world['caller'].id, chat_id=chat_id, message_id=None, session_id='session')
    meta.update(params=dict(function_calling=mode), files=files, user_message_id='next', user_message=dict(files=files))
    world['request'] = Request(dict(type='http', app=world['app'], headers=[], state={'metadata': meta}))
    form = dict(model=model['id'], metadata=meta, messages=[PROMPT.copy()], files=files, features=features)
    meta['assistant_message_id'] = 'more' if resume else None
    return asyncio.run(mw.process_chat_payload(world['request'], form, world['caller'], meta, model))


@pytest.fixture
def snapshots(monkeypatch):
    snapshots = []

    async def pipeline(request, payload, user, models):
        snapshots.append(json.dumps(payload))
        return payload

    async def plugin(form_data, extra_params, filter_type, **kwargs):
        if filter_type in ('inlet', 'outlet'):
            snapshot = [form_data, extra_params['__metadata__'], extra_params['__model__']]
            snapshots.append(json.dumps(snapshot, default=str))
        return form_data, {}

    monkeypatch.setattr(mw, 'ENABLE_PLUGINS', True)
    monkeypatch.setattr(mw, 'get_filter_functions', AsyncMock(return_value=[object()]))
    monkeypatch.setattr(mw, 'process_pipeline_outlet_filter', pipeline)
    monkeypatch.setattr(mw, 'process_pipeline_inlet_filter', pipeline)
    monkeypatch.setattr(mw, 'process_filter_functions', plugin)
    return snapshots


@pytest.mark.parametrize('mode', ['legacy', 'native'])
def test_stale_entry_selected_by_arena_cannot_replay_or_edit(world, agent, history, snapshots, kb_exec, mode):
    cached = _get(world)[agent.id]
    caps = {'file_context': mode == 'legacy'}
    cached['info']['meta'].update(knowledgeMode='bundled', knowledge=agent.meta.knowledge, capabilities=caps)

    before = json.dumps(cached)
    arena = {'id': 'arena', 'owned_by': 'arena', 'info': {'meta': {'model_ids': [agent.id]}}}
    with _SelectRecorder() as recorder:
        form, meta, events = _payload(world, arena, history, mode, resume=True)
    hidden = (world['other']['id'], agent.meta.knowledge[0]['id'], 'old-', OLD['url'], 'private-body')
    for snapshot in snapshots:
        assert all(key not in snapshot for key in hidden) and 'answer' in snapshot and 'safe' in snapshot
    assert len(snapshots) == 2 and json.dumps(cached) == before and form['model'] == agent.id
    assert not any('note.data' in sql for sql in recorder.statements) and not meta['sources'] and not events
    assert not meta['files'] and not meta.get('folder_knowledge') and not meta['user_message'].get('files')
    projected = meta['model']['info']['meta']
    assert 'knowledge' not in projected and projected['knowledgeMode'] == 'user'
    assert 'get_current_timestamp' in meta['tools'] and meta['tools'].keys().isdisjoint(READERS)
    assert [m['content'] for m in form['messages'] if m['role'] == 'user'] == ['earlier', 'again']
    assert not asyncio.run(mw.drain_approved_tool_calls(world['request'], form, world['caller'], meta['model'], meta))
    replay = json.dumps(form['messages'])
    assert 'safe' in replay and 'answer' in replay and 'new' in replay
    assert all(k not in replay for k in ('private-body', OLD['url'], 'old-render', 'view_file'))


def test_empty_scope_does_not_expose_discovery_or_replay_direct_images(world, made, kb_exec):
    row = _row(made, world['caller'], base=world['ids']['convert_allowed'], meta={'knowledgeMode': 'user'})
    call = dict(id='note', function=dict(name='view_note', arguments='{}'))
    old = dict(role='user', content=[dict(type='text', text='old'), dict(type='image_url', image_url=OLD)])
    result = dict(role='tool', tool_call_id='note', content='private-body')
    messages = [old, dict(role='assistant', content='reply', tool_calls=[call]), result, PROMPT]
    payload = {'model': row.id, 'messages': messages, 'session_id': _unique('session')}
    assert _send(world['caller'], '/api/chat/completions', payload).status_code == 200
    sent = world['upstream'].completions[-1]
    assert {tool['function']['name'] for tool in sent['tools']}.isdisjoint(READERS)
    text = json.dumps(sent['messages'])
    assert 'old' in text and 'reply' in text and all(k not in text for k in (OLD['url'], 'private-body', 'view_note'))


def test_cannot_confirm_agent_mode_never_enables_discovery(world, agent):
    cached = _get(world)[agent.id]

    def refuse(_conn, _cursor, sql, *_):
        if 'FROM model ' in ' '.join(sql.split()) + ' ':
            raise RuntimeError('model unavailable')

    recorder = _SelectRecorder()
    recorder._record = refuse
    with recorder, pytest.raises(RuntimeError, match='model unavailable'):
        _payload(world, cached)


@pytest.mark.parametrize('mode', ['bundled', 'USER', 1, None])
def test_other_modes_and_plain_models_keep_attachments_and_empty_discovery(world, made, mode):
    base = _row(made, world['caller'], meta={'knowledgeMode': 'user', 'knowledge': [FILE]})
    meta = {'knowledge': [FILE], **({'knowledgeMode': mode} if mode is not None else {})}
    row = _row(made, world['caller'], base=world['ids']['convert_allowed'], meta=meta)
    assert _get(world, '/api/v1/models/model', id=base.id)['meta']['knowledge'] == [FILE]
    models = _get(world)
    form, meta, _ = _payload(world, models[row.id])
    assert FILE['id'] in json.dumps(form['messages']) and 'query_knowledge_files' in meta['tools']
    _, meta, _ = _payload(world, models[row.base_model_id])
    assert 'query_knowledge_bases' in meta['tools']


def test_fanout_keeps_attachments_out_of_personal_provider_context(world, agent, monkeypatch):
    from open_webui import main
    from open_webui.routers import openai

    observe = AsyncMock(wraps=openai.get_headers_and_cookies)
    monkeypatch.setattr(openai, 'get_headers_and_cookies', observe)
    request = Request({'type': 'http', 'app': world['app'], 'headers': [], 'state': {'internal': True}})
    base = agent.base_model_id
    payload = dict(model=base, messages=[PROMPT.copy()], session_id='session', chat_id='temporary:test')
    payload.update(message_ids={agent.id: 'personal', base: 'normal'}, files=[{'type': 'filesystem', 'id': 'old-file'}])
    asyncio.run(main.chat_completion(request, payload, world['caller']))
    sent = [(a[4]['model']['id'], a[4].get('files')) for a, _ in observe.await_args_list if len(a) >= 5 and a[4]]
    assert sent == [(agent.id, None), (base, [{'type': 'filesystem', 'id': 'old-file'}])]


def test_bundled_agent_keeps_own_binding_after_personal_cache_hit(world, made):
    meta = dict(knowledgeMode='bundled', knowledge=[FILE])
    row = _row(made, world['caller'], base=world['ids']['convert_allowed'], meta=meta)
    cached = _get(world)[row.id]
    cached['info']['meta'] = {'knowledgeMode': 'user'}
    form, meta, _ = _payload(world, cached)
    assert FILE['id'] in json.dumps(form['messages']) and 'query_knowledge_bases' not in meta['tools']
    assert cached['info']['meta'] == {'knowledgeMode': 'user'}


@pytest.mark.parametrize('invalid', ['missing', 'nested'])
def test_unresolved_arena_is_rejected_before_assembly(world, agent, invalid, monkeypatch, kb_exec):
    arena = {'id': 'nested', 'owned_by': 'arena', 'info': {'meta': {'model_ids': [invalid, agent.id]}}}
    _get(world)['nested'] = arena
    monkeypatch.setattr(mw.random, 'choice', lambda values: values[0])
    with pytest.raises(ValueError, match='arena'):
        _payload(world, arena)
    assert not world['upstream'].completions


@pytest.mark.parametrize('mode', ['legacy', 'native'])
def test_image_generation_without_historical_edit(world, made, agent, history, denied, mode, monkeypatch, snapshots):
    denied['features', 'image_generation'] = True
    flags = {'image_generation.enable': True, 'images.edit.enable': True, 'image_generation.prompt.enable': False}
    _flags(monkeypatch, flags)
    monkeypatch.setattr(mw, 'image_edits', AsyncMock(return_value=[]))
    monkeypatch.setattr(mw, 'image_generations', AsyncMock(return_value=[]))
    bundled = _row(made, world['caller'], base=agent.base_model_id)
    models = _get(world)
    for row in [agent.id, bundled.id]:
        form, meta, _ = _payload(world, models[row], history, mode, image_generation=True)
        assert ('private-body' in json.dumps(form['messages'])) == (row == bundled.id)
        stored = asyncio.run(mw.Chats.get_messages_map_by_chat_id(history))
        snapshots.clear()
        meta['message_id'] = 'current'
        ctx = dict(metadata=meta, model=meta['model'], request=world['request'], user=world['caller'])
        asyncio.run(mw.outlet_filter_handler(ctx))
        assert asyncio.run(mw.Chats.get_messages_map_by_chat_id(history)) == stored and len(snapshots) == 2
        for snapshot in snapshots:
            assert all(text in snapshot for text in ('earlier', 'answer', 'latest', 'again'))
            assert all((key in snapshot) == (row == bundled.id) for key in ('old-source', 'old-render', 'private-body'))
        if mode == 'native':
            assert 'generate_image' in meta['tools'] and ('edit_image' in meta['tools']) == (row != agent.id)
        else:
            assert mw.image_generations.await_count == 1 and mw.image_edits.await_count == int(row != agent.id)


@pytest.mark.parametrize('source', ['docs', 'collection_names', None])
def test_only_fresh_web_results_reach_retrieval(world, agent, source, monkeypatch, denied):
    denied['features', 'web_search'] = True
    _flags(monkeypatch, {'web.search.enable': bool(source)})
    monkeypatch.setattr(world['app'].state, 'RERANKING_FUNCTION', None, raising=False)
    monkeypatch.setattr(mw, 'process_web_search', AsyncMock(return_value={'filenames': ['url'], source: ['fresh']}))
    monkeypatch.setattr(mw, 'generate_queries', AsyncMock(return_value=dict(choices=[dict(message=dict(content='q'))])))
    sources = [{'source': {'name': 'url'}, 'document': ['real-result'], 'metadata': [{}]}]
    monkeypatch.setattr(mw, 'get_sources_from_items', AsyncMock(return_value=sources))

    async def inject(request, payload, *args):
        payload.setdefault('files', []).append({'type': 'web_search', 'docs': ['fake']})
        return payload

    monkeypatch.setattr(mw, 'process_pipeline_inlet_filter', inject)
    world['other'] = {'type': 'web_search', 'docs': ['forged']}
    form, meta, events = _payload(world, _get(world)[agent.id], 'temporary:chat', 'legacy', web_search=True)
    assert mw.process_web_search.await_count == mw.get_sources_from_items.await_count == int(bool(source))
    if source:
        items = mw.get_sources_from_items.await_args.kwargs['items']
        assert len(items) == 1 and (items[0].get('docs') == ['fresh'] or items[0].get('collection_name') == 'fresh')
        assert 'real-result' in json.dumps(form['messages']) and events == [{'sources': sources}]
    else:
        assert not events and not meta['files']
