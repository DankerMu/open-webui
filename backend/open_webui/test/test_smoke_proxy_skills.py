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
