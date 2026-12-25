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
import zipfile
from contextlib import closing
from pathlib import Path
from urllib.parse import quote, urlsplit

from smoke_proxy_resources import assert_contained, values
from smoke_proxy_support import fail, http_raw

SKILLS = '/api/v1/ocu/skills'
DESCRIPTION = 'Gateway test package'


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
            if self.generation is None:
                self.generation = matching[0].get('generation', '')
                if not re.fullmatch('[0-9a-f]{32}', self.generation):
                    fail('invalid reader registry generation')
            if matching[0] != {
                'name': self.name,
                'description': DESCRIPTION,
                'category': 'user',
                'generation': self.generation,
                'zip_sha256': hashlib.sha256(self.archive).hexdigest(),
            }:
                fail('reader registry package identity mismatch')

    def _download(self, readable):
        _, headers, raw = self._request(
            self.smoke.proxy_port,
            'GET',
            f'{self.path}/download',
            {'Cookie': self.smoke.foreign_cookie},
            expected=(200,) if readable else (404,),
        )
        if not readable:
            if b'PK\x03\x04' in raw or 'application/zip' in values(headers, 'content-type'):
                fail('revoked download returned file content')
            return
        if raw != self.archive or values(headers, 'content-type') != ['application/zip']:
            fail('session download did not return the original ZIP')
        if values(headers, 'content-disposition') != [f'attachment; filename="{self.name}.zip"']:
            fail('session download filename mismatch')

    def _upload(self):
        buffer = io.BytesIO()
        with zipfile.ZipFile(buffer, 'w') as package:
            package.writestr('SKILL.md', f'---\nname: {self.name}\ndescription: {DESCRIPTION}\n---\nTest.\n')
        self.archive = buffer.getvalue()
        # The fresh employee, never the admin, uploads and deletes. Even a name collision
        # cannot replace another user's package. Arm cleanup before a response can be lost.
        self.delete_statuses = (200, 404)
        # Let the bounded POST finish before cancellation can race its commit with DELETE.
        mask = signal.pthread_sigmask(signal.SIG_BLOCK, {signal.SIGINT, signal.SIGTERM, signal.SIGHUP})
        try:
            headers = {'Cookie': self.smoke.owner_cookie, 'Content-Type': 'application/zip'}
            self._request(self.backend, 'POST', f'{SKILLS}/upload', headers, self.archive)
            self.delete_statuses = (200,)
        finally:
            signal.pthread_sigmask(signal.SIG_SETMASK, mask)

    def run(self):
        smoke = self.smoke
        self.backend = urlsplit(smoke.webui).port
        self.key = os.environ['OCU_INTERNAL_TOKEN']
        smoke.secrets.append(self.key)
        self.baseline = self._registry()
        self._upload()
        grant = {'principal_type': 'user', 'principal_id': smoke.created['foreign'], 'permission': 'read'}
        access = ('POST', f'{self.path}/access', smoke.admin_cookie)
        install = ('PUT', f'/api/v1/skill-center/uploaded/{self.name}/install', smoke.foreign_cookie)
        toggle = ('POST', f'{self.path}/toggle', smoke.foreign_cookie)
        for label, (method, path, cookie), data, enabled, readable in (
            ('grant', access, {'access_grants': [grant]}, False, True),
            ('add', install, {'added': True}, True, True),
            ('disable', toggle, {'enabled': False}, False, True),
            ('enable', toggle, {'enabled': True}, True, True),
            ('remove', install, {'added': False}, False, True),
            ('re-add', install, {'added': True}, True, True),
            ('revoke', access, {'access_grants': []}, False, False),
        ):
            logging.getLogger('smoke-proxy').info('skill registry and download: %s', label)
            headers = {'Cookie': cookie, 'Content-Type': 'application/json'}
            self._request(smoke.proxy_port, method, path, headers, json.dumps(data).encode())
            self._check_registry(enabled)
            self._download(readable)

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
            deleted = db.execute(
                'DELETE FROM ocu_skill_name_owner WHERE name=? AND owner_id=? '
                'AND NOT EXISTS (SELECT 1 FROM ocu_skill WHERE name=?)',
                (self.name, self.smoke.owner_id, self.name),
            )
            if deleted.rowcount != 1:
                fail('unused fixture reservation missing')
