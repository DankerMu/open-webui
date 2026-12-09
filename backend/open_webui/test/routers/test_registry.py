"""register_routers keeps the SCIM and admin-analytics routers behind their start-time flags.

Each case builds a fresh ``FastAPI()`` and patches the flag name ``registry`` reads, so both
values of a flag run in one process without a second import of ``main``. The full route table
under the default configuration is the snapshot test's job (``test_route_table.py``).
"""

from __future__ import annotations

import pytest
from fastapi import FastAPI
from open_webui.routers import registry


def _paths_under(app: FastAPI, prefix: str) -> list[str]:
    return [route.path for route in app.routes if route.path.startswith(prefix + '/')]


@pytest.mark.parametrize(
    ('flag', 'prefix'),
    [
        ('ENABLE_SCIM', '/api/v1/scim/v2'),
        ('ENABLE_ADMIN_ANALYTICS', '/api/v1/analytics'),
    ],
)
@pytest.mark.parametrize('enabled', [True, False])
def test_flag_decides_registration(monkeypatch, flag, prefix, enabled):
    monkeypatch.setattr(registry, flag, enabled)
    app = FastAPI()

    registry.register_routers(app)

    paths = _paths_under(app, prefix)
    if enabled:
        assert paths, f'{flag} on: expected routes under {prefix}'
    else:
        assert paths == [], f'{flag} off: unexpected routes {paths}'
    # The flag decides one router only: the unconditional ones are registered either way.
    assert _paths_under(app, '/api/v1/chats')
    assert _paths_under(app, '/api/v1/ocu')
