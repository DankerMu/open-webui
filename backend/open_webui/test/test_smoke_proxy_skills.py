"""Exercise the gateway skill matrix at HTTP and harness SQLite boundaries."""

import hashlib
import http.client
import io
import json
import logging
import runpy
import secrets
import signal
import sqlite3
import zipfile
from contextlib import closing
from pathlib import Path
from types import SimpleNamespace

import pytest

ROOT = Path(__file__).resolve().parents[3]
PREFIX = '/api/v1/ocu/skills'


@pytest.fixture
def gateway(tmp_path, monkeypatch):
    monkeypatch.syspath_prepend(str(ROOT / 'scripts'))
    smoke = runpy.run_path(str(ROOT / 'scripts/smoke-proxy.py'))['Smoke']()
    smoke.root = tmp_path.resolve()
    smoke.owner_id = 'uploader'
    smoke.created['foreign'] = 'reader'
    smoke.foreign_email_raw = 'reader@harness.local'
    smoke.proxy_port = 8123
    smoke.owner_cookie, smoke.foreign_cookie, smoke.admin_cookie, key = (secrets.token_hex(20) for _ in range(4))
    monkeypatch.setenv('OCU_INTERNAL_TOKEN', key)
    database = smoke.root / '.run/data/webui.db'
    monkeypatch.setenv('DATA_DIR', str(database.parent))
    database.parent.mkdir(parents=True)
    with closing(sqlite3.connect(database)) as db:
        db.executescript('CREATE TABLE ocu_skill_name_owner(name, owner_id); CREATE TABLE ocu_skill(name);')
        db.execute("INSERT INTO ocu_skill_name_owner VALUES ('sentinel', 'uploader')")
        db.commit()
        requests = []
        responses = []

        def send(conn, method, path, body=None, headers=None):
            requests.append((conn.port, method, path, headers, body))

        def receive(_conn):
            reply = responses.pop(0)
            if isinstance(reply, Exception):
                raise reply
            status, headers, body = reply() if callable(reply) else reply
            response = io.BytesIO(body if isinstance(body, bytes) else json.dumps(body).encode())
            response.status = status
            response.getheaders = lambda: headers
            return response

        monkeypatch.setattr(http.client.HTTPConnection, 'request', send)
        monkeypatch.setattr(http.client.HTTPConnection, 'getresponse', receive)
        yield smoke, key, requests, responses, db


def queue_skill_responses(gateway, fault):
    smoke, key, requests, responses, db = gateway
    name = smoke.skills.name
    other = {'name': 'existing'}
    item = {'name': name, 'category': 'user', 'generation': 'a' * 32}

    def upload():
        archive = requests[-1][-1]
        with zipfile.ZipFile(io.BytesIO(archive)) as package:
            text = package.read('SKILL.md').decode()
        assert f'name: {name}\n' in text
        item['description'] = text.split('description: ')[1].splitlines()[0]
        item['zip_sha256'] = '0' * 64 if fault == 'bad-digest' else hashlib.sha256(archive).hexdigest()
        db.execute('INSERT INTO ocu_skill_name_owner VALUES (?, ?)', (name, smoke.owner_id))
        db.commit()
        return 200, [], dict(item)

    def config(enabled):
        return 200, [], {'email': smoke.foreign_email_raw, 'enabled_skills': [other, item] if enabled else [other]}

    def download():
        attachment = ('Content-Disposition', f'attachment; filename="{name}.zip"')
        return 200, [('Content-Type', 'application/zip'), attachment], requests[1][-1]

    responses.extend([config(False), upload])
    for enabled in (False, True, False, True, False, True, False):
        responses.extend([(200, [], {}), config(enabled), download])
    responses[-1] = (404, [('Content-Type', 'application/json')], {'detail': 'missing'})
    if fault == 'duplicate':
        responses[6][2]['enabled_skills'].append(item)
    if fault == 'stale':
        responses[-2] = config(True)
    if fault == 'wrong-zip':
        responses[4] = lambda: (*download()[:2], b'wrong')
    if fault == 'denied-zip':
        responses[-1] = lambda: (404, [], download()[-1])
    if fault == 'leak':
        responses[4] = lambda: (200, [*download()[1], ('Echo', key)], download()[-1])


@pytest.mark.parametrize('fault', ['bad-digest', 'duplicate', 'stale', 'wrong-zip', 'denied-zip', 'leak'])
def test_gateway_evidence_rejects_invalid_responses(gateway, fault):
    from smoke_proxy_support import Fail

    smoke, key, *_ = gateway
    queue_skill_responses(gateway, fault)
    with pytest.raises(Fail) as error:
        smoke.skills.run()
    assert key not in str(error.value)


def test_direct_registry_and_session_download_follow_different_states(gateway):
    smoke, key, requests, responses, db = gateway
    name = smoke.skills.name
    queue_skill_responses(gateway, None)
    responses.append((200, [], True))
    smoke.skills.run()
    failures = []
    smoke.skills.cleanup(failures)
    assert not failures and not responses
    assert db.execute('SELECT name FROM ocu_skill_name_owner').fetchall() == [('sentinel',)]
    assert requests[1][:3] == (8080, 'POST', f'{PREFIX}/upload')
    assert requests[1][3]['Cookie'] == smoke.owner_cookie
    assert requests[-1][:3] == (8080, 'DELETE', f'{PREFIX}/{name}')
    assert requests[-1][3]['Cookie'] == smoke.owner_cookie
    for port, method, path, headers, _ in [requests[0], *requests[3:-1:3]]:
        assert (port, method, path) == (8080, 'GET', f'{PREFIX}/api/internal/user-config/{smoke.foreign_email_raw}')
        assert headers == {'X-Internal-Api-Key': key}
    grant = {'principal_type': 'user', 'principal_id': 'reader', 'permission': 'read'}
    access = ('POST', f'{PREFIX}/{name}/access')
    install = ('PUT', f'/api/v1/skill-center/uploaded/{name}/install')
    toggle = ('POST', f'{PREFIX}/{name}/toggle')
    steps = [
        (access, {'access_grants': [grant]}),
        (install, {'added': True}),
        (toggle, {'enabled': False}),
        (toggle, {'enabled': True}),
        (install, {'added': False}),
        (install, {'added': True}),
        (access, {'access_grants': []}),
    ]
    for change, (operation, data) in zip(requests[2:-1:3], steps, strict=True):
        assert change[0] == smoke.proxy_port and change[1:3] == operation and json.loads(change[-1]) == data
        assert change[3]['Cookie'] == (smoke.admin_cookie if operation == access else smoke.foreign_cookie)
        assert 'X-Internal-Api-Key' not in change[3]
    for port, method, path, headers, _ in requests[4:-1:3]:
        assert (port, method, path) == (smoke.proxy_port, 'GET', f'{PREFIX}/{name}/download')
        assert headers == {'Cookie': smoke.foreign_cookie}


def test_confirmed_upload_requires_confirmed_deletion(gateway):
    smoke, _, _, responses, db = gateway
    queue_skill_responses(gateway, None)
    responses.append((404, [], {}))
    smoke.skills.run()
    failures = []
    smoke.skills.cleanup(failures)
    assert failures
    assert db.execute('SELECT name FROM ocu_skill_name_owner WHERE name=?', (smoke.skills.name,)).fetchone()


@pytest.mark.parametrize('fault', ['lost-upload-response', 'foreign-reservation', 'live', 'delete-error'])
def test_interrupted_upload_only_retires_own_unused_name(gateway, fault):
    smoke, key, requests, responses, db = gateway
    from smoke_proxy_support import Fail

    name = smoke.skills.name
    owner = 'someone-else' if fault == 'foreign-reservation' else smoke.owner_id
    db.execute('INSERT INTO ocu_skill_name_owner VALUES (?, ?)', (name, owner))
    if fault == 'live':
        db.execute('INSERT INTO ocu_skill VALUES (?)', (name,))
    db.commit()
    replies = {'foreign-reservation': 404, 'delete-error': 500}
    responses.extend(
        [
            (200, [], {'email': smoke.foreign_email_raw, 'enabled_skills': []}),
            OSError(key),
            (replies.get(fault, 200), [], True),
        ]
    )
    with pytest.raises(Fail) as error:
        smoke.skills.run()
    failures = []
    smoke.skills.cleanup(failures)
    assert key not in str(error.value) + str(failures)
    assert bool(failures) == (fault in ('live', 'delete-error'))
    assert requests[-1][1:3] == ('DELETE', f'{PREFIX}/{name}')
    names = db.execute('SELECT name FROM ocu_skill_name_owner ORDER BY rowid').fetchall()
    assert names == ([('sentinel',)] if fault == 'lost-upload-response' else [('sentinel',), (name,)])


@pytest.mark.parametrize('interrupt', [signal.SIGINT, signal.SIGTERM, signal.SIGHUP])
def test_upload_finishes_before_interrupted_lifecycle_cleans_up(gateway, interrupt):
    from smoke_proxy_support import run_owned_lifecycle

    smoke, _, requests, responses, db = gateway
    name = smoke.skills.name
    events, failures = [], []

    def commit():
        db.execute('INSERT INTO ocu_skill_name_owner VALUES (?, ?)', (name, smoke.owner_id))
        db.execute('INSERT INTO ocu_skill VALUES (?)', (name,))
        db.commit()
        events.append('commit')

    def upload():
        assert requests[-1][1:3] == ('POST', f'{PREFIX}/upload') and requests[-1][-1]
        signal.raise_signal(interrupt)
        commit()
        return 200, [], {}

    def delete():
        assert requests[-1][1:3] == ('DELETE', f'{PREFIX}/{name}')
        events.append('delete')
        removed = db.execute('DELETE FROM ocu_skill WHERE name=?', (name,)).rowcount
        db.commit()
        return (200 if removed else 404), [], bool(removed)

    responses.extend([(200, [], {'email': smoke.foreign_email_raw, 'enabled_skills': []}), upload, delete])
    harness = SimpleNamespace(
        run=smoke.skills.run,
        cleanup_data=lambda: smoke.skills.cleanup(failures),
        cleanup_procs=smoke.cleanup_procs,
        assert_sentinel=smoke.assert_sentinel,
        scratch=None,
        secrets=smoke.secrets,
    )
    handlers = {sig: signal.getsignal(sig) for sig in (signal.SIGINT, signal.SIGTERM, signal.SIGHUP)}
    mask = signal.pthread_sigmask(signal.SIG_UNBLOCK, {interrupt})
    try:
        assert run_owned_lifecycle(harness, logging.getLogger(__name__)) == 130
        assert signal.pthread_sigmask(signal.SIG_BLOCK, set()) == mask - {interrupt}
    finally:
        signal.pthread_sigmask(signal.SIG_SETMASK, mask)
        for sig, handler in handlers.items():
            signal.signal(sig, handler)
    if 'commit' not in events:
        commit()  # WebUI finishes its POST even if the client abandoned the response.
    assert events == ['commit', 'delete'] and not failures
    assert db.execute('SELECT name FROM ocu_skill').fetchall() == []
    assert db.execute('SELECT name FROM ocu_skill_name_owner').fetchall() == [('sentinel',)]


def session_reply(name, archive, readable):
    if not readable:
        return 404, [], {}
    return (
        200,
        [('Content-Type', 'application/zip'), ('Content-Disposition', f'attachment; filename="{name}.zip"')],
        archive[0],
    )


def package_reply(request, items, owner, db, fault, archive, generation):
    _, method, path, headers, body = request
    if path == f'{PREFIX}/upload':
        assert headers['Cookie'] == f'token={owner["token"]}'
        text = zipfile.ZipFile(io.BytesIO(body)).read('SKILL.md').decode()
        name = text.split('name: ')[1].splitlines()[0]
        items.append(
            dict(
                name=name,
                generation=generation,
                category='user',
                zip_sha256=hashlib.sha256(body).hexdigest(),
                description=text.split('description: ')[1].splitlines()[0],
            )
        )
        if fault == 'collision':
            return 409, [], {}
        db.execute(
            'INSERT INTO ocu_skill_name_owner VALUES (?, ?, ?)',
            (name, owner['id'], 'c' * 32 if fault == 'generation' else generation),
        )
        db.commit()
        archive.append(body)
        return 200, [], items[0]
    name = items[0]['name']
    if method == 'DELETE':
        assert path == f'{PREFIX}/{name}' and headers['Cookie'] == f'token={owner["token"]}'
        if fault == 'collision':
            return 404, [], {}
        residue = {
            'grant': "INSERT INTO access_grant VALUES ('ocu_skill', ?)",
            'addition': "INSERT INTO skill_user_install VALUES ('uploaded', ?)",
            'disable': 'INSERT INTO ocu_skill_user_disable VALUES (?)',
        }
        if fault in residue:
            db.execute(residue[fault], (name,))
            db.commit()
        return 200, [], True


def internal_reply(requests, items, downloads, key, archive, db, fault, generation):
    _, _, path, headers, _ = requests[-1]
    pair = f'?generation={generation}&zip_sha256={items[0]["zip_sha256"]}'
    previous = [row[1] for row in requests]
    if not headers:
        downloads.append(401)
    elif 'DELETE' in previous:
        assert path.endswith(pair) and headers == {'X-Internal-Api-Key': key}
        assert db.execute('SELECT 1 FROM ocu_skill_name_owner WHERE name=?', (items[0]['name'],)).fetchone()
        downloads.append(404)
    else:
        assert headers == {'X-Internal-Api-Key': key}
        downloads.append(200 if path.endswith(pair) else 409)
    if downloads[-1] == 200:
        return 200, [('Content-Type', 'application/zip')], b'wrong' if fault == 'wrong-bytes' else archive[0]
    return downloads[-1], [], archive[0] if fault == 'denied-bytes' else b''


@pytest.mark.parametrize(
    'fault',
    [None, 'collision', 'wrong-bytes', 'denied-bytes', 'grant', 'addition', 'disable', 'generation', 'interrupted'],
)
def test_employee_publication_uses_reader_identity_and_retires_only_clean_reservations(gateway, fault):
    from smoke_proxy_skills import EmployeeSmoke
    from smoke_proxy_support import Fail

    smoke, key, requests, responses, db = gateway
    actor = EmployeeSmoke({'role': 'admin', 'token': smoke.admin_cookie})
    actor.root = smoke.root
    db.executescript(
        'ALTER TABLE ocu_skill_name_owner ADD COLUMN generation;'
        'CREATE TABLE access_grant(resource_type, resource_id);'
        'CREATE TABLE skill_user_install(skill_kind, skill_key);'
        'CREATE TABLE ocu_skill_user_disable(skill_name);'
    )
    users, items, archive, downloads, mutations = [], [], [], [], []
    enabled = iter([False, False, False, True, False, True, False])
    readable = iter([False, True, True, True, True, False])
    generation = 'b' * 32

    def reply():
        port, method, path, headers, body = requests[-1]
        assert port == 8080
        if path == '/api/v1/auths/add':
            user = json.loads(body)
            assert user['role'] == 'user' and headers['Cookie'] == f'token={smoke.admin_cookie}'
            user.update(id=f'employee-{len(users)}', token=secrets.token_hex(24))
            users.append(user)
            return 200, [], user
        owner, reader = users
        if path.startswith('/api/v1/users/'):
            assert method == 'DELETE' and headers['Cookie'] == f'token={smoke.admin_cookie}'
            return 200, [], True
        if path.startswith(f'{PREFIX}/api/internal/user-config/'):
            assert path.endswith(reader['email']) and headers == {'X-Internal-Api-Key': key}
            return 200, [], {'email': reader['email'], 'enabled_skills': items if next(enabled) else []}
        if path == f'{PREFIX}/upload' or method == 'DELETE':
            return package_reply(requests[-1], items, owner, db, fault, archive, generation)
        name = items[0]['name']
        if path.startswith(f'{PREFIX}/api/internal/skills/{name}/download'):
            return internal_reply(requests, items, downloads, key, archive, db, fault, generation)
        if path == f'{PREFIX}/{name}/download':
            assert headers == {'Cookie': f'token={reader["token"]}'}
            return session_reply(name, archive, next(readable))
        payload = json.loads(body)
        session = owner if path.endswith('/publish') else reader
        assert headers['Cookie'] == f'token={session["token"]}'
        mutations.append((method, path, payload))
        if fault == 'interrupted':
            raise KeyboardInterrupt
        return 200, [], {'name': name, **payload}

    responses.extend([reply] * 48)
    if fault:
        with pytest.raises(KeyboardInterrupt if fault == 'interrupted' else Fail):
            actor.run()
    else:
        actor.run()
        name = items[0]['name']
        assert mutations == [
            ('POST', f'{PREFIX}/{name}/publish', {'published': True}),
            ('PUT', f'/api/v1/skill-center/uploaded/{name}/install', {'added': True}),
            ('POST', f'{PREFIX}/{name}/toggle', {'enabled': False}),
            ('POST', f'{PREFIX}/{name}/toggle', {'enabled': True}),
            ('POST', f'{PREFIX}/{name}/publish', {'published': False}),
        ]
        assert set(downloads) == {200, 401, 409, 404} and downloads.count(409) >= 2
        assert list(enabled) == list(readable) == []
    assert len(users) == 2 and users[0]['email'] != users[1]['email']
    assert sorted(r[2] for r in requests if r[2].startswith('/api/v1/users/')) == [
        '/api/v1/users/employee-0',
        '/api/v1/users/employee-1',
    ]
    names = db.execute('SELECT name FROM ocu_skill_name_owner ORDER BY rowid').fetchall()
    assert names[0] == ('sentinel',) and len(names) == 1 + (fault in ('grant', 'addition', 'disable', 'generation'))


@pytest.mark.parametrize('foreign', [False, True])
def test_lost_account_response_must_prove_identity_before_cleanup(gateway, foreign):
    from smoke_proxy_skills import EmployeeSmoke
    from smoke_proxy_support import Fail

    smoke, _, requests, responses, _ = gateway
    actor = EmployeeSmoke({'role': 'admin', 'token': smoke.admin_cookie})

    def recover():
        original = json.loads(requests[0][-1])
        assert requests[-1][2] == '/api/v1/auths/signin'
        assert json.loads(requests[-1][-1]) == {k: original[k] for k in ('email', 'password')}
        return 200, [], {'id': 'target', 'role': 'user', 'email': 'other' if foreign else original['email']}

    responses.extend([OSError(), recover, (200, [], True)])
    with pytest.raises(Fail):
        actor.run()
    assert [row[2] for row in requests if row[1] == 'DELETE'] == ([] if foreign else ['/api/v1/users/target'])
