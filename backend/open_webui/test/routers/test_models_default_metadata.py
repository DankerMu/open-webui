"""Global metadata cannot supply an agent's bindings, knowledge mode or ``hidden`` (#1116, #1441).

Only this process sees the test defaults and provider list. Rows live in the harness database
and are removed by the fixtures of ``test_models_access_update``.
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


def _read_entries(listed, made, monkeypatch, path, defaults, own_meta):
    """Read the response and the chat registry populated by the same request."""
    from open_webui import main
    from open_webui.models.config import Config
    from open_webui.utils import models as utils_models

    reader, llm, agent = listed
    plain = _row(made, reader, meta={'description': 'plain'})
    own = _row(made, reader, base=llm.id, meta=own_meta)
    bases = [
        {'id': row.id, 'name': row.id, 'object': 'model', 'created': 0, 'owned_by': 'openai'} for row in (llm, plain)
    ]

    async def get_all_base_models(request, user=None):
        return copy.deepcopy(bases)

    stored_get_many = Config.get_many

    async def get_many(*keys):
        values = await stored_get_many(*keys)
        if 'models.default_metadata' in keys:
            values = {**values, 'models.default_metadata': copy.deepcopy(defaults)}
        return values

    monkeypatch.setattr(utils_models, 'get_all_base_models', get_all_base_models)
    monkeypatch.setattr(Config, 'get_many', staticmethod(get_many))

    response = get_client().get(path, headers=_session_headers(reader.id))

    assert response.status_code == 200
    listed_by_id = {entry['id']: entry for entry in response.json()['data']}
    rows = {'agent': agent, 'own': own, 'llm': plain}
    return [
        {role: models[row.id]['info']['meta'] for role, row in rows.items()}
        for models in (listed_by_id, main.app.state.MODELS)
    ]


@pytest.fixture
def entries(listed, made, monkeypatch):
    response, _ = _read_entries(listed, made, monkeypatch, '/api/models', DEFAULTS, {'skillIds': ['skill-own']})
    return response


def _assert_agent_defaults(meta):
    assert {key: meta.get(key) for key in SKIPPED} == dict.fromkeys(SKIPPED)
    assert meta['defaultFeatureIds'] == ['web_search']
    assert meta['capabilities'] == {'vision': True}


def test_an_agent_entry_gets_no_binding_or_hidden_from_the_defaults(entries):
    _assert_agent_defaults(entries['agent'])


def test_an_llm_entry_stored_without_hidden_gets_every_default(entries):
    assert {key: entries['llm'].get(key) for key in DEFAULTS} == DEFAULTS


def test_an_agent_keeps_its_own_skill_ids(entries):
    assert entries['own']['skillIds'] == ['skill-own']


@pytest.mark.parametrize('path', ['/api/models', '/api/v1/models'])
@pytest.mark.parametrize(('default_mode', 'stored_mode'), [('user', 'bundled'), ('bundled', 'user')])
def test_only_llms_inherit_the_default_knowledge_mode(listed, made, monkeypatch, path, default_mode, stored_mode):
    defaults = {**DEFAULTS, 'knowledgeMode': default_mode}
    own_meta = {'knowledgeMode': stored_mode}

    for models in _read_entries(listed, made, monkeypatch, path, defaults, own_meta):
        assert 'knowledgeMode' not in models['agent']
        assert models['own']['knowledgeMode'] == stored_mode
        assert models['llm']['knowledgeMode'] == default_mode
        _assert_agent_defaults(models['agent'])
