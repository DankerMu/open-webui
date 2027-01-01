import json
from asyncio import gather, run
from types import SimpleNamespace

import pytest
from open_webui.retrieval import utils
from open_webui.retrieval.utils import query_collection
from open_webui.test.routers import test_agent_knowledge as chat
from open_webui.test.routers import test_knowledge_fs

world, made, denied, agent = chat.world, chat.made, chat.denied, chat.agent
selection, retrieval, history = chat.selection, chat.retrieval, chat.history
libraries, kb_exec = test_knowledge_fs.libraries, chat.kb_exec


@pytest.mark.parametrize('case', ['refill', 'native', 'fallback', 'rank', 'citations'])
def test_native_query_limits_verified_hits_and_numbers_resources(world, retrieval, case, request, monkeypatch):
    model, key, refs, _, _ = retrieval
    other, member = chat._native_libraries(world, key, request)
    with chat.engine.begin() as db:
        db.execute(chat.update(chat.File).filter_by(id=member).values(filename='file.txt'))
        db.execute(chat.update(chat.notes.Note).filter_by(id=key).values(title='file.txt'))
    data = {
        key: [('old', other, 10), ('old', key, 8), ('one', member, 3), ('shared', member, 2)],
        other: [('two', key, 9), ('shared', key, 6)],
    }

    def index(collection_name, limit=None, **kwargs):
        docs, ids, scores = zip(*data[collection_name][:limit], strict=True)
        metas = [dict(file_id=f) for f in ids]
        return utils.SearchResult(ids=[ids], documents=[docs], metadatas=[metas], distances=[scores])

    hybrid = case in ('native', 'fallback')
    settings = {'rag.enable_hybrid_search': hybrid, 'rag.top_k_reranker': 1, 'rag.hybrid_bm25_weight': 0.5}
    chat._flags(monkeypatch, {**settings, 'rag.enable_hybrid_search_enriched_texts': False})
    monkeypatch.setattr(utils, 'query_collection', query_collection)
    monkeypatch.setattr(utils.VECTOR_DB_CLIENT, 'search', index)
    state, hybrid_search = world['app'].state, chat.AsyncMock(side_effect=index)
    client = SimpleNamespace(get=chat.AsyncMock(side_effect=index), search=chat.AsyncMock(side_effect=index))
    if case == 'native':
        client.hybrid_search = hybrid_search
    monkeypatch.setattr(utils, 'ASYNC_VECTOR_DB_CLIENT', client)
    monkeypatch.setattr(state, 'EMBEDDING_FUNCTION', chat.AsyncMock(return_value=[[1]]), raising=False)
    reranked = []

    def rank(query, docs):
        reranked.extend(d.page_content for d in docs)
        return [{'old': 9, 'shared': 2, 'one': 3}[d.page_content] for d in docs]

    monkeypatch.setattr(state, 'RERANKING_FUNCTION', rank)
    libraries = [refs[0], dict(type='collection', id=other)]
    for items in [libraries, libraries[::-1]]:
        turn = dict(files=items + ([refs[1]] if case == 'citations' else []), user_message_id=None, user_message=None)
        tools = chat._payload(dict(world, turn=turn), model)[1]['tools']
        query = tools['query_knowledge_files']['callable']
        if case == 'refill' or hybrid:
            result = json.loads(run(query(query='q', knowledge_ids=[key], count=1)))
            assert result == [dict(content='one', file_id=member, source='file.txt', distance=3)]
            assert bool(hybrid_search.await_count) == (case == 'native')
            assert bool(client.get.await_count) == (case == 'fallback')
            data[key] = data[key][:2]
            assert json.loads(run(query(query='q', knowledge_ids=[key], count=1))) == []
            assert bool(reranked) == hybrid and 'old' not in reranked
            break
        if case == 'rank':
            top = json.loads(run(query(query='q', count=1)))
            assert top == [dict(content='two', file_id=key, source='file.txt', distance=9)]
            assert [x['distance'] for x in json.loads(run(query(query='q')))] == [9, 6, 3]
        else:
            raw = run(query(query='q'))
            sources = chat.mw.get_citation_source_from_tool_result('query_knowledge_files', {}, raw, restricted=True)
            markers = chat.mw.get_source_context(sources * 2, include_content=False)
            assert len({m['name'] for s in sources for m in s['metadata']}) == 3
            expected = {('file', key), ('file', member), ('note', key)}
            assert {(s['source']['type'], s['source']['id']) for s in sources} == expected
            assert {m['source'] for s in sources for m in s['metadata']} == {f'{t}:{i}' for t, i in expected}
            assert sorted(markers.count(f'<source id="{n}"') for n in range(1, 4)) == [2, 2, 4]


VIEWS = {'view_file', 'view_knowledge_file'}
CHAT = {'list_chat_files', 'grep_chat_files', 'query_chat_files'}


@pytest.mark.parametrize('name', sorted(VIEWS))
def test_file_readers_share_only_actual_library_members(world, agent, libraries, monkeypatch, name):
    model, first, _, other, second, shared, sibling, _ = libraries
    monkeypatch.setattr(chat.env, 'ENABLE_KB_EXEC', False)
    for target in (agent.id, agent.base_model_id):
        run(chat.AccessGrants.set_access_grants('model', target, [chat.test_models_access_update._read(other.id)]))

    async def together():
        return await gather(chat._chat(world.copy(), model), chat._chat(dict(world, caller=other), model))

    for _, meta, _ in run(together()):
        assert (VIEWS | CHAT).isdisjoint(meta['tools'])
    chat.test_agents._save(world['caller'], agent.id, [dict(type='file', id=shared)])
    chat.test_agents._save(other, agent.id, [dict(type='collection', id=first)])
    (_, left, _), (_, right, _) = run(together())
    for meta, expected in ((left, {shared}), (right, {shared, sibling})):
        tools = meta['tools']
        assert CHAT.isdisjoint(tools)
        view = tools[name]['callable']
        assert json.loads(run(view(file_id=shared, offset=1, max_chars=2)))['content'] == 'er'
        text = run(view(file_id=shared, start_line=1))
        assert '1: server-library' in text and second not in text and world['other']['name'] not in text
        search, grep = (tools[n]['callable'] for n in ('search_knowledge_files', 'grep_knowledge_files'))
        assert {f['id'] for f in json.loads(run(search(query='txt')))} == expected
        assert json.loads(run(search(query='', knowledge_id=second))) == []
        assert f'[{len(expected)} total matches]' in run(grep(pattern='-', count_only=True))
        for key in (first, sibling):
            raw = run(view(file_id=key, __scope__=None, __user__={'role': 'admin'}))
            sources = chat.mw.get_citation_source_from_tool_result(name, {}, raw, restricted=True)
            if key in expected:
                assert 'other-body' in raw and sources[0]['source']['id'] == key
            else:
                assert json.loads(raw) == {'error': 'File not found'} and not sources
                assert key not in run(grep(pattern='-', file_id=key))
    assert run(chat.knowledge.Knowledges.remove_file_from_knowledge_by_id(first, shared))
    assert 'server-library' not in run(view(file_id=shared))
    assert 'server-library' in run(left['tools'][name]['callable'](file_id=shared))


@pytest.mark.parametrize('knowledge', [False, True])
def test_only_verified_turn_files_survive_chat_tool_rebinding(
    world, agent, retrieval, kb_exec, denied, knowledge, monkeypatch
):
    monkeypatch.setattr(world['app'].state, 'EMBEDDING_FUNCTION', chat.AsyncMock(return_value=[[1]]), raising=False)
    model, key, refs, _, vector = retrieval
    member = run(chat.knowledge.Knowledges.get_files_by_id(key))[0].id
    denied['chat', 'file_upload'] = True
    model['info']['meta'].update(capabilities=dict(file_context=False), builtinTools=dict(knowledge=knowledge))
    chat.test_agents._save(world['caller'], agent.id, [refs[0]])
    files = [dict(refs[2], name='forged', content='forged'), refs[2]]
    turn = dict(files=files, user_message_id=None, user_message=None)
    tools = chat._payload(dict(world, turn=turn), model)[1]['tools']
    assert CHAT | {'view_file'} <= tools.keys()
    forged = dict(__files__=[dict(type='file', id=member)])
    functions = {n: run(chat.mw.get_updated_tool_function(tools[n]['callable'], forged)) for n in CHAT}
    rows = json.loads(run(functions['list_chat_files'](__scope__=None, **forged)))
    assert len(rows) == 1 and rows[0]['id'] == key and rows[0]['name'] == 'file.txt'
    grep = functions['grep_chat_files']
    assert 'server-file' in run(grep(pattern='server', **forged))
    assert 'server-library' not in run(grep(pattern='server', file_id=member))
    view = tools['view_file']['callable']
    assert 'server-file' in run(view(file_id=key))
    assert ('server-library' in run(view(file_id=member))) == (knowledge and not chat.env.ENABLE_KB_EXEC)
    query = functions['query_chat_files']
    assert 'error' in run(query(query='q', file_id=member)) and not vector.await_count
    vector.side_effect = None
    hits = [dict(file_id=member), dict(file_id=key, source='forged')]
    vector.return_value = dict(documents=[['hidden', 'live']], metadatas=[hits], distances=[[1, 2]])
    raw = run(query(query='q', count=1, **forged))
    assert json.loads(raw) == [dict(file_id=key, source='file.txt', distance=2, content='live')]
    sources = chat.mw.get_citation_source_from_tool_result('query_chat_files', {}, raw, restricted=True)
    assert sources[0]['source'] == dict(id=key, name='file.txt', type='file')
    vector.return_value['documents'] = [['misaligned']]
    assert json.loads(run(query(query='q', file_id=key))) == []


def test_chat_files_require_permission_and_fresh_attachment_even_without_choices(world, retrieval, history, denied):
    model, key, refs, owner, _ = retrieval
    config = model['info']['meta']
    config.update(capabilities=dict(file_context=False), builtinTools=dict(knowledge=False))
    files = [dict(refs[2], context='full')]

    def tools(target='next'):
        turn = dict(files=files, user_message_id=target)
        return chat._payload(dict(world, turn=turn), model, history)[1]['tools']

    denied['chat', 'file_upload'] = True
    assert run(chat.chats.Chats.upsert_message_to_chat_by_id_and_message_id(history, 'first', {'files': files}))
    assert 'server-file' in run(tools('first')['query_chat_files']['callable'](query='q'))
    assert (CHAT | VIEWS).isdisjoint(tools())
    assert run(chat.chats.Chats.upsert_message_to_chat_by_id_and_message_id(history, 'next', {'files': files}))
    assert 'server-file' in run(tools()['view_file']['callable'](file_id=key))
    for group, flag, value in [
        ('capabilities', 'file_context', True),
        ('capabilities', 'file_upload', False),
        ('builtinTools', 'files', False),
    ]:
        config[group][flag] = value
        assert (CHAT | VIEWS).isdisjoint(tools())
        config[group][flag] = not value
    denied['chat', 'file_upload'] = False
    assert (CHAT | VIEWS).isdisjoint(tools())
    denied['chat', 'file_upload'] = True
    chat._transfer(key, owner.id, chat.File)
    assert (CHAT | VIEWS).isdisjoint(tools())


def test_folder_member_view_hides_storage_failure_and_recovers(world, retrieval, history, monkeypatch):
    model, key, _, _, _ = retrieval
    monkeypatch.setattr(chat.env, 'ENABLE_KB_EXEC', False)
    member = run(chat.knowledge.Knowledges.get_files_by_id(key))[0].id
    tools = chat._payload(world, model, history)[1]['tools']
    assert CHAT.isdisjoint(tools)

    def fail(_conn, _cursor, sql, *_):
        if 'file.data' in sql:
            raise RuntimeError('private failure')

    for name in VIEWS:
        view = tools[name]['callable']
        with chat.test_agents._observe(fail):
            raw = run(view(file_id=member))
        assert 'error' in raw and 'private' not in raw and member not in raw
        assert 'server-library' in run(view(file_id=member))


def test_bundled_and_plain_keep_file_reads_outside_attachment(world, agent, made, retrieval, monkeypatch, denied):
    _, key, refs, _, _ = retrieval
    monkeypatch.setattr(chat.env, 'ENABLE_KB_EXEC', False)
    denied['chat', 'file_upload'] = True
    bound = chat._row(made, world['caller'], base=agent.base_model_id, meta={'knowledge': refs})
    models = chat._get(world)
    member = run(chat.knowledge.Knowledges.get_files_by_id(key))[0].id
    for model in (models[bound.id], models[agent.base_model_id]):
        model['info']['meta']['capabilities'] = dict(file_context=False)
        tools = chat._payload(dict(world, turn=dict(files=[refs[2]])), model)[1]['tools']
        assert CHAT | VIEWS <= tools.keys()
        for name in VIEWS:
            assert 'server-library' in run(tools[name]['callable'](file_id=member))


def test_parallel_file_attachments_do_not_cross_chat_tools(world, agent, libraries, denied):
    model, key, _, other, _, member, _, _ = libraries
    for target in (agent.id, agent.base_model_id):
        run(chat.AccessGrants.set_access_grants('model', target, [chat.test_models_access_update._read(other.id)]))
    denied['chat', 'file_upload'] = True
    model['info']['meta'].update(capabilities=dict(file_context=False), builtinTools=dict(knowledge=False))

    async def call(user, attached, excluded):
        files = [dict(type='file', id=attached, context='full')]
        turn = dict(files=files, user_message_id=None, user_message=None)
        _, meta, _ = await chat._chat(dict(world, caller=user, turn=turn), model)
        tools = meta['tools']
        contents = await gather(
            tools['view_file']['callable'](file_id=attached),
            tools['list_chat_files']['callable'](),
            tools['grep_chat_files']['callable'](pattern='server'),
            tools['query_chat_files']['callable'](query='q'),
        )
        assert all(attached in raw and excluded not in raw for raw in contents)
        assert 'error' in await tools['view_file']['callable'](file_id=excluded)

    async def together():
        await gather(call(world['caller'], key, member), call(other, member, key))

    run(together())


def test_file_citations_distinguish_namesakes_and_reuse_ids_across_tools(libraries, denied, monkeypatch):
    model, key, _, _, _, member, excluded, attached = libraries
    monkeypatch.setattr(chat.env, 'ENABLE_KB_EXEC', False)
    denied['chat', 'file_upload'] = True
    model['info']['meta']['capabilities'] = dict(file_context=False)
    with chat.engine.begin() as db:
        db.execute(chat.update(chat.File).filter_by(id=member).values(filename='file.txt'))
    tools = attached(*(dict(type='file', id=fid, context='full') for fid in (key, member)))
    results = []
    for name in sorted(VIEWS):
        read = tools[name]['callable']
        assert not chat.mw.get_citation_source_from_tool_result(name, {}, run(read(file_id=excluded)), restricted=True)
        results.extend((name, run(read(file_id=fid))) for fid in (key, member))
    for name in ('query_knowledge_files', 'query_chat_files'):
        results.append((name, run(tools[name]['callable'](query='q'))))

    sources = []
    for name, raw in results:
        original = chat.mw.get_citation_source_from_tool_result(name, {}, raw)
        assert all(m['source'] == m['name'] == 'file.txt' for s in original for m in s['metadata'])
        sources.extend(chat.mw.get_citation_source_from_tool_result(name, {}, raw, restricted=True))
    numbers = {}
    markers = chat.mw.get_source_context(sources, numbers)
    assert numbers == {f'file:{key}': 1, f'file:{member}': 2}
    for number, fid, body in [(1, key, 'server-file'), (2, member, 'server-library')]:
        docs = [s for s in sources if s['source'] == dict(type='file', id=fid, name='file.txt')]
        metadata = dict(file_id=fid, source=f'file:{fid}', name=f'file.txt (file:{fid})')
        assert len(docs) == 4 and all(s['metadata'] == [metadata] and s['document'] == [body] for s in docs)
        tag = f'<source id="{number}" name="file.txt" resource-type="file" resource-id="{fid}">{body}</source>'
        assert markers.count(tag) == 4
