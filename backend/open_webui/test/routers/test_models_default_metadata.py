"""The default-metadata merge leaves an agent's bindings and ``hidden`` alone (#1116).

``models.default_metadata`` is replaced in this process by ``DEFAULTS``, which names every
binding key the publish rule reads (``utils/agent_publish.py``) plus ``hidden`` and two keys that
keep applying. ``GET /api/models`` lists the agent of ``listed``, which stores none of the five
keys, a second agent storing its own ``skillIds``, and an LLM row stored without ``hidden``. Rows
live in the harness database; the fixtures of ``test_models_access_update`` delete them.
"""

from __future__ import annotations

import copy

import pytest
from open_webui.test.ocu_harness import _session_headers, get_client
from open_webui.test.routers import test_models_access_update, test_models_agent_hidden
from open_webui.test.routers.test_models_access_update import _row

# Shared fixtures, bound by name so pytest resolves them here; their modules own their definitions.
made = test_models_access_update.made
listed = test_models_agent_hidden.listed

SKIPPED = ('skillIds', 'ocuSkills', 'knowledge', 'team', 'hidden')
DEFAULTS = {
    'skillIds': ['skill-default'],
    'ocuSkills': ['uploaded-default'],
    'knowledge': [{'type': 'file', 'id': 'file-default'}],
    'team': {'members': ['member-default']},
    'hidden': True,
    'defaultFeatureIds': ['web_search'],
    'capabilities': {'vision': True},
}


@pytest.fixture
def entries(listed, made, monkeypatch):
    """The model list's entries of the reader, by role: ``agent``, ``own`` (its own ``skillIds``) and ``llm``."""
    from open_webui.models.config import Config
    from open_webui.utils import models as utils_models

    reader, llm, agent = listed
    plain = _row(made, reader, meta={'description': 'plain'})
    own = _row(made, reader, base=llm.id, meta={'skillIds': ['skill-own']})
    bases = [
        {'id': row.id, 'name': row.id, 'object': 'model', 'created': 0, 'owned_by': 'openai'} for row in (llm, plain)
    ]

    async def get_all_base_models(request, user=None):
        return copy.deepcopy(bases)

    stored_get_many = Config.get_many

    async def get_many(*keys):
        values = await stored_get_many(*keys)
        if 'models.default_metadata' in keys:
            values = {**values, 'models.default_metadata': copy.deepcopy(DEFAULTS)}
        return values

    monkeypatch.setattr(utils_models, 'get_all_base_models', get_all_base_models)
    monkeypatch.setattr(Config, 'get_many', staticmethod(get_many))

    response = get_client().get('/api/models', headers=_session_headers(reader.id))

    assert response.status_code == 200
    listed_by_id = {entry['id']: entry for entry in response.json()['data']}
    return {
        role: listed_by_id[row.id]['info']['meta'] for role, row in (('agent', agent), ('own', own), ('llm', plain))
    }


def test_an_agent_entry_gets_no_binding_or_hidden_from_the_defaults(entries):
    meta = entries['agent']

    assert {key: meta.get(key) for key in SKIPPED} == dict.fromkeys(SKIPPED)
    assert meta['defaultFeatureIds'] == ['web_search']
    assert meta['capabilities'] == {'vision': True}


def test_an_llm_entry_stored_without_hidden_gets_every_default(entries):
    assert {key: entries['llm'].get(key) for key in DEFAULTS} == DEFAULTS


def test_an_agent_keeps_its_own_skill_ids(entries):
    assert entries['own']['skillIds'] == ['skill-own']
