"""Pinned OCU client against the WebUI registry over loopback HTTP (#1305)."""

import asyncio
import hashlib
import importlib.util
import runpy
import socket

import pytest
import uvicorn
from open_webui.test import test_ocu_skill_reserved_drift as drift
from open_webui.test.routers import test_models_access_update, test_ocu_skill_internal_routes, test_ocu_skills
from open_webui.test.routers.test_models_access_update import _read, _user
from open_webui.test.routers.test_ocu_skill_delete import _access, _delete
from open_webui.test.routers.test_ocu_skill_internal_routes import INTERNAL_PATH, _download_path, _user_config_path
from open_webui.test.routers.test_ocu_skills import (
    INVOICE,
    SKILLS_PATH,
    _listing,
    _reservation,
    _skill_zip_for,
    _upload,
)
from open_webui.test.routers.test_skill_center_install import _change
from starlette.datastructures import QueryParams
from starlette.responses import Response

made = test_models_access_update.made
registry = test_ocu_skills.registry
internal_key = test_ocu_skill_internal_routes.internal_key
MANAGER = 'computer-use-server/skill_manager.py'


@pytest.fixture
def source(tmp_path, monkeypatch):
    """Use the existing pin and regular-blob checks even when HEAD contains a different client."""
    monkeypatch.syspath_prepend(str(drift.ROOT / 'scripts'))
    tools = runpy.run_path(str(drift.ROOT / 'scripts/smoke-proxy.py'))
    harness = tools['Smoke']()
    checkout, sha = drift.ocu_checkout(), harness.pin()
    harness.verify_checkout(checkout, sha)
    stage = tmp_path / 'source'
    tools['materialize_git_files'](checkout, sha, stage, (MANAGER,))
    return stage / MANAGER


class Registry:
    """Only expose registry GETs. Observe response digests and identity pairs, never request headers."""

    def __init__(self, app):
        self.app = app
        self.lookups = []
        self.downloads = []

    async def __call__(self, scope, receive, send):
        path = scope['path']
        if scope['method'] != 'GET' or not path.startswith(f'{INTERNAL_PATH}/'):
            return await Response(status_code=404)(scope, receive, send)

        digest, status = hashlib.sha256(), None

        async def record(message):
            nonlocal status
            if message['type'] == 'http.response.start':
                status = message['status']
            elif message['type'] == 'http.response.body':
                digest.update(message.get('body', b''))
                if not message.get('more_body'):
                    if path.endswith('/download'):
                        params = QueryParams(scope['query_string'])
                        pair = sorted(
                            (key, value if key in ('generation', 'zip_sha256') else '<unexpected>')
                            for key, value in params.multi_items()
                        )
                        self.downloads.append((path, pair, status, digest.hexdigest()))
                    else:
                        self.lookups.append((path, status))
            await send(message)

        await self.app(scope, receive, record)


@pytest.fixture
async def endpoint(client):
    registry_app = Registry(client.app)
    # The session fixture owns WebUI, so this listener must not rerun its startup hooks or log requests.
    config = uvicorn.Config(registry_app, lifespan='off', ws='none', log_config=None, access_log=False)
    server = uvicorn.Server(config)
    with socket.socket() as listener:
        listener.bind(('127.0.0.1', 0))
        task = asyncio.create_task(server.serve(sockets=[listener]))
        try:
            async with asyncio.timeout(10):
                while not server.started:
                    if task.done():
                        await task
                        pytest.fail('Loopback registry stopped during startup')
                    await asyncio.sleep(0.01)
            yield f'http://127.0.0.1:{listener.getsockname()[1]}{SKILLS_PATH}', registry_app
        finally:
            server.should_exit = True
            await asyncio.wait_for(task, timeout=10)


@pytest.fixture
def worker(source, endpoint, internal_key, monkeypatch, tmp_path):
    """Start a cold client without changing its production TTL or sharing a module with another test."""
    url, _ = endpoint
    monkeypatch.setenv('MCP_TOKENS_URL', url)
    monkeypatch.setenv('MCP_TOKENS_API_KEY', internal_key)

    def load(directory='cache'):
        cache = tmp_path / directory
        monkeypatch.setenv('SKILLS_CACHE_DIR', str(cache))
        monkeypatch.setenv('SKILLS_CACHE_HOST_PATH', str(cache))
        spec = importlib.util.spec_from_file_location('pinned_skill_manager', source)
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        return module

    return load


@pytest.fixture
def users(made, registry):
    from open_webui.internal.db import engine
    from open_webui.models.skill_installs import SkillUserInstall
    from sqlalchemy import delete

    reader = _user(made)
    try:
        yield _user(made, 'admin'), reader, _user(made)
    finally:
        # An assertion can interrupt the scenario before the package deletion cleans up the addition.
        with engine.begin() as conn:
            conn.execute(
                delete(SkillUserInstall).where(
                    SkillUserInstall.user_id == reader.id, SkillUserInstall.for_skill('uploaded', INVOICE)
                )
            )


async def _listed(manager, wire, user):
    before = len(wire.lookups)
    skills = await manager.get_user_skills(user.email)
    assert wire.lookups[before:] == [(_user_config_path(user.email), 200)]
    return [skill for skill in skills if skill.category == 'user']


async def _cache(manager, wire, user, archive, payload):
    (entry,) = await _listed(manager, wire, user)
    digest = hashlib.sha256(archive).hexdigest()
    assert entry.name == INVOICE and entry.zip_sha256 == digest
    assert entry.generation == _reservation().generation
    before = len(wire.downloads)
    directory = manager.SKILLS_CACHE_DIR / 'generations' / entry.generation / INVOICE
    assert await manager.ensure_skill_cached(entry) == str(directory)
    assert wire.downloads[before:] == [_expected(entry, 200, digest)]
    assert (directory / 'payload.bin').read_bytes() == payload
    assert manager.get_skill_mounts(manager.get_user_skills_sync(user.email)) == {
        str(directory): {'bind': f'/mnt/skills/user/{INVOICE}', 'mode': 'ro'}
    }
    return entry, directory


def _expected(entry, status, digest):
    pair = [('generation', entry.generation), ('zip_sha256', entry.zip_sha256)]
    return _download_path(INVOICE), pair, status, digest


async def _reject_stale(worker, wire, previous):
    # A warm cache would skip the download. A cold worker has to use the previous manifest on the wire.
    stale = worker('cold')
    before = len(wire.downloads)
    assert await stale.ensure_skill_cached(previous) is None
    assert wire.downloads[before:] == [_expected(previous, 409, hashlib.sha256(b'').hexdigest())]
    assert stale.get_skill_mounts([previous]) == {}


async def test_pinned_registry_respects_personal_addition_and_isolates_private_recreation(
    worker, users, endpoint, client
):
    admin, reader, colleague = users
    _, wire = endpoint
    original = _skill_zip_for(INVOICE, (f'{INVOICE}/payload.bin', b'first'))
    assert _upload(admin, original).status_code == 200
    assert _listing(client, admin)[INVOICE]['access_grants'] == []
    grants = [_read(person.id) for person in (reader, colleague)]
    assigned = _access(admin, grants)
    assert assigned.status_code == 200
    assert sorted(assigned.json()['access_grants'], key=lambda g: g['principal_id']) == sorted(
        grants, key=lambda g: g['principal_id']
    )
    assert _change(reader, 'uploaded', True)['enabled']

    manager = worker()
    assert await _listed(manager, wire, colleague) == []
    assert manager.get_skill_mounts(manager.get_user_skills_sync(colleague.email)) == {}
    assert not wire.downloads
    previous, old_dir = await _cache(manager, wire, reader, original, b'first')
    assert manager.get_skill_mounts(manager.get_user_skills_sync(colleague.email)) == {}

    assert _delete(admin).status_code == 200
    # Identical bytes isolate the generation check from the digest check.
    assert _upload(admin, original).status_code == 200
    assert _listing(client, admin)[INVOICE]['access_grants'] == []
    current, new_dir = await _cache(manager, wire, admin, original, b'first')
    assert current.generation != previous.generation and not new_dir.samefile(old_dir)
    await _reject_stale(worker, wire, previous)

    private = _skill_zip_for(INVOICE, (f'{INVOICE}/payload.bin', b'private'))
    assert _upload(admin, private).status_code == 200
    restarted = worker()
    edited, edited_dir = await _cache(restarted, wire, admin, private, b'private')
    assert edited.generation == current.generation and edited_dir == new_dir
    await _reject_stale(worker, wire, previous)
    assert await _listed(restarted, wire, reader) == []
    assert restarted.get_skill_mounts(restarted.get_user_skills_sync(reader.email)) == {}
    assert manager.get_skill_mounts([previous]) == {}
    assert (old_dir / 'payload.bin').read_bytes() == b'first'
    assert (new_dir / 'payload.bin').read_bytes() == b'private'
