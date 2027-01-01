import json
from asyncio import gather, run

import pytest
from open_webui.internal.db import engine
from open_webui.models import folders
from open_webui.models.access_grants import AccessGrants
from open_webui.models.knowledge import Knowledge, KnowledgeDirectory, KnowledgeFile, Knowledges
from open_webui.test.routers import test_agent_knowledge as chat
from open_webui.test.routers import test_agents, test_models_access_update
from open_webui.tools import knowledge_fs
from sqlalchemy import delete, update

world, made, denied, selection = chat.world, chat.made, chat.denied, chat.selection
agent, retrieval = chat.agent, chat.retrieval


@pytest.fixture
def libraries(world, retrieval, monkeypatch, request):
    monkeypatch.setattr('open_webui.env.ENABLE_KB_EXEC', True)
    model, key, refs, other, _ = retrieval
    uid = world['caller'].id
    library, member = chat._native_libraries(world, key, request)
    for target, parent, name in ((key, 'docs', 'api'), (library, 'other', 'hidden')):
        root = run(Knowledges.create_directory(target, parent, uid))
        child = run(Knowledges.create_directory(target, name, uid, root.id))
        assert run(Knowledges.move_file_to_directory(target, member, child.id))
        run(AccessGrants.set_access_grants('knowledge', target, [test_models_access_update._read(other.id)]))
    duplicate = chat.FileForm(id=chat._unique('alias'), path='', filename='file.txt', data={'content': 'other-body'})
    assert run(chat.Files.insert_new_file(uid, duplicate))
    assert run(Knowledges.add_file_to_knowledge_by_id(key, duplicate.id, uid))

    def attached(*files):
        turn = dict(user_message=None, user_message_id=None, files=list(files))
        return chat._payload(dict(world, turn=turn), model)[1]['tools']

    yield model, key, refs, other, library, member, duplicate.id, attached
    with engine.begin() as db:
        db.execute(delete(KnowledgeDirectory).where(KnowledgeDirectory.knowledge_id.in_([key, library])))
        db.execute(delete(KnowledgeFile).filter_by(file_id=duplicate.id))
        db.execute(delete(chat.File).filter_by(id=duplicate.id))


def _command(meta):
    tool = meta['tools']['kb_exec']
    assert list(tool['spec']['parameters']['properties']) == ['command']
    return tool['callable']


def test_command_paths_are_limited_to_the_callers_library(world, agent, libraries):
    model, first, _, other, second, member, duplicate, _ = libraries
    before = json.dumps(model)
    for target in (agent.id, agent.base_model_id):
        run(AccessGrants.set_access_grants('model', target, [test_models_access_update._read(other.id)]))

    async def together():
        return await gather(chat._chat(world.copy(), model), chat._chat(dict(world, caller=other), model))

    assert all('kb_exec' not in meta['tools'] for _, meta, _ in run(together()))
    for user, key in ((world['caller'], first), (other, second)):
        test_agents._save(user, agent.id, [dict(type='collection', id=key)])
    (_, a, _), (_, b, _) = run(together())
    left, right = _command(a), _command(b)
    _check_directory(left, first, second, 'docs', 'api', 'other', member)
    _check_directory(right, second, first, 'other', 'hidden', 'docs', member)
    assert run(left(command='cat file.txt')) == 'other-body'
    assert run(right(command='cat file.txt')) == 'server-file'
    assert run(right(command=f'head {first}')) == 'server-file'
    forged = dict(__scope__=None, __model_knowledge__=[], __user__={'role': 'admin', 'id': other.id})
    assert run(right(command=f'cat {duplicate}', **forged)) == f'File not found: {duplicate}'
    assert duplicate not in run(right(command='grep body', **forged))
    assert json.dumps(model) == before


def _check_directory(execute, selected, excluded, root, child, hidden, member):
    def query(command):
        result = run(execute(command=command))
        assert f'({excluded})' not in result and hidden + '/' not in result
        return result

    assert root + '/' in query('ls') and child + '/' in query(f'ls {root}/')
    assert selected in query(f'ls {selected}') and '2 directories, 2 files' in query('tree')
    assert 'member.txt' in query(f'tree {root}/')
    assert f'{root}/{child}/member.txt' in query('ls -a')
    assert member in query(f'find {root}/ "*.txt"')
    assert 'Total: 1 matches in 1 files' in query(f'grep -c server {root}/')
    assert 'server-library' in query(f'cat {root}/{child}/member.txt | grep server | head -1')
    assert query('grep -l library | wc -l') == '1'
    for command in ('ls', 'tree', 'find', 'grep server', 'cat'):
        suffix = ' *.txt' if command == 'find' else 'member.txt' if command == 'cat' else ''
        text = run(execute(command=f'{command} {hidden}/{suffix}'))
        assert member not in text and 'server-library' not in text


def test_one_file_does_not_expose_its_parent_or_siblings(world, libraries, monkeypatch):
    _, key, refs, _, library, member, _, tools = libraries
    assert 'kb_exec' not in tools(refs[1])
    execute = tools(refs[2])['kb_exec']['callable']
    assert run(execute(command='cat file.txt')) == 'server-file'
    assert run(execute(command=f'tail {key}')) == 'server-file'
    assert 'file.txt' in run(execute(command='stat file.txt'))
    for cmd in ('ls', 'ls -a', 'tree', 'grep server', 'find "*"'):
        text = run(execute(command=cmd))
        assert 'file.txt' in text and all(value not in text for value in (library, 'other/', member, 'member.txt'))
    with chat._SelectRecorder() as recorder:
        for ref in (member, 'member.txt', 'other/hidden/member.txt', '../member.txt'):
            assert run(execute(command=f'cat {ref}')) == f'File not found: {ref}'
            assert run(execute(command=f'stat {ref}')) == f'File not found: {ref}'
    assert not any('file.data' in sql for sql in recorder.statements)
    assert 'kb_exec' not in tools()
    assert run(tools(world['other'])['kb_exec']['callable'](command=f'cat {member}')) == 'server-library'
    monkeypatch.setattr(knowledge_fs, 'KB_EXEC_MAX_OUTPUT_CHARS', 6)
    assert run(execute(command='cat file.txt')).startswith('server\n[output truncated at 6 chars')


def test_command_respects_folder_delegation_and_tool_switches(world, libraries, request, monkeypatch):
    model, key, refs, owner, *_ = libraries
    chat._transfer(key, owner.id, Knowledge)
    folder = run(folders.Folders.insert_new_folder(owner.id, folders.FolderForm(name='folder', data={'files': refs})))
    request.addfinalizer(lambda: run(folders.Folders.delete_folder_by_id_and_user_id(folder.id, owner.id)))
    grant = test_models_access_update._read(world['caller'].id)
    run(AccessGrants.set_access_grants('folder', folder.id, [grant]))
    request.addfinalizer(lambda: run(AccessGrants.revoke_all_access('folder', folder.id)))

    def tools(selected):
        turn = dict(folder_id=folder.id, files=[])
        return chat._payload(dict(world, turn=turn), selected, 'temporary:t')[1].get('tools', {})

    execute = tools(model)['kb_exec']['callable']
    assert 'Library' in run(execute(command='ls'))
    assert run(execute(command='cat docs/api/member.txt')) == 'server-library'
    for group, flag in (('builtinTools', 'knowledge'), ('capabilities', 'builtin_tools')):
        model['info']['meta'][group] = {flag: False}
        assert 'kb_exec' not in tools(model)
        del model['info']['meta'][group]
    monkeypatch.setattr('open_webui.env.ENABLE_KB_EXEC', False)
    assert 'kb_exec' not in tools(model)


def test_personal_empty_scope_does_not_change_bundled_or_unbound_commands(world, agent, made, libraries):
    model, _, refs, *_ = libraries
    bound = test_models_access_update._row(made, world['caller'], base=agent.base_model_id, meta={'knowledge': refs})
    registry = chat._get(world)
    for target in (bound.id, agent.base_model_id):
        execute = _command(chat._payload(world, registry[target])[1])
        command = 'cat member.txt' if target == bound.id else 'cat docs/api/member.txt'
        assert run(execute(command=command)) == 'server-library'
    assert 'kb_exec' not in chat._payload(world, model)[1]['tools']
    test_agents._save(world['caller'], agent.id, refs[:1])
    assert run(_command(chat._payload(world, model)[1])(command='cat member.txt')) == 'server-library'


def test_overlapping_selections_count_one_file_once_but_keep_both_paths(world, agent, libraries):
    model, key, refs, _, library, member, duplicate, _ = libraries
    choices = [refs[0], dict(type='collection', id=library), dict(type='file', id=member)]
    test_agents._save(world['caller'], agent.id, choices)
    execute = _command(chat._payload(world, model)[1])
    assert run(execute(command='cat member.txt')) == 'server-library'
    assert run(execute(command='find "*.txt"')).count(member) == 1
    assert 'Total: 2 matches in 2 files' in run(execute(command='grep -c server'))
    assert run(execute(command='cat other/hidden/member.txt')) == 'server-library'
    assert run(execute(command='cat docs/api/member.txt')) == 'server-library'
    assert member not in run(execute(command=f'ls {key}'))
    ambiguous = run(execute(command='cat file.txt'))
    assert 'Ambiguous' in ambiguous and 'Use file ID' in ambiguous and key in ambiguous and duplicate in ambiguous
    for kb in (key, library):
        directory = run(Knowledges.create_directory(kb, 'other', world['caller'].id))
        if kb == library:
            assert run(Knowledges.remove_file_from_knowledge_by_id(key, duplicate))
            assert run(Knowledges.add_file_to_knowledge_by_id(kb, duplicate, world['caller'].id))
        assert run(Knowledges.move_file_to_directory(kb, duplicate, directory.id))
        assert run(execute(command='cat other/file.txt')) == 'other-body'
        original = next(d for d in run(Knowledges.get_directories(library)) if d.id != directory.id)
        assert run(Knowledges.move_file_to_directory(library, key, original.id))
        with chat._SelectRecorder() as recorder:
            assert 'Use file ID' in run(execute(command='cat other/file.txt'))
        assert not any('file.data' in sql for sql in recorder.statements)
        assert run(execute(command=f'cat {key}')) == 'server-file'
        assert run(execute(command=f'cat {duplicate}')) == 'other-body'
        assert run(Knowledges.move_file_to_directory(library, key))
    for command in ('ls other/', 'tree other/', 'find other/ "*"', 'grep body other/'):
        assert 'Ambiguous directory' in run(execute(command=command))
    with engine.begin() as db:
        db.execute(update(KnowledgeDirectory).filter_by(knowledge_id=key, name='api').values(name='hidden'))
        db.execute(update(KnowledgeDirectory).filter_by(knowledge_id=key, name='docs').values(name='other'))
    assert run(execute(command='cat other/hidden/member.txt')) == 'server-library'


@pytest.mark.parametrize('statement', ['FROM knowledge ', 'JOIN knowledge_file', 'FROM knowledge_directory'])
def test_incomplete_library_is_not_a_unique_match(world, libraries, statement):
    _, key, refs, *_, tools = libraries
    execute = tools(refs[0], world['other'])['kb_exec']['callable']

    def fail(_conn, _cursor, sql, params, *_):
        if statement in sql and key in params:
            raise RuntimeError('private library failure')

    with test_agents._observe(fail):
        for command in ('tree',) if 'directory' in statement else ('cat file.txt', 'tree', 'grep server'):
            assert run(execute(command=command)) == 'Error: Knowledge unavailable'
    assert 'Ambiguous' in run(execute(command='cat file.txt'))
    assert run(execute(command='tree')).count('2 directories, 2 files') == 2


@pytest.mark.parametrize('command', ['cat', 'grep'])
def test_only_matching_files_are_opened_and_membership_is_rechecked(world, libraries, monkeypatch, command):
    _, key, refs, _, _, member, _, tools = libraries
    execute = tools(refs[0], refs[2])['kb_exec']['callable']
    monkeypatch.setattr(knowledge_fs, 'KB_EXEC_MAX_GREP_FILES', 1)
    reads = []

    def observe(_conn, _cursor, sql, params, *_):
        if 'file.data' in sql:
            reads.append(params)
            if len(reads) == 2 and member in params:
                with engine.begin() as db:
                    db.execute(delete(KnowledgeFile).filter_by(knowledge_id=key, file_id=member))

    with test_agents._observe(observe):
        for name in ('ls -a', 'tree', 'find "*"'):
            assert 'member.txt' in run(execute(command=name))
        assert 'Too many files (3)' in run(execute(command='grep server')) and not reads
        assert 'server-library' in run(execute(command='grep server docs/'))
        query = f'cat {member}' if command == 'cat' else 'grep server docs/'
        assert 'server-library' not in run(execute(command=query))
    assert len(reads) == 2 and all(member in params for params in reads)
    assert not run(Knowledges.has_file(key, member))
    assert run(execute(command=f'cat {member}')) == f'File not found: {member}'
    monkeypatch.setattr(knowledge_fs, 'KB_EXEC_MAX_GREP_FILES', 2)
    assert 'server-library' not in run(execute(command='grep server'))
    assert run(execute(command=f'cat {key}')) == 'server-file'


@pytest.mark.parametrize('nested', [False, True])
def test_slash_in_directory_name_uses_the_displayed_path(world, libraries, nested):
    _, key, _, _, library, _, duplicate, tools = libraries
    uid = world['caller'].id
    flat = run(Knowledges.create_directory(library, '2026/12', uid))
    assert run(Knowledges.move_file_to_directory(library, key, flat.id))
    execute = tools(world['other'])['kb_exec']['callable']
    directories = ('ls 2026/12/', 'tree 2026/12/', 'find 2026/12/ "*"', 'grep server 2026/12/')
    if not nested:
        assert '2026/12/file.txt' in run(execute(command='ls -a'))
        assert run(execute(command='cat 2026/12/file.txt')) == 'server-file'
        assert all('file.txt' in run(execute(command=cmd)) for cmd in directories)
        return
    root = run(Knowledges.create_directory(library, '2026', uid))
    child = run(Knowledges.create_directory(library, '12', uid, root.id))
    assert run(Knowledges.add_file_to_knowledge_by_id(library, duplicate, uid, child.id))
    assert run(execute(command='ls -a')).count('2026/12/file.txt') == 2
    with chat._SelectRecorder() as recorder:
        for cmd in ('cat', 'head', 'tail', 'wc', 'stat', 'grep server', 'sed -n 1,1p'):
            assert 'Use file ID' in run(execute(command=f'{cmd} 2026/12/file.txt'))
        assert all('Ambiguous directory' in run(execute(command=cmd)) for cmd in directories)
    assert not any('file.data' in sql for sql in recorder.statements)
    assert run(execute(command=f'cat {key}')) == 'server-file'
    assert run(execute(command=f'cat {duplicate}')) == 'other-body'
