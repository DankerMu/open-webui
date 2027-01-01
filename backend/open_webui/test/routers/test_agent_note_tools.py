"""Note tools bound by real chat requests, including the editor's automatic tools."""

import json
from asyncio import gather, run

import pytest
from open_webui.models.notes import NoteForm, Notes
from open_webui.test.routers import test_agent_knowledge as chat
from open_webui.tools import builtin

world, made, denied, agent, kb_exec = chat.world, chat.made, chat.denied, chat.agent, chat.kb_exec
READERS = chat.NOTE_READERS
FORGED = dict(__scope__=None, __user__={'role': 'admin'})


@pytest.fixture
def notebook(world, made, agent, denied, request, monkeypatch):
    denied['features', 'notes'] = True
    chat._flags(monkeypatch, {'notes.enable': True})
    caller, other = world['caller'], chat._user(made)
    for target in (agent.id, agent.base_model_id):
        run(chat.AccessGrants.set_access_grants('model', target, [chat.test_models_access_update._read(other.id)]))

    def add(owner, reader, name):
        form = NoteForm(
            title=name,
            data={'content': {'md': f'{name}-body'}},
            access_grants=[chat.test_models_access_update._read(reader.id)],
        )
        note = run(Notes.insert_new_note(owner.id, form))
        request.addfinalizer(lambda: run(Notes.delete_note_by_id(note.id)))
        return note

    first = add(other, caller, 'chosen')
    for title in ('one', 'two'):
        add(caller, other, title)
    last = add(caller, other, 'private')
    return chat._get(world)[agent.id], other, first, last


def _ref(note):
    return dict(type='note', id=note.id)


def _attached(world, model, *notes, chat_id=''):
    files = [_ref(n) for n in notes]
    turn = dict(files=files, user_message_id=None, user_message=None)
    if chat_id:
        assert run(chat.chats.Chats.upsert_message_to_chat_by_id_and_message_id(chat_id, 'ask', {'files': files}))
        turn['user_message_id'] = 'ask'
    return chat._payload(dict(world, turn=turn), model, chat_id)[1]['tools']


@pytest.mark.parametrize('knowledge,notes', [(True, False), (False, True), (True, True)])
def test_parallel_note_requests_bind_both_reader_groups(world, agent, notebook, kb_exec, knowledge, notes):
    model, other, first, last = notebook
    model['info']['meta']['builtinTools'] = dict(knowledge=knowledge, notes=notes)

    async def together():
        return await gather(chat._chat(world.copy(), model), chat._chat(dict(world, caller=other), model))

    for _, meta, _ in run(together()):
        assert READERS.isdisjoint(meta['tools'])
        assert ('write_note' in meta['tools']) == notes
    chat.test_agents._save(world['caller'], agent.id, [_ref(first)])
    chat.test_agents._save(other, agent.id, [_ref(last)])
    for (_, meta, _), chosen, excluded in zip(run(together()), (first, last), (last, first), strict=True):
        tools = meta['tools']
        assert READERS.intersection(tools) == (READERS if notes else {'view_note'})
        view = tools['view_note']['callable']
        assert json.loads(run(view(note_id=chosen.id)))['content'] == chosen.title + '-body'
        assert json.loads(run(view(note_id=excluded.id, **FORGED))) == {'error': 'Note not found'}
        if notes:
            search = tools['search_notes']['callable']
            # Three newer matches would exhaust the original search window for the first caller.
            expected = dict(
                id=chosen.id, title=chosen.title, snippet=chosen.title + '-body', updated_at=chosen.updated_at
            )
            assert json.loads(run(search(query='body', count=1, **FORGED))) == [expected]
            assert json.loads(run(search(query=''))) == [expected]
            assert json.loads(run(search(query=excluded.title))) == []
            assert json.loads(run(search(query='', count=0))) == []
            assert json.loads(run(search(query='', start_timestamp=chosen.updated_at // 1_000_000_000 + 1))) == []


@pytest.fixture
def notifications(monkeypatch):
    emit, publish = chat.AsyncMock(), chat.AsyncMock()
    monkeypatch.setattr(builtin.sio, 'emit', emit)
    monkeypatch.setattr(builtin, 'publish_event', publish)
    return emit, publish


@pytest.mark.parametrize('editor', [False, True])
def test_only_attached_note_can_be_read_or_changed_even_in_another_notes_chat(
    world, notebook, request, editor, notifications
):
    model, _, first, last = notebook
    key = ''
    if editor:
        model['info']['meta']['builtinTools'] = dict(knowledge=False, notes=False)
        message = dict(id='ask', role='user', content='rewrite')
        form = chat.chats.ChatForm(chat={'history': {'messages': {'ask': message}, 'currentId': 'ask'}})
        meta = dict(internal=True, type='note', note_id=last.id)
        key = run(
            chat.chats.Chats.insert_new_chat(chat._unique('note'), world['caller'].id, form, internal_meta=meta)
        ).id
        request.addfinalizer(lambda: run(chat.chats.Chats.delete_chat_by_id(key)))
    assert READERS.isdisjoint(_attached(world, model, chat_id=key))
    tools = _attached(world, model, first, chat_id=key)
    view, edit = (tools[name]['callable'] for name in ('view_note', 'replace_note_content'))
    assert json.loads(run(tools['search_notes']['callable'](query='body')))[0]['id'] == first.id
    assert 'chosen-body' in run(view(note_id=first.id))
    emit, publish = notifications
    patch = dict(action='replace_range', start=0, end=6, content='edited')
    with chat._SelectRecorder() as sql:
        assert json.loads(run(view(note_id=last.id))) == {'error': 'Note not found'}
        for op in (None, dict(patch, end=500), dict(patch, expected='privat'), dict(patch, expected='wrong')):
            args = dict(operations=[op]) if op else dict(content='overwrite')
            for target in (last.id, 'missing', None):
                raw = run(edit(note_id=target, title='overwritten', **args, **FORGED))
                assert json.loads(raw) == {'error': 'Note not found', 'code': 'not_found'}
    assert not any('note.data' in stmt for stmt in sql.statements)
    assert run(Notes.get_note_by_id(last.id)) == last
    assert json.loads(run(edit(note_id=first.id, content='no')))['code'] == 'write_access_denied'
    assert run(Notes.get_note_by_id(first.id)) == first
    read = chat.test_models_access_update._read(world['caller'].id)
    run(chat.AccessGrants.set_access_grants('note', first.id, [read, dict(read, permission='write')]))
    assert (
        json.loads(run(edit(note_id=first.id, operations=[dict(patch, expected='wrong')])))['code']
        == 'expected_mismatch'
    )
    assert not emit.await_count and not publish.await_count
    updated = json.loads(run(edit(note_id=first.id, operations=[dict(patch, expected='chosen')])))
    assert updated['status'] == 'success' and updated['title'] == 'chosen'
    assert run(Notes.get_note_by_id(first.id)).data['content']['md'] == 'edited-body'
    assert emit.await_count == publish.await_count == 1
    assert emit.await_args.kwargs['to'] == f'note:{first.id}' and publish.await_args.kwargs['subject_id'] == first.id


def test_note_tools_recheck_access_before_loading_content(world, notebook, denied, notifications):
    model, _, first, _ = notebook
    tools = _attached(world, model, first)
    view, edit, search = (tools[name]['callable'] for name in ('view_note', 'replace_note_content', 'search_notes'))
    read = chat.test_models_access_update._read(world['caller'].id)
    write = dict(read, permission='write')

    def blocked():
        with chat._SelectRecorder() as sql:
            results = [
                run(view(note_id=first.id, **FORGED)),
                run(edit(note_id=first.id, content='bad', **FORGED)),
                run(search(query='body')),
            ]
            assert all('error' in json.loads(raw) for raw in results[:2])
            assert json.loads(results[2]) == [] or 'error' in json.loads(results[2])
            assert all('private' not in raw and 'chosen' not in raw for raw in results)
        assert not any('note.data' in stmt for stmt in sql.statements)
        assert not any(mock.await_count for mock in notifications)

    run(chat.AccessGrants.set_access_grants('note', first.id, [write]))
    blocked()
    run(chat.AccessGrants.set_access_grants('note', first.id, [read, write]))
    denied['features', 'notes'] = False
    blocked()
    denied['features', 'notes'] = True

    def fail(_conn, _cursor, sql, *_):
        if 'access_grant' in sql:
            raise RuntimeError('private failure')

    with chat.test_agents._observe(fail):
        blocked()
    assert 'chosen-body' in run(view(note_id=first.id))
    assert run(Notes.get_note_by_id(first.id)).data == first.data


def test_plain_and_bundled_models_keep_unselected_note_tools(world, made, agent, notebook, notifications):
    _, _, first, last = notebook
    bundled = chat._row(made, world['caller'], base=agent.base_model_id, meta={'knowledge': [_ref(first)]})
    models = chat._get(world)
    for model in (models[bundled.id], models[agent.base_model_id]):
        tools = _attached(world, model, first)
        assert last.id in run(tools['search_notes']['callable'](query='private'))
        assert 'private-body' in run(tools['view_note']['callable'](note_id=last.id))
        raw = run(tools['replace_note_content']['callable'](note_id=last.id, content='private-body edited'))
        assert json.loads(raw)['status'] == 'success'
