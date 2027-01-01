import json
from asyncio import run

import pytest
from open_webui.test.routers import test_agent_knowledge as chat

world, made, denied, agent = chat.world, chat.made, chat.denied, chat.agent
selection, retrieval = chat.selection, chat.retrieval


@pytest.mark.parametrize('case', ['refill', 'rank', 'citations'])
def test_native_query_limits_verified_hits_and_numbers_resources(world, retrieval, case, request):
    model, key, refs, _, vector = retrieval
    kb, other = chat.knowledge.Knowledges, world['other']['id']
    member = run(kb.get_files_by_id(key))[0].id
    assert run(kb.add_file_to_knowledge_by_id(other, key, world['caller'].id))
    request.addfinalizer(lambda: run(kb.remove_file_from_knowledge_by_id(other, key)))
    with chat.engine.begin() as db:
        db.execute(chat.update(chat.File).filter_by(id=member).values(filename='file.txt'))
        db.execute(chat.update(chat.notes.Note).filter_by(id=key).values(title='file.txt'))
    data = {
        key: [('old', other, 10), ('one', member, 3), ('shared', member, 2)],
        other: [('two', key, 9), ('shared', key, 6)],
    }

    def index(request, collection_names, k, **kwargs):
        rows = data[next(iter(collection_names))][:k]
        docs, ids, scores = zip(*rows, strict=True)
        return dict(documents=[docs], metadatas=[[dict(file_id=f) for f in ids]], distances=[scores])

    vector.side_effect = index
    libraries = [refs[0], dict(type='collection', id=other)]
    for items in [libraries, libraries[::-1]]:
        turn = dict(files=items + ([refs[1]] if case == 'citations' else []), user_message_id=None, user_message=None)
        tools = chat._payload(dict(world, turn=turn), model)[1]['tools']
        query = tools['query_knowledge_files']['callable']
        if case == 'refill':
            assert json.loads(run(query(query='q', knowledge_ids=[key], count=1)))[0]['content'] == 'one'
            data[key] = data[key][:1]
            assert json.loads(run(query(query='q', knowledge_ids=[key], count=1))) == []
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
