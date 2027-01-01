import json
from asyncio import gather, run
from unittest.mock import AsyncMock

import pytest
from open_webui import env
from open_webui.internal.db import engine
from open_webui.models import chats, folders, knowledge, notes
from open_webui.models.access_grants import AccessGrants
from open_webui.models.config import Config
from open_webui.models.files import File, FileForm, Files
from open_webui.models.models import Model
from open_webui.test.ocu_harness import _SelectRecorder, _unique, get_client
from open_webui.test.routers import test_agents, test_messages_model_access, test_models_access_update
from open_webui.test.routers.test_models_access_update import PUBLIC, _blocked, _post, _row, _send, _user
from open_webui.utils import middleware as mw
from sqlalchemy import delete, update
from starlette.requests import Request

world, made, denied = test_messages_model_access.world, test_models_access_update.made, test_models_access_update.denied
selection = test_agents.selection
READERS = """edit_image kb_exec list_knowledge search_knowledge_files grep_knowledge_files query_knowledge_files
list_knowledge_bases search_knowledge_bases query_knowledge_bases view_knowledge_file
list_chat_files query_chat_files grep_chat_files view_file search_notes view_note replace_note_content""".split()
NOTE_READERS = {name for name in READERS if 'note' in name}
PROMPT = {'role': 'user', 'content': 'again'}
OLD = {'type': 'image', 'id': 'old-image', 'url': 'data:image/png;base64,YQ=='}
FILE = {'type': 'file', 'id': 'old-file', 'url': '/old-url', 'name': 'old-name'}


def _collection(made, user):
    form = knowledge.KnowledgeForm(name=_unique('private'), description='', access_grants=[])
    kb = run(knowledge.Knowledges.insert_new_knowledge(user.id, form))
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
    denied['workspace', 'models_export'] = True
    response = _get(world, '/api/v1/models/' + path, id=agent.id)
    meta = (response if path == 'model' else _entry(response['items'] if path == 'list' else response, agent))['meta']
    assert 'knowledge' not in meta and meta['knowledgeMode'] == 'user' and meta['description'] == 'kept'
    assert run(mw.Models.get_model_meta_by_id(agent.id))[0]['knowledge'] == agent.meta.knowledge


def test_projection_does_not_exempt_publish(made):
    admin, kb = _user(made, 'admin'), _collection(made, _user(made))
    row = _row(made, admin, base=_row(made, admin, grants=PUBLIC).id, meta=dict(knowledgeMode='user', knowledge=[kb]))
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
def history(world, agent, request, denied):
    denied['features', 'image_generation'] = True
    uid, files = world['caller'].id, {'files': [world['other']]}
    folder = run(folders.Folders.insert_new_folder(uid, folders.FolderForm(name='folder', data=files)))
    request.addfinalizer(lambda: run(folders.Folders.delete_folder_by_id_and_user_id(folder.id, uid)))
    note = run(notes.Notes.insert_new_note(uid, notes.NoteForm(title='private', data=files)))
    request.addfinalizer(lambda: run(notes.Notes.delete_note_by_id(note.id)))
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
    form = chats.ChatForm(chat={'history': {'messages': history, 'currentId': 'next'}}, folder_id=folder.id)
    meta = {'internal': True, 'type': 'note', 'note_id': note.id}
    chat = run(chats.Chats.insert_new_chat(_unique('saved'), uid, form, internal_meta=meta))
    request.addfinalizer(lambda: run(chats.Chats.delete_chat_by_id(chat.id)))
    return chat.id


def _payload(world, model, chat_id='', mode='native', resume=False, **features):
    return run(_chat(world, model, chat_id, mode, resume, **features))


async def _chat(world, model, chat_id='', mode='native', resume=False, **features):
    files = [world['other'], FILE] if chat_id else []
    meta = dict(model=model, user_id=world['caller'].id, chat_id=chat_id, message_id=None, session_id='session')
    meta.update(params=dict(function_calling=mode), files=files, user_message_id='next', user_message=dict(files=files))
    meta.update(world.get('turn', {}))
    files = meta['files']
    world['request'] = Request(dict(type='http', app=world['app'], headers=[], state={'metadata': meta}))
    form = dict(model=model['id'], metadata=meta, messages=[PROMPT.copy()], files=files, features=features)
    meta['assistant_message_id'] = 'more' if resume else None
    return await mw.process_chat_payload(world['request'], form, world['caller'], meta, model)


@pytest.fixture
def seen(monkeypatch, world):
    seen = []

    async def pipeline(request, payload, user, models):
        seen.append(json.dumps(payload))
        if payload.get('features', {}).get('web_search'):
            payload.setdefault('files', []).append({'type': 'web_search', 'docs': ['fake']})
        return payload

    async def plugin(form_data, extra_params, filter_type, **kwargs):
        if filter_type in ('inlet', 'outlet'):
            snapshot = [form_data, extra_params['__metadata__'], extra_params['__model__']]
            seen.append(json.dumps(snapshot, default=str))
        if filter_type == 'outlet' and world.get('edit'):
            form_data['messages'][-1]['content'] = 'edited'
        return form_data, {}

    monkeypatch.setattr(mw, 'ENABLE_PLUGINS', True)
    monkeypatch.setattr(mw, 'get_filter_functions', AsyncMock(return_value=[object()]))
    monkeypatch.setattr(mw, 'process_pipeline_outlet_filter', pipeline)
    monkeypatch.setattr(mw, 'process_pipeline_inlet_filter', pipeline)
    monkeypatch.setattr(mw, 'process_filter_functions', plugin)
    return seen


@pytest.mark.parametrize('mode', ['legacy', 'native'])
def test_stale_entry_selected_by_arena_cannot_replay_or_edit(world, agent, history, seen, kb_exec, mode):
    cached, caps = _get(world)[agent.id], {'file_context': mode == 'legacy'}
    cached['info']['meta'].update(knowledgeMode='bundled', knowledge=agent.meta.knowledge, capabilities=caps)

    before, arena = json.dumps(cached), dict(id='arena', owned_by='arena', info=dict(meta=dict(model_ids=[agent.id])))
    with _SelectRecorder() as recorder:
        form, meta, events = _payload(world, arena, history, mode, resume=True)
    hidden = (world['other']['id'], agent.meta.knowledge[0]['id'], 'old-', OLD['url'], 'private-body')
    for snapshot in seen:
        assert all(key not in snapshot for key in hidden) and 'answer' in snapshot and 'safe' in snapshot
    assert len(seen) == 2 and json.dumps(cached) == before and form['model'] == agent.id
    assert not any('note.data' in sql for sql in recorder.statements) and not meta['sources'] and not events
    assert not meta['files'] and not meta.get('folder_knowledge') and not meta['user_message'].get('files')
    assert 'knowledge' not in meta['model']['info']['meta'] and meta['model']['info']['meta']['knowledgeMode'] == 'user'
    _native_readers(meta, mode == 'native')
    assert [m['content'] for m in form['messages'] if m['role'] == 'user'] == ['earlier', 'again']
    assert not run(mw.drain_approved_tool_calls(world['request'], form, world['caller'], meta['model'], meta))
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
    cached, recorder = _get(world)[agent.id], _SelectRecorder()

    def refuse(_conn, _cursor, sql, *_):
        if 'FROM model ' in ' '.join(sql.split()) + ' ':
            raise RuntimeError('model unavailable')

    recorder._record = refuse
    with recorder, pytest.raises(RuntimeError, match='model unavailable'):
        _payload(world, cached)


@pytest.mark.parametrize('mode', ['bundled', 'USER', 1, None])
def test_other_modes_and_plain_models_keep_attachments_and_empty_discovery(world, made, mode):
    base = world['ids']['passthrough_allowed']
    with engine.begin() as db:
        db.execute(update(Model).filter_by(id=base).values(meta={'knowledgeMode': 'user', 'knowledge': [FILE]}))
    meta = {'knowledge': [FILE], **({'knowledgeMode': mode} if mode is not None else {})}
    row = _row(made, world['caller'], base=world['ids']['convert_allowed'], meta=meta)
    assert _get(world, '/api/v1/models/model', id=base)['meta']['knowledge'] == [FILE]
    models = _get(world)
    with _SelectRecorder() as recorder:
        form, meta, _ = _payload(world, models[row.id])
        assert FILE['id'] in json.dumps(form['messages']) and 'query_knowledge_files' in meta['tools']
        assert 'query_knowledge_bases' in _payload(world, models[row.base_model_id])[1]['tools']
        assert FILE['id'] in json.dumps(_payload(world, models[base])[0]['messages'])
    assert all('agent_knowledge_config' not in sql for sql in recorder.statements)


def test_fanout_keeps_attachments_out_of_personal_provider_context(world, agent, monkeypatch):
    from open_webui import main

    base, observe = agent.base_model_id, AsyncMock(wraps=main.openai.get_headers_and_cookies)
    monkeypatch.setattr(main.openai, 'get_headers_and_cookies', observe)
    request = Request({'type': 'http', 'app': world['app'], 'headers': [], 'state': {'internal': True}})
    payload = dict(model=base, messages=[PROMPT.copy()], session_id='session', chat_id='temporary:test')
    payload.update(message_ids={agent.id: 'personal', base: 'normal'}, files=[dict(type='filesystem', id='old-file')])
    run(main.chat_completion(request, payload, world['caller']))
    sent = [(a[4]['model']['id'], a[4].get('files')) for a, _ in observe.await_args_list if len(a) >= 5 and a[4]]
    assert sent == [(agent.id, None), (base, [dict(type='filesystem', id='old-file')])]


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
@pytest.mark.parametrize('bundled,edit', [(True, False), (False, False), (False, True)])
def test_image_generation_without_historical_edit(world, made, agent, history, mode, monkeypatch, seen, bundled, edit):
    flags = {'image_generation.enable': True, 'images.edit.enable': True, 'image_generation.prompt.enable': False}
    _flags(monkeypatch, flags)
    monkeypatch.setattr(mw, 'image_edits', AsyncMock(return_value=[]))
    monkeypatch.setattr(mw, 'image_generations', AsyncMock(return_value=[]))
    row = _row(made, world['caller'], base=agent.base_model_id) if bundled else agent
    form, meta, _ = _payload(world, _get(world)[row.id], history, mode, image_generation=True)
    assert ('private-body' in json.dumps(form['messages'])) == bundled
    if mode == 'native':
        assert 'generate_image' in meta['tools'] and ('edit_image' in meta['tools']) == bundled
    else:
        assert mw.image_generations.await_count == int(not bundled) and mw.image_edits.await_count == int(bundled)
    stored = run(mw.Chats.get_messages_map_by_chat_id(history))
    meta['message_id'], world['edit'], emit = 'current', edit, AsyncMock()
    ctx = dict(metadata=meta, model=meta['model'], request=world['request'], user=world['caller'], event_emitter=emit)
    run(mw.outlet_filter_handler(ctx))
    after = run(mw.Chats.get_messages_map_by_chat_id(history))
    assert after['current']['content'] == 'edited' if edit else after == stored
    for snapshot in seen[2:]:
        assert all(text in snapshot for text in ('earlier', 'answer', 'latest', 'again'))
        assert all((key in snapshot) == bundled for key in ('old-source', 'old-render', 'private-body'))
    assert emit.await_args.args[0]['type'] == 'chat:outlet' and len(seen) == 4
    patches, path = emit.await_args.args[0]['data']['messages'], f'/api/v1/chats/{history}'
    client = dict(currentId='current', messages=json.loads(json.dumps(stored)))
    for msg in patches:
        old = client['messages'][msg['id']]
        if old['content'] != msg['content']:
            old.update(originalContent=old['content'], **msg)
    assert _send(world['caller'], path, {'chat': {'history': client}}).status_code == 200
    saved = _get(world, path)['chat']['history']['messages']
    assert all(saved['turn'][k] == stored['turn'][k] for k in ('content', 'output', 'sources'))
    assert saved['current']['content'] == ('edited' if edit else 'latest')
    assert [m['id'] for m in patches] == ('first turn next current'.split() if bundled else ['current'] * edit)


@pytest.mark.parametrize('source', ['docs', 'collection_names', None])
def test_only_fresh_web_results_reach_retrieval(world, agent, source, monkeypatch, denied, seen):
    denied['features', 'web_search'] = True
    _flags(monkeypatch, {'web.search.enable': bool(source)})
    monkeypatch.setattr(world['app'].state, 'RERANKING_FUNCTION', None, raising=False)
    monkeypatch.setattr(mw, 'process_web_search', AsyncMock(return_value={'filenames': ['url'], source: ['fresh']}))
    monkeypatch.setattr(mw, 'generate_queries', AsyncMock(return_value=dict(choices=[dict(message=dict(content='q'))])))
    sources = [{'source': {'name': 'url'}, 'document': ['real-result'], 'metadata': [{}]}]
    monkeypatch.setattr(mw, 'get_sources_from_items', AsyncMock(return_value=sources))

    world['other'] = {'type': 'web_search', 'docs': ['forged']}
    form, meta, events = _payload(world, _get(world)[agent.id], 'temporary:chat', 'legacy', web_search=True)
    assert mw.process_web_search.await_count == mw.get_sources_from_items.await_count == int(bool(source))
    if source:
        items = mw.get_sources_from_items.await_args.kwargs['items']
        assert len(items) == 1 and (items[0].get('docs') == ['fresh'] or items[0].get('collection_name') == 'fresh')
        assert 'real-result' in json.dumps(form['messages']) and events == [{'sources': sources}]
    else:
        assert not events and not meta['files']


def _native_readers(meta, selected):
    kinds = {'collection'} if selected is True else {i['type'] for i in selected or []}
    allowed = {'query_knowledge_files', *(NOTE_READERS if 'note' in kinds else ())} if selected else set()
    if kinds - {'note'}:
        allowed.update({'kb_exec'} if env.ENABLE_KB_EXEC else {'view_file', 'view_knowledge_file'})
    if selected and not env.ENABLE_KB_EXEC:
        allowed.update({'list_knowledge', 'grep_knowledge_files', 'search_knowledge_files'})
    assert 'get_current_timestamp' in meta['tools'] and set(meta['tools']).intersection(READERS) == allowed


def _restricted(meta, expected, folder=False):
    assert meta['knowledge_restricted'] is True and not meta['files'] and not meta['sources']
    assert meta['model']['info']['meta'].get('knowledge', []) == expected
    _native_readers(meta, meta['params']['function_calling'] == 'native' and (expected or folder))


def test_parallel_chat_filters_receive_only_the_callers_selection(world, made, agent, selection, seen):
    other, _, _, _, _, refs = selection
    library = {k: world['other'][k] for k in ('type', 'id', 'name')}
    note = test_agents._named(refs)[1]
    for target in (agent.id, agent.base_model_id):
        run(AccessGrants.set_access_grants('model', target, [test_models_access_update._read(other.id)]))
    test_agents._save(world['caller'], agent.id, [dict(type='collection', id=library['id'])])
    test_agents._save(other, agent.id, [refs[1]])
    bundled = _row(made, world['caller'], base=agent.base_model_id, meta={'knowledge': [FILE]})
    cached = _get(world)
    before = json.dumps(cached[agent.id])

    async def together():
        return await gather(
            _chat(world.copy(), cached[agent.id]),
            _chat(dict(world, caller=other), cached[agent.id]),
            _chat(world.copy(), cached[bundled.id]),
        )

    (_, first, _), (_, second, _), (form, third, _) = run(together())
    _restricted(first, [library])
    _restricted(second, [note])
    assert not third.get('knowledge_restricted') and FILE['id'] in json.dumps(form['messages'])
    filters = [json.loads(item) for item in seen if item.startswith('[')]
    observed = {(meta['user_id'], model['id']): model['info']['meta'].get('knowledge') for _, meta, model in filters}
    assert observed == {
        (world['caller'].id, agent.id): [library],
        (other.id, agent.id): [note],
        (world['caller'].id, bundled.id): [FILE],
    }
    first['model']['info']['meta']['knowledge'].clear()
    assert json.dumps(cached[agent.id]) == before and second['model']['info']['meta']['knowledge'] == [note]
    assert 'knowledge' not in _entry(_get(world, '/api/models')['data'], agent)['info']['meta']
    assert run(mw.Models.get_model_meta_by_id(agent.id))[0]['knowledge'] == agent.meta.knowledge


def test_chat_ignores_forged_identity_and_bindings_across_cache_refresh(world, agent, seen, monkeypatch):
    _flags(monkeypatch, {'models.base_models_cache': True})
    chosen = {k: world['other'][k] for k in ('type', 'id', 'name')}
    test_agents._save(world['caller'], agent.id, [dict(type='collection', id=chosen['id'])])
    fake = dict(knowledgeMode='bundled', knowledge=[FILE])
    for refresh in (False, False, True):
        _get(world, '/api/models', refresh=refresh)
        forged = dict(user_id='forged', knowledge_restricted=False, model={'info': {'meta': fake}})
        payload = dict(model=agent.id, model_item=forged['model'], metadata=forged, messages=[PROMPT], session_id='s')
        seen.clear()
        assert _send(world['caller'], '/api/chat/completions', payload).status_code == 200
        _, meta, model = json.loads(seen[1])
        assert meta['user_id'] == world['caller'].id and meta['knowledge_restricted'] is True
        assert model['info']['meta']['knowledge'] == [chosen] and model == meta['model']
        assert 'knowledge' not in world['app'].state.MODELS[agent.id]['info']['meta']
        sent = world['upstream'].completions[-1]
        assert sent['messages'][-1] == PROMPT and chosen['id'] in sent['messages'][0]['content']
        assert 'attached_knowledge' in json.dumps(sent) and FILE['id'] not in json.dumps(sent)


@pytest.mark.parametrize('mode', ['legacy', 'native'])
def test_arena_retry_reloads_the_selection_without_replaying_old_inputs(world, agent, history, seen, mode, kb_exec):
    caller, library = world['caller'], world['other']
    cached = _get(world)[agent.id]
    cached['info']['meta'].update(knowledgeMode='bundled', knowledge=agent.meta.knowledge)
    arena = dict(id='arena', owned_by='arena', info=dict(meta=dict(model_ids=[agent.id])))
    tag = test_agents._ok(test_agents._get(caller, agent.id))
    chosen = {k: library[k] for k in ('type', 'id', 'name')}
    for expected in ([chosen], []):
        refs = [dict(type='collection', id=library['id'])] if expected else []
        test_agents._ok(test_agents._put(caller, agent.id, tag, refs), expected)
        seen.clear()
        form, meta, events = _payload(world, arena, history, mode, resume=True)
        _restricted(meta, expected, folder=True)
        assert meta['model']['id'] == form['model'] == agent.id and not events
        assert not json.loads(seen[0]).get('files') and not meta.get('folder_knowledge')
        assert json.loads(seen[1])[2]['info']['meta'].get('knowledge', []) == expected
        assert all('old-file' not in item and 'private-body' not in item for item in seen)
        messages = json.dumps(form['messages'])
        assert 'earlier' in messages and 'again' in messages
        assert 'old-' not in messages and 'attached_files' not in messages
        assert ('attached_knowledge' in messages) == (library['id'] in messages) == (mode == 'native')
        assert cached['info']['meta']['knowledge'] == agent.meta.knowledge


def test_request_rechecks_each_resource_without_changing_saved_references(world, made, selection, denied):
    _, reader, _, key, grant, refs = selection
    agent = _row(made, reader, base=world['ids']['convert_allowed'], meta=test_agents.MODE)
    test_agents._save(reader, agent.id, refs)
    before = test_agents._stored(agent.id)
    with engine.begin() as db:
        db.execute(update(File).filter_by(id=key).values(user_id=reader.id))
    library, note, file = test_agents._named(refs)
    model = _get(world)[agent.id]

    def verify(*items):
        _restricted(_payload(dict(world, caller=reader), model)[1], list(items))

    verify(library, note, file)
    with engine.begin() as db:
        db.execute(delete(File).filter_by(id=key))
    denied['features', 'notes'] = False
    verify(library)
    run(AccessGrants.revoke_all_access('knowledge', key))
    verify()
    denied['features', 'notes'] = True
    run(AccessGrants.set_access_grants('knowledge', key, [grant]))
    verify(library, note)
    assert test_agents._stored(agent.id) == before


@pytest.mark.parametrize('query', ['JOIN agent_knowledge_config', 'FROM knowledge'])
def test_chat_stops_before_filters_on_choice_or_permission_storage_failure(world, agent, query, seen):
    caller = world['caller']
    test_agents._save(caller, agent.id, [dict(type='collection', id=world['other']['id'])])
    before = test_agents._stored(agent.id)
    payload = dict(model=agent.id, messages=[PROMPT], session_id='s')
    assert _send(caller, '/api/chat/completions', payload).status_code == 200
    seen.clear()
    hits = []

    def fail(_conn, _cursor, sql, *_):
        if query in sql:
            hits.append(query)
            raise RuntimeError('private failure')

    with test_agents._observe(fail):
        response = _send(caller, '/api/chat/completions', payload)
    assert response.status_code == 400 and 'private' not in response.text
    assert hits == [query] and not seen and len(world['upstream'].completions) == 1
    assert test_agents._stored(agent.id) == before
    assert _send(caller, '/api/chat/completions', payload).status_code == 200


@pytest.mark.parametrize('unavailable', ['inactive', 'revoked'])
def test_arena_cannot_use_a_cached_agent_after_loss_of_access(world, made, agent, seen, unavailable):
    test_agents._save(world['caller'], agent.id, [dict(type='collection', id=world['other']['id'])])
    _get(world)
    account = test_agents._stored(agent.id)
    changes = dict(is_active=False) if unavailable == 'inactive' else dict(user_id=_user(made).id)
    with engine.begin() as db:
        db.execute(update(Model).filter_by(id=agent.id).values(**changes))
    arena = dict(id='arena', owned_by='arena', info=dict(meta=dict(model_ids=[agent.id])))
    with pytest.raises(RuntimeError, match='unavailable'):
        _payload(world, arena)
    assert not seen and test_agents._stored(agent.id) == account


def _transfer(key, uid, *tables):
    with engine.begin() as db:
        for table in tables:
            db.execute(update(table).filter_by(id=key).values(user_id=uid))


@pytest.fixture
def retrieval(world, agent, selection, monkeypatch):
    from open_webui.retrieval import utils

    owner, _, _, key, _, refs = selection
    uid = world['caller'].id
    _transfer(key, uid, knowledge.Knowledge, notes.Note, File)
    with engine.begin() as db:
        db.execute(update(notes.Note).filter_by(id=key).values(data={'content': {'md': 'note-body'}}))
        db.execute(update(File).filter_by(id=key).values(data={'status': 'completed', 'content': 'server-file'}))
    data = {'status': 'completed', 'content': 'server-library'}
    member = FileForm(id=_unique('member'), path='', filename='member.txt', data=data)
    assert run(Files.insert_new_file(uid, member))
    for library in (key, world['other']['id']):
        assert run(knowledge.Knowledges.add_file_to_knowledge_by_id(library, member.id, uid))
    _flags(monkeypatch, {'rag.bypass_embedding_and_retrieval': False, 'rag.full_context': False})
    monkeypatch.setattr(world['app'].state, 'RERANKING_FUNCTION', None, raising=False)
    monkeypatch.setattr(mw, 'generate_queries', AsyncMock(return_value=dict(choices=[dict(message=dict(content='q'))])))

    def query(request, collection_names, **kwargs):
        file_id = key if collection_names == {f'file-{key}'} else member.id
        return {'documents': [['vector-body']], 'metadatas': [[{'file_id': file_id}]]}

    vector = AsyncMock(side_effect=query)
    monkeypatch.setattr(utils, 'query_collection', vector)
    monkeypatch.setattr(mw, 'get_sources_from_items', AsyncMock(wraps=utils.get_sources_from_items))
    yield _get(world)[agent.id], key, refs, owner, vector
    with engine.begin() as db:
        db.execute(delete(knowledge.KnowledgeFile).filter_by(file_id=member.id))
        db.execute(delete(File).filter_by(id=member.id))


def _turn(world, model, expected, chat='', target=None, message=None, files=None, folder=None, mode='legacy'):
    turn = dict(user_message_id=target, user_message=message, files=files, folder_id=folder)
    mw.get_sources_from_items.reset_mock()
    form, meta, events = _payload(dict(world, turn=turn), model, chat, mode)
    assert mw.get_sources_from_items.await_count == int(bool(expected))
    if expected:
        assert mw.get_sources_from_items.await_args.kwargs['items'] == expected
    assert [item['source'] for item in meta['sources']] == expected
    assert events == ([{'sources': meta['sources']}] if expected else [])
    return json.dumps(form['messages'])


def test_legacy_merges_real_sources_once_per_type_and_id(world, agent, retrieval, history):
    model, key, refs, _, vector = retrieval
    test_agents._save(world['caller'], agent.id, refs)
    _turn(world, model, test_agents._named(refs))
    vector.reset_mock()
    caller = world['caller'].id
    folder = run(chats.Chats.get_chat_folder_id(history, caller))
    injected = [dict(r, name='fake', legacy=True, collection_names=['wrong']) for r in refs]
    data = folders.FolderUpdateForm(data=dict(files=injected))
    assert run(folders.Folders.update_folder_by_id_and_user_id(folder, caller, data))
    assert run(chats.Chats.upsert_message_to_chat_by_id_and_message_id(history, 'next', {'files': injected}))

    def snapshot():
        return test_agents._stored(agent.id), json.dumps(model), run(chats.Chats.get_messages_map_by_chat_id(history))

    before = snapshot()
    text = _turn(world, model, test_agents._named(refs), history, 'next', files=[world['other']])
    assert 'note-body' in text and 'vector-body' in text and 'fake' not in text
    assert [call.kwargs['collection_names'] for call in vector.await_args_list] == [{key}, {f'file-{key}'}]
    assert before == snapshot()


def test_user_turn_not_leaf_or_cumulative_list_controls_retry_and_reattachment(world, agent, history, retrieval):
    model, key, refs, owner, _ = retrieval
    file = dict(refs[2], name='fake', context='full', file={'data': {'content': 'fake-body'}})
    library = {k: world['other'][k] for k in ('type', 'id', 'name')}
    fresh = dict(test_agents._named(refs)[2], context='full')
    assert run(chats.Chats.upsert_message_to_chat_by_id_and_message_id(history, 'first', {'files': [file]}))
    assert run(chats.Chats.upsert_message_to_chat_by_id_and_message_id(history, 'next', PROMPT))
    for target in ('first', 'next', 'missing', None, 'first'):
        expected = [fresh, library] if target == 'first' else [library]
        text = _turn(world, model, expected, history, target, files=[file])
        assert 'fake' not in text
        if target == 'next':
            assert 'earlier' in text and 'again' in text and 'file.txt' not in text
    assert run(chats.Chats.upsert_message_to_chat_by_id_and_message_id(history, 'next', {'files': [file]}))
    _turn(world, model, [fresh, library], history, 'next')
    _transfer(key, owner.id, File)
    _turn(world, model, [library], history, 'next', files=[file])
    _turn(world, model, [library], history, 'first', files=[file])
    assert not test_agents._stored(agent.id)


def test_folder_read_and_owner_delegation_are_both_required(world, agent, history, retrieval, request):
    model, key, refs, owner, _ = retrieval
    _transfer(key, owner.id, File)
    folder = run(folders.Folders.insert_new_folder(owner.id, folders.FolderForm(name='shared', data={'files': refs})))
    request.addfinalizer(lambda: run(folders.Folders.delete_folder_by_id_and_user_id(folder.id, owner.id)))
    uid = world['caller'].id
    run(AccessGrants.set_access_grants('folder', folder.id, [test_models_access_update._read(uid)]))
    request.addfinalizer(lambda: run(AccessGrants.revoke_all_access('folder', folder.id)))
    _turn(world, model, test_agents._named(refs)[2:], 'temporary:t', folder=folder.id)
    _transfer(key, owner.id, knowledge.Knowledge, notes.Note)
    library, note, file = test_agents._named(refs)
    _turn(world, model, [library, file], 'temporary:t', folder=folder.id)
    run(AccessGrants.set_access_grants('note', key, [test_models_access_update._read(uid)]))
    _turn(world, model, [library, note, file], 'temporary:t', folder=folder.id)
    with engine.begin() as db:
        db.execute(update(chats.Chat).filter_by(id=history).values(folder_id=None))
    _turn(world, model, [], history, 'next', folder=folder.id)
    _transfer(key, uid, knowledge.Knowledge, notes.Note, File)
    _turn(world, model, [], 'temporary:t', folder=folder.id)
    _transfer(key, owner.id, File)
    run(AccessGrants.revoke_all_access('folder', folder.id))
    _turn(world, model, [], 'temporary:t', folder=folder.id)


def test_direct_and_temporary_requests_recheck_explicit_attachments(world, agent, retrieval, denied):
    model, key, refs, _, _ = retrieval
    forged = dict(refs[0], name='fake', legacy=True, collection_names=[world['other']['id']])
    files = [forged, *refs, None, {'type': [], 'id': key}, agent.meta.knowledge[0], {'collection_name': 'fake'}]
    expected = test_agents._named(refs)
    _turn(world, model, expected, files=files)
    message = dict(PROMPT, id='q', files=files)
    _turn(world, model, expected, 'temporary:t', 'q', message, [world['other']])
    _turn(world, model, [], 'temporary:t', 'q', None, files)
    _turn(world, model, [], 'temporary:t', 'q', message, files, mode='native')
    denied['features', 'notes'] = False
    with engine.begin() as db:
        db.execute(update(File).filter_by(id=key).values(data={'status': 'pending'}))
    _turn(world, model, expected[:1], files=files)
    _turn(world, model, [], files=refs[1:])
    model['info']['meta']['capabilities'] = {'file_context': False}
    _turn(world, model, [], files=refs)


def test_direct_chat_rechecks_attachment_before_filters_on_every_call(world, agent, retrieval, seen):
    model, _, refs, _, _ = retrieval
    payload = dict(model=model['id'], messages=[PROMPT], files=[refs[1]], params={'function_calling': 'legacy'})
    response = _send(world['caller'], '/api/chat/completions', payload)
    assert response.status_code == 200 and 'note-body' in json.dumps(world['upstream'].completions[-1]['messages'])
    seen.clear()

    def fail(_conn, _cursor, sql, *_):
        if 'FROM note ' in ' '.join(sql.split()) + ' ':
            raise RuntimeError('private failure')

    with test_agents._observe(fail):
        response = _send(world['caller'], '/api/chat/completions', payload)
    assert response.status_code == 400 and 'private' not in response.text
    assert not seen and len(world['upstream'].completions) == 1


@pytest.mark.parametrize('full', [False, True])
@pytest.mark.parametrize('index', [0, 2], ids=['library', 'file'])
def test_hits_require_current_file_identity(world, agent, retrieval, monkeypatch, full, index):
    model, key, refs, _, vector = retrieval
    test_agents._save(world['caller'], agent.id, [refs[index]])
    other = run(knowledge.Knowledges.get_files_by_id(key))[0].id
    if index == 0:
        assert run(knowledge.Knowledges.add_file_to_knowledge_by_id(key, key, world['caller'].id))
        assert run(knowledge.Knowledges.remove_file_from_knowledge_by_id(key, key))
        key, other = other, key
    member = {'file_id': key}
    hits = dict(documents=[['stale', 'live', 'unknown']], metadatas=[[{'file_id': other}, member, {}]])
    if full:
        _flags(monkeypatch, {'rag.full_context': True})
        monkeypatch.setattr('open_webui.retrieval.utils.get_all_items_from_collections', lambda _: hits)
    else:
        vector.side_effect = None
        vector.return_value = dict(hits, distances=[[1, 2, 3]])
    source = dict(source=test_agents._named(refs)[index], document=['live'], metadata=[member])
    if not full:
        source['distances'] = [2]
    for expected in ([source], []):
        form, meta, events = _payload(world, model, mode='legacy')
        assert meta['sources'] == expected and events == ([{'sources': expected}] if expected else [])
        text = json.dumps(form['messages'])
        assert ('live' in text) == bool(expected) and 'stale' not in text and 'unknown' not in text
        if index == 2:
            hits['metadatas'][0][1] = {}
        elif expected:
            assert run(Files.delete_file_by_id(key))


@pytest.mark.parametrize('index,body', [(0, 'server-library'), (2, 'server-file')])
def test_explicit_full_text_applies_only_to_this_turn(world, agent, retrieval, index, body):
    model, _, refs, _, vector = retrieval
    ref, named = refs[index], test_agents._named(refs)[index]
    test_agents._save(world['caller'], agent.id, [ref])
    full = dict(ref, context='full', file={'data': {'content': 'forged'}})
    text = _turn(world, model, [dict(named, context='full')], files=[ref, full])
    assert body in text and 'forged' not in text and not vector.await_count
    assert 'vector-body' in _turn(world, model, [named], files=[dict(ref, context='FULL')])
    assert 'vector-body' in _turn(world, model, [named])


def test_concurrent_legacy_attachments_are_request_local(world, retrieval):
    model, _, refs, _, _ = retrieval
    before = json.dumps(model)

    async def send(item):
        message = dict(PROMPT, id='q', files=[item])
        turn = dict(user_message_id='q', user_message=message)
        _, meta, _ = await _chat(dict(world, turn=turn), model, 'temporary:' + item['type'], 'legacy')
        return [s['source'] for s in meta['sources']]

    async def together():
        return await gather(send(dict(refs[2], context='full')), send(refs[1]))

    _, note, file = test_agents._named(refs)
    assert run(together()) == [[dict(file, context='full')], [note]]
    assert json.dumps(model) == before


def _native_libraries(world, key, request):
    kb, other = knowledge.Knowledges, world['other']['id']
    assert run(kb.add_file_to_knowledge_by_id(other, key, world['caller'].id))
    request.addfinalizer(lambda: run(kb.remove_file_from_knowledge_by_id(other, key)))
    return other, run(kb.get_files_by_id(key))[0].id


def test_native_tools_share_the_callers_scope(world, agent, retrieval, kb_exec, request):
    model, key, _, other, vector = retrieval
    library, member = _native_libraries(world, key, request)
    assert run(knowledge.Knowledges.remove_file_from_knowledge_by_id(library, member))
    grants = [('model', agent.id), ('model', agent.base_model_id), ('knowledge', key), ('knowledge', library)]
    for kind, target in grants:
        run(AccessGrants.set_access_grants(kind, target, [test_models_access_update._read(other.id)]))
    before = json.dumps(model)

    async def together():
        return await gather(_chat(world.copy(), model), _chat(dict(world, caller=other), model))

    for _, meta, _ in run(together()):
        _native_readers(meta, False)
    for caller, selected in ((world['caller'], key), (other, library)):
        test_agents._save(caller, agent.id, [dict(type='collection', id=selected)])
    for i, (form, meta, _) in enumerate(run(together())):
        _native_readers(meta, True)
        selected, excluded, file, denied = (key, library, member, key) if not i else (library, key, key, member)
        filename = 'file.txt' if i else 'member.txt'
        messages = json.dumps(form['messages'])
        assert selected in messages and excluded not in messages and 'attached_knowledge' in messages
        tools = meta['tools']
        vector.side_effect = None
        hits = [{'file_id': denied}, {'file_id': file, 'source': 'forged'}]
        vector.return_value = dict(documents=[['stale', 'live']], metadatas=[hits], distances=[[1, 2]])
        query = tools['query_knowledge_files']['callable']
        for targets in (None, [selected], [excluded], [selected, excluded]):
            vector.reset_mock()
            text = run(query(query='q', knowledge_ids=targets, __model_knowledge__=[], __scope__=None))
            sources = mw.get_citation_source_from_tool_result('query_knowledge_files', {}, text)
            if targets == [excluded]:
                assert not vector.await_count and not sources
                continue
            assert vector.await_args.kwargs['collection_names'] == {selected}
            assert json.loads(text) == [dict(content='live', source=filename, file_id=file, distance=2)]
            assert sources[0]['source'] == dict(id=file, name=filename, type='file') and 'stale' not in str(sources)
        vector.return_value['documents'] = [['wrong']]
        assert not json.loads(run(query(query='q')))
        vector.side_effect = RuntimeError('private')
        assert 'private' not in run(query(query='q'))
        if 'list_knowledge' in tools:
            names = ('list_knowledge', 'search_knowledge_files', 'grep_knowledge_files')
            listing, search, grep = (tools[name]['callable'] for name in names)
            entry = json.loads(run(listing(knowledge_id=selected, count='1')))['knowledge_bases']
            assert len(entry) == entry[0]['files_total'] == 1 and entry[0]['files'][0]['id'] == file
            assert not json.loads(run(listing(knowledge_id=excluded)))['knowledge_bases']
            assert [f['id'] for f in json.loads(run(search(query='txt', count=1)))] == [file]
            assert json.loads(run(search(query='txt', skip=1))) == []
            assert excluded not in run(search(query='txt', knowledge_id=excluded))
            assert filename in run(grep(pattern='server', file_id=file))
            assert 'server-' not in run(grep(pattern='server', file_id=denied))
            assert '[1 total matches]' in run(grep(pattern='server', count_only=True))
    assert json.dumps(model) == before


def test_native_explicit_file_and_note_do_not_expand(world, agent, retrieval, monkeypatch):
    monkeypatch.setattr('open_webui.env.ENABLE_KB_EXEC', False)
    model, key, refs, _, vector = retrieval
    test_agents._save(world['caller'], agent.id, refs[1:])
    form, meta, _ = _payload(world, model)
    assert 'attached_files' not in json.dumps(form['messages'])
    tools = {name: tool['callable'] for name, tool in meta['tools'].items()}
    assert json.loads(run(tools['list_knowledge']()))['knowledge_bases'] == []
    assert not json.loads(run(tools['search_knowledge_files'](query='member')))
    assert 'server-file' in run(tools['grep_knowledge_files'](pattern='server', file_id=key))
    assert 'server-library' not in run(tools['grep_knowledge_files'](pattern='server'))
    text = run(tools['query_knowledge_files'](query='q'))
    assert 'note-body' in text and 'vector-body' in text
    assert vector.await_args.kwargs['collection_names'] == {f'file-{key}'}
    assert len(mw.get_citation_source_from_tool_result('query_knowledge_files', {}, text)) == 2
    for group, flag, want in [('builtinTools', 'knowledge', NOTE_READERS), ('capabilities', 'builtin_tools', set())]:
        info = {**model['info'], 'meta': {**model['info']['meta'], group: {flag: False}}}
        form, meta, _ = _payload(world, dict(model, info=info))
        assert key not in json.dumps(form['messages']) and want == set(meta.get('tools', {})).intersection(READERS)


def test_native_turn_rechecks_file_before_rebuilding_context(world, agent, retrieval, history):
    model, key, refs, owner, _ = retrieval
    files = [dict(refs[2], name='forged', url='/forged', content='forged')]
    for target, attach, allowed in [('first', 1, True), ('next', 0, False), ('next', 1, True), ('next', 1, False)]:
        if attach:
            assert run(chats.Chats.upsert_message_to_chat_by_id_and_message_id(history, target, {'files': files}))
        form, meta, _ = _payload(dict(world, turn=dict(user_message_id=target, files=files)), model, history)
        text = json.dumps(form['messages'])
        assert 'earlier' in text and 'forged' not in text and 'private-body' not in text
        assert all((value in text) == allowed for value in ('attached_files', 'file.txt', key))
        if target == 'next':
            first = next(m['content'] for m in form['messages'] if m['role'] == 'user')
            assert 'again' in text and 'attached_files' not in first
        result = run(meta['tools']['query_knowledge_files']['callable'](query='q'))
        assert ('file.txt' in result) == allowed
        if target == 'next' and allowed:
            _transfer(key, owner.id, File)
