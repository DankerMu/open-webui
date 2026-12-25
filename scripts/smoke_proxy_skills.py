"""Compare a reader's session downloads with the direct WebUI registry."""

import hashlib
import io
import json
import logging
import os
import re
import secrets
import signal
import sqlite3
import sys
import zipfile
from contextlib import closing, contextmanager
from pathlib import Path
from urllib.parse import quote, urlsplit

from smoke_proxy_resources import assert_contained, values
from smoke_proxy_support import Fail, fail, http_raw

SKILLS = '/api/v1/ocu/skills'
DESCRIPTION = 'Gateway test package'
INTERRUPTS = {signal.SIGINT, signal.SIGTERM, signal.SIGHUP}


@contextmanager
def finish_write():
    mask = signal.pthread_sigmask(signal.SIG_BLOCK, INTERRUPTS)
    try:
        yield
    finally:
        signal.pthread_sigmask(signal.SIG_SETMASK, mask)


class SkillJudge:
    def __init__(self, smoke):
        self.smoke = smoke
        self.name = 'proxy-' + secrets.token_hex(16)
        self.path = f'{SKILLS}/{self.name}'
        self.delete_statuses = ()
        self.generation = None

    def _request(self, port, method, path, headers, body=None, expected=(200,)):
        # No redirects or inherited proxy configuration, especially on the private hop.
        status, response_headers, raw = http_raw('127.0.0.1', port, method, path, headers=headers, body=body)
        assert_contained(self.smoke, response_headers, raw)
        if status not in expected:
            fail(f'skill {method} expected {expected}, got HTTP {status}')
        return status, response_headers, raw

    def _registry(self):
        email = self.smoke.foreign_email_raw
        _, _, raw = self._request(
            self.backend,
            'GET',
            f'{SKILLS}/api/internal/user-config/{quote(email, safe="@.")}',
            {'X-Internal-Api-Key': self.key},
        )
        payload = json.loads(raw)
        if payload.get('email') != email or not isinstance(payload.get('enabled_skills'), list):
            fail('unexpected reader registry response')
        return payload['enabled_skills']

    def _check_registry(self, enabled):
        entries = self._registry()
        matching = [row for row in entries if row['name'] == self.name]
        if [row for row in entries if row['name'] != self.name] != self.baseline:
            fail('reader registry changed unrelated skills')
        if len(matching) != int(enabled):
            fail('reader registry membership mismatch')
        if enabled:
            generation = self.generation or matching[0].get('generation', '')
            if not re.fullmatch('[0-9a-f]{32}', generation):
                fail('invalid reader registry generation')
            if matching[0] != {
                'name': self.name,
                'description': DESCRIPTION,
                'category': 'user',
                'generation': generation,
                'zip_sha256': hashlib.sha256(self.archive).hexdigest(),
            }:
                fail('reader registry package identity mismatch')
            self.generation, self.digest = generation, matching[0]['zip_sha256']

    def _download(self, readable):
        _, headers, raw = self._request(
            self.smoke.proxy_port,
            'GET',
            f'{self.path}/download',
            {'Cookie': self.smoke.foreign_cookie},
            expected=(200,) if readable else (404,),
        )
        self._check_zip(headers, raw, readable)
        if readable and values(headers, 'content-disposition') != [f'attachment; filename="{self.name}.zip"']:
            fail('session download filename mismatch')

    def _check_zip(self, headers, raw, readable):
        if not readable:
            if b'PK\x03\x04' in raw or 'application/zip' in values(headers, 'content-type'):
                fail('denied download returned file content')
            return
        if raw != self.archive or values(headers, 'content-type') != ['application/zip']:
            fail('download did not return the original ZIP')

    def _internal_download(self, *, deleted=False):
        path = f'{SKILLS}/api/internal/skills/{self.name}/download'
        generation = f'generation={self.generation}'
        digest = f'zip_sha256={self.digest}'
        pair = f'?{generation}&{digest}'
        auth = {'X-Internal-Api-Key': self.key}
        cases = (
            [(pair, auth, 404)]
            if deleted
            else [
                (pair, auth, 200),
                (pair, {}, 401),
                (f'?{generation}', auth, 409),
                (f'?{digest}', auth, 409),
                (f'?generation={int(self.generation, 16) ^ 1:032x}&{digest}', auth, 409),
                (f'?{generation}&zip_sha256={int(self.digest, 16) ^ 1:064x}', auth, 409),
            ]
        )
        for query, headers, expected in cases:
            _, received, raw = self._request(self.backend, 'GET', path + query, headers, expected=(expected,))
            self._check_zip(received, raw, expected == 200)
            if expected == 401 and raw:
                fail('unauthenticated registry download returned a body')

    def _upload(self):
        buffer = io.BytesIO()
        with zipfile.ZipFile(buffer, 'w') as package:
            package.writestr('SKILL.md', f'---\nname: {self.name}\ndescription: {DESCRIPTION}\n---\nTest.\n')
        self.archive = buffer.getvalue()
        # The fresh employee, never the admin, uploads and deletes. Even a name collision
        # cannot replace another user's package. Arm cleanup before a response can be lost.
        self.delete_statuses = (200, 404)
        # Let the bounded POST finish before cancellation can race its commit with DELETE.
        with finish_write():
            headers = {'Cookie': self.smoke.owner_cookie, 'Content-Type': 'application/zip'}
            self._request(self.backend, 'POST', f'{SKILLS}/upload', headers, self.archive)
            self.delete_statuses = (200,)

    def run(self, *, publication=False):
        smoke = self.smoke
        self.publication = publication
        self.backend = urlsplit(smoke.webui).port
        self.key = os.environ['OCU_INTERNAL_TOKEN']
        smoke.secrets.append(self.key)
        self.baseline = self._registry()
        self._upload()
        install = ('PUT', f'/api/v1/skill-center/uploaded/{self.name}/install', smoke.foreign_cookie)
        toggle = ('POST', f'{self.path}/toggle', smoke.foreign_cookie)
        steps = [
            ('add', install, {'added': True}, True, True),
            ('disable', toggle, {'enabled': False}, False, True),
            ('enable', toggle, {'enabled': True}, True, True),
        ]
        if publication:
            self._check_registry(False)
            self._download(False)
            publish = ('POST', f'{self.path}/publish', smoke.owner_cookie)
            steps.insert(0, ('publish', publish, {'published': True}, False, True))
            steps.append(('withdraw', publish, {'published': False}, False, False))
        else:
            grant = {'principal_type': 'user', 'principal_id': smoke.created['foreign'], 'permission': 'read'}
            access = ('POST', f'{self.path}/access', smoke.admin_cookie)
            steps.insert(0, ('grant', access, {'access_grants': [grant]}, False, True))
            steps.extend(
                [
                    ('remove', install, {'added': False}, False, True),
                    ('re-add', install, {'added': True}, True, True),
                    ('revoke', access, {'access_grants': []}, False, False),
                ]
            )
        for label, (method, path, cookie), data, enabled, readable in steps:
            logging.getLogger('smoke-proxy').info('skill registry and download: %s', label)
            headers = {'Cookie': cookie, 'Content-Type': 'application/json'}
            _, _, raw = self._request(smoke.proxy_port, method, path, headers, json.dumps(data).encode())
            if 'published' in data and json.loads(raw) != {'name': self.name, **data}:
                fail('unexpected publication result')
            self._check_registry(enabled)
            self._download(readable)
            if publication and label == 'add':
                self._internal_download()

    def cleanup(self, failures):
        if not self.delete_statuses:
            return
        try:
            status, _, body = self._request(
                self.backend, 'DELETE', self.path, {'Cookie': self.smoke.owner_cookie}, expected=self.delete_statuses
            )
            if status == 200:
                if json.loads(body) is not True:
                    fail('skill deletion not confirmed')
                try:
                    if self.publication and self.generation:
                        self._internal_download(deleted=True)
                finally:
                    self._retire_name()
        except Exception as exc:
            failures.append(f'skill cleanup {type(exc).__name__}')

    def _retire_name(self):
        # DELETE intentionally reserves the name. Remove only this fixture's unused
        # reservation in the owned harness DB, before the temporary employee is deleted.
        root = self.smoke.root / '.run/data'
        path = Path(os.environ['DATA_DIR']) / 'webui.db'
        if not path.is_relative_to(root) or path.resolve(strict=True) != path or path.stat().st_nlink != 1:
            fail('unsafe harness database path')
        with closing(sqlite3.connect(f'{path.as_uri()}?mode=rw', uri=True)) as db, db:
            if self.publication:
                residue = db.execute(
                    "SELECT 1 FROM access_grant WHERE resource_type='ocu_skill' AND resource_id=:name "
                    "UNION ALL SELECT 1 FROM skill_user_install WHERE skill_kind='uploaded' AND skill_key=:name "
                    'UNION ALL SELECT 1 FROM ocu_skill_user_disable WHERE skill_name=:name '
                    'UNION ALL SELECT 1 FROM ocu_skill_name_owner WHERE name=:name AND generation!=:generation',
                    {'name': self.name, 'generation': self.generation},
                ).fetchone()
                if residue:
                    fail('unexpected grant, preference or generation after employee package deletion')
            deleted = db.execute(
                'DELETE FROM ocu_skill_name_owner WHERE name=? AND owner_id=? '
                'AND NOT EXISTS (SELECT 1 FROM ocu_skill WHERE name=?)',
                (self.name, self.smoke.owner_id, self.name),
            )
            if deleted.rowcount != 1:
                fail('unused fixture reservation missing')


class EmployeeSmoke:
    """Direct WebUI round trip without starting a gateway or consulting an OCU checkout."""

    def __init__(self, admin):
        if admin.get('role') != 'admin' or not admin.get('token'):
            fail('expected the seed administrator session')
        self.root = Path(__file__).resolve().parents[1]
        self.proxy_port = 8080
        self.webui = f'http://127.0.0.1:{self.proxy_port}'
        self.admin_cookie = f'token={admin["token"]}'
        self.secrets = [admin['token']]
        self.users = []
        self.skills = SkillJudge(self)

    def _record_user(self, raw, email):
        user = json.loads(raw)
        if user.get('email') != email or user.get('role') != 'user' or not user.get('id') or user['id'] in self.users:
            fail('unexpected employee identity')
        self.users.append(user['id'])
        return user

    def _employee(self, role):
        email = f'{role}-{secrets.token_hex(16)}@harness.local'
        credentials = {'email': email, 'password': f'Smoke-{secrets.token_hex(20)}!'}
        headers = {'Cookie': self.admin_cookie, 'Content-Type': 'application/json'}
        form = {**credentials, 'name': role, 'role': 'user'}
        with finish_write():
            try:
                _, _, raw = self.skills._request(
                    self.proxy_port, 'POST', '/api/v1/auths/add', headers, json.dumps(form).encode()
                )
                user = self._record_user(raw, email)
            except (Fail, ValueError):
                # Recover a committed account after a lost response, proving ownership
                # by its one-use password rather than deleting a possible email collision.
                _, _, raw = self.skills._request(
                    self.proxy_port,
                    'POST',
                    '/api/v1/auths/signin',
                    {'Content-Type': 'application/json'},
                    json.dumps(credentials).encode(),
                )
                self._record_user(raw, email)
                raise
            self.secrets.extend([user['token'], credentials['password']])
            return user['id'], email, f'token={user["token"]}'

    def run(self):
        failures = []
        try:
            self.owner_id, _, self.owner_cookie = self._employee('uploader')
            _, self.foreign_email_raw, self.foreign_cookie = self._employee('reader')
            self.skills.run(publication=True)
        finally:
            with finish_write():
                self.skills.cleanup(failures)
                for uid in self.users:
                    try:
                        _, _, raw = self.skills._request(
                            self.proxy_port,
                            'DELETE',
                            f'/api/v1/users/{quote(uid, safe="")}',
                            {'Cookie': self.admin_cookie},
                        )
                        if json.loads(raw) is not True:
                            fail('employee deletion not confirmed')
                    except Exception as exc:
                        failures.append(f'employee cleanup {type(exc).__name__}')
                if failures:
                    fail(', '.join(failures))


def interrupt(_signum, _frame):
    # Both the foreground process group and the seed parent can signal this child.
    for sig in INTERRUPTS:
        signal.signal(sig, signal.SIG_IGN)
    raise KeyboardInterrupt


if __name__ == '__main__':
    logging.basicConfig(level=logging.INFO, format='%(message)s')
    for sig in INTERRUPTS:
        signal.signal(sig, interrupt)
    try:
        EmployeeSmoke(json.load(sys.stdin)).run()
    except KeyboardInterrupt:
        sys.exit(130)
    except Fail as exc:
        sys.exit(f'employee skill smoke failed: {exc}')
    except Exception as exc:
        sys.exit(f'employee skill smoke failed: {type(exc).__name__}')
    logging.info('employee skill smoke: registry, downloads and cleanup passed')
