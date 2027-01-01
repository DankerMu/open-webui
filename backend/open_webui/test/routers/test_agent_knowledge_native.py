import json
from asyncio import run
from types import SimpleNamespace

import pytest
from open_webui.retrieval import utils
from open_webui.retrieval.utils import query_collection
from open_webui.test.routers import test_agent_knowledge as chat

world, made, denied, agent = chat.world, chat.made, chat.denied, chat.agent
selection, retrieval = chat.selection, chat.retrieval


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
