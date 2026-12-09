"""Route table snapshot: the oracle for moving the router registration out of main.py.

Rule: every entry of ``app.routes`` except a ``Mount`` is listed, in registration order, as
``path``, sorted ``methods``, ``name`` and ``tags``. That covers ``APIRoute`` and its subclasses,
the ``APIWebSocketRoute`` (no methods, no tags) and the three plain Starlette routes ``ENV``
adds (``/openapi.json``, ``/docs``, ``/docs/oauth2-redirect``; no tags). Mounts are left out:
they carry no methods or tags, and the SPA mount exists only when a frontend build does.

Regenerate after an intended route change:
``cd backend && UPDATE_ROUTE_SNAPSHOT=1 uv run --no-sync pytest -q -p no:cacheprovider
open_webui/test/routers/test_route_table.py``. The run writes the snapshot and then compares
as usual; review the diff before committing it.
"""

from __future__ import annotations

import difflib
import json
import os
from pathlib import Path

import pytest
from starlette.routing import Mount

SNAPSHOT = Path(__file__).parent / '__snapshots__' / 'routes.json'
UPDATE_VAR = 'UPDATE_ROUTE_SNAPSHOT'


def _route_entries(app) -> list[dict]:
    return [
        {
            'path': route.path,
            'methods': sorted(getattr(route, 'methods', None) or []),
            'name': route.name,
            'tags': list(getattr(route, 'tags', None) or []),
        }
        for route in app.routes
        if not isinstance(route, Mount)
    ]


def _render(entries: list[dict]) -> str:
    # One field per line with inline arrays and tab indentation: the layout prettier
    # (`make fmt-check`, .prettierrc useTabs) leaves unchanged, so the file stays stable.
    blocks = [
        '\t{\n' + ',\n'.join(f'\t\t{json.dumps(key)}: {json.dumps(value)}' for key, value in entry.items()) + '\n\t}'
        for entry in entries
    ]
    return '[\n' + ',\n'.join(blocks) + '\n]\n'


def _update_requested() -> bool:
    value = os.environ.get(UPDATE_VAR, '')
    if value not in ('', '1'):
        raise ValueError(f'{UPDATE_VAR} must be unset or 1, got {value!r}')
    return value == '1'


def test_route_table_matches_snapshot(client):
    from open_webui import main
    from open_webui.routers import ocu_workspaces, registry

    # The configuration the snapshot holds for, read from the names the registration reads.
    assert client.app is main.app
    assert main.ENV == 'dev'
    assert registry.ENABLE_SCIM is False
    assert registry.ENABLE_ADMIN_ANALYTICS is True
    assert ocu_workspaces.ENABLE_OCU_WORKSPACE is True

    actual = _route_entries(client.app)
    if _update_requested():
        SNAPSHOT.parent.mkdir(exist_ok=True)
        SNAPSHOT.write_text(_render(actual), encoding='utf-8')
    if not SNAPSHOT.is_file():
        pytest.fail(f'route snapshot {SNAPSHOT} is missing; regenerate it with {UPDATE_VAR}=1')

    expected = json.loads(SNAPSHOT.read_text(encoding='utf-8'))
    if actual != expected:
        diff = difflib.unified_diff(
            _render(expected).splitlines(),
            _render(actual).splitlines(),
            fromfile='snapshot',
            tofile='app',
            n=6,
            lineterm='',
        )
        pytest.fail('route table differs from the snapshot:\n' + '\n'.join(diff), pytrace=False)
