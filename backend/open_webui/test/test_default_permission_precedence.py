"""A stored default-permission record wins over the defaults (task 8.1, #1045).

Pins the facts the agent-platform operator guidance relies on: persistent configuration is
enabled, `Config.get('user.permissions')` returns the stored row when one exists and the
default otherwise, and the nine platform permissions are off in the code defaults while their
variables are unset. The seam is `Config.get`; rows are written through `Config.upsert`, the
admin save path (`routers/users.py`). No TestClient: app startup seeds absent config keys and
would refill the row during the no-row window. The `user.permissions` row lives in the harness
database the development server shares, so the fixture restores what it found, row presence
included.
"""

from __future__ import annotations

import asyncio
import copy
import os

import pytest

import open_webui.test.ocu_harness  # noqa: F401  (pins the harness env before open_webui.env loads)

KEY = 'user.permissions'

# The nine variables and the permission each sets, copied from the spec
# (webui-employee-workspace-permissions), not from config.py.
NINE = {
    'USER_PERMISSIONS_WORKSPACE_MODELS_ACCESS': ('workspace', 'models'),
    'USER_PERMISSIONS_WORKSPACE_KNOWLEDGE_ACCESS': ('workspace', 'knowledge'),
    'USER_PERMISSIONS_WORKSPACE_SKILLS_ACCESS': ('workspace', 'skills'),
    'USER_PERMISSIONS_WORKSPACE_MODELS_ALLOW_SHARING': ('sharing', 'models'),
    'USER_PERMISSIONS_WORKSPACE_KNOWLEDGE_ALLOW_SHARING': ('sharing', 'knowledge'),
    'USER_PERMISSIONS_WORKSPACE_SKILLS_ALLOW_SHARING': ('sharing', 'skills'),
    'USER_PERMISSIONS_WORKSPACE_MODELS_ALLOW_PUBLIC_SHARING': ('sharing', 'public_models'),
    'USER_PERMISSIONS_WORKSPACE_KNOWLEDGE_ALLOW_PUBLIC_SHARING': ('sharing', 'public_knowledge'),
    'USER_PERMISSIONS_WORKSPACE_SKILLS_ALLOW_PUBLIC_SHARING': ('sharing', 'public_skills'),
}
PATHS = [f'{group}.{name}' for group, name in NINE.values()]
_ABSENT = object()


def _config_model():
    # The app loads open_webui.config, whose Config.configure sets DEFAULTS and PERSISTENT_ENABLED
    # from the environment; before that they hold the class placeholders ({} and True).
    import open_webui.config  # noqa: F401
    from open_webui.models.config import Config

    return Config


def _nine(permissions: dict) -> dict:
    return {f'{group}.{name}': permissions[group][name] for group, name in NINE.values()}


def _with_nine(permissions: dict, value: bool) -> dict:
    result = copy.deepcopy(permissions)
    for group, name in NINE.values():
        result[group][name] = value
    return result


async def _stored():
    from open_webui.internal.db import get_async_db

    Config = _config_model()

    # Config.get cannot tell a missing row from the default, so the row is read directly.
    async with get_async_db() as db:
        row = await db.get(Config, KEY)
        return row.value if row else _ABSENT


async def _restore(previous) -> None:
    Config = _config_model()

    if previous is _ABSENT:
        await Config.delete(KEY)
    else:
        await Config.upsert({KEY: previous})


def _read() -> dict:
    Config = _config_model()

    return asyncio.run(Config.get(KEY))


@pytest.fixture(autouse=True)
def defaults_restored():
    """Assert, after every test, that `Config.DEFAULTS` is the original object, nine still off.

    Autouse, so pytest sets it up before the test's `monkeypatch` and tears it down after the
    monkeypatch undo: the assertion sees the state later tests in the session will read.
    """
    Config = _config_model()

    original = Config.DEFAULTS
    yield
    assert Config.DEFAULTS is original
    assert _nine(Config.DEFAULTS[KEY]) == dict.fromkeys(PATHS, False)


@pytest.fixture
def no_stored_row():
    """Remove the stored row for the test, then restore the row found or delete the one written."""
    Config = _config_model()

    previous = asyncio.run(_stored())
    try:
        asyncio.run(Config.delete(KEY))
        assert asyncio.run(_stored()) is _ABSENT
        yield
    finally:
        asyncio.run(_restore(previous))


@pytest.fixture
def nine_on(monkeypatch) -> dict:
    """Replace the defaults by a deep copy whose permissions have the nine on."""
    Config = _config_model()

    defaults = copy.deepcopy(Config.DEFAULTS)
    defaults[KEY] = _with_nine(Config.DEFAULTS[KEY], True)
    monkeypatch.setattr(Config, 'DEFAULTS', defaults)
    return defaults[KEY]


def test_persistent_configuration_is_enabled():
    Config = _config_model()

    assert Config.PERSISTENT_ENABLED is True
    assert Config.persistent_enabled_for(KEY) is True


@pytest.mark.usefixtures('no_stored_row')
def test_without_a_stored_row_the_defaults_are_read(nine_on):
    permissions = _read()

    assert permissions == nine_on
    assert _nine(permissions) == dict.fromkeys(PATHS, True)


@pytest.mark.usefixtures('no_stored_row')
def test_a_stored_row_wins_over_the_defaults(nine_on):
    Config = _config_model()

    # Distinguishable from both the defaults (nine on) and a harness row (nine off).
    row = _with_nine(nine_on, True)
    row['workspace']['models'] = False
    asyncio.run(Config.upsert({KEY: row}))

    permissions = _read()

    assert permissions == row
    assert _nine(permissions) == {**dict.fromkeys(PATHS, True), 'workspace.models': False}


def test_the_nine_variables_are_unset_and_their_code_defaults_off():
    from open_webui import config

    Config = _config_model()

    assert [name for name in NINE if name in os.environ] == []
    # The import-time default dict for user.permissions, the object Config.DEFAULTS[KEY] holds.
    assert Config.DEFAULTS[KEY] is config.DEFAULT_USER_PERMISSIONS
    assert _nine(config.DEFAULT_USER_PERMISSIONS) == dict.fromkeys(PATHS, False)
