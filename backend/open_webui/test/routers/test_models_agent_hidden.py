"""An agent has no hidden state (#1073): the writes drop ``meta.hidden`` and the chat model list withholds it.

Rows live in the harness database shared with the development server; the fixtures of
``test_models_access_update`` delete every user, group, model row and grant a case wrote. Every
write case is an administrator's, so a row without ``base_model_id`` is accepted on create and import.
"""

from __future__ import annotations

import asyncio

import pytest
from open_webui.test.ocu_harness import _session_headers, get_client
from open_webui.test.routers import test_models_access_update
from open_webui.test.routers.test_models_access_update import (
    CREATE,
    PUBLIC,
    UPDATE,
    URL,
    _accepted,
    _form,
    _import,
    _new,
    _row,
    _send,
    _sync,
    _synced,
    _user,
)

# Shared fixtures, bound by name so pytest resolves them here; their module owns their definitions.
made = test_models_access_update.made
events = test_models_access_update.events
synced = test_models_access_update.synced

KEPT = {'description': 'kept', 'tags': [{'name': 'kept'}]}
SENT = {**KEPT, 'hidden': True}
HIDDEN = {'hidden': True}


def _full(meta):
    """``meta`` as a stored row dumps it: the declared keys of ``ModelMeta`` first, unset ones ``None``."""
    return {'profile_image_url': None, 'description': None, 'capabilities': None, 'knowledge': None, **meta}


def _meta(model_id):
    from open_webui.models.models import Models

    return asyncio.run(Models.get_model_by_id(model_id)).meta.model_dump()


# (path, stored row as (on the LLM, meta) or None, sent on the LLM, published, sent meta, stored meta after)
WRITES = {
    'create-unpublished': ('create', None, True, False, SENT, KEPT),
    'create-published': ('create', None, True, True, SENT, KEPT),
    'create-hidden-false': ('create', None, True, False, {**KEPT, 'hidden': False}, KEPT),
    'update-unpublished': ('update', (True, {}), True, False, SENT, KEPT),
    'update-published': ('update', (True, {}), True, True, SENT, KEPT),
    'update-without-the-key': ('update', (True, HIDDEN), True, False, KEPT, KEPT),
    'update-llm-gains-a-base': ('update', (False, HIDDEN), True, False, SENT, KEPT),
    'import-new': ('import', None, True, False, SENT, KEPT),
    'import-update': ('import', (True, {}), True, True, SENT, KEPT),
    'import-update-without-the-key': ('import', (True, HIDDEN), True, False, KEPT, KEPT),
    'create-llm-keeps': ('create', None, False, False, SENT, SENT),
    'update-llm-keeps': ('update', (False, {}), False, False, SENT, SENT),
    'update-agent-made-llm-keeps': ('update', (True, {}), False, False, SENT, SENT),
    'import-new-llm-keeps': ('import', None, False, False, SENT, SENT),
    'import-update-llm-keeps': ('import', (False, HIDDEN), False, False, KEPT, SENT),
}


@pytest.mark.parametrize('case', WRITES)
def test_a_write_stores_an_agent_meta_without_the_key(made, case):
    path, stored, on_llm, published, sent, expected = WRITES[case]
    admin = _user(made, 'admin')
    llm = _row(made, admin, grants=PUBLIC).id
    if stored is None:
        model_id = _new(made)
    else:
        model_id = _row(made, admin, base=llm if stored[0] else None, meta=stored[1]).id
    body = {**_form(model_id, llm if on_llm else None, access_grants=PUBLIC if published else []), 'meta': sent}

    url = CREATE if path == 'create' else UPDATE
    response = _import(admin, body) if path == 'import' else _send(admin, url, body)

    assert response.status_code == 200
    assert _meta(model_id) == _full(expected)
    if path != 'import':
        assert response.json()['meta'] == _full(expected)


def test_sync_drops_the_key_from_both_agents_and_keeps_it_on_the_llm(made, synced, events):
    llm, published, unpublished = _new(made), _new(made), _new(made)
    rows = [
        _synced(llm, meta=HIDDEN),
        _synced(published, llm, meta=SENT),
        _synced(unpublished, llm, public=False, meta=SENT),
    ]
    kept = [rows[0], *({**row, 'meta': {k: v for k, v in row['meta'].items() if k != 'hidden'}} for row in rows[1:])]

    _accepted(_sync(_user(made, 'admin'), synced, *rows), synced, events, kept)
    assert [row['meta'].get('hidden', 'absent') for row in synced[0]] == [True, 'absent', 'absent']


@pytest.mark.parametrize('grants', [PUBLIC, []], ids=['publish', 'unpublish'])
def test_access_update_leaves_the_stored_meta_as_it_was(made, grants):
    admin = _user(made, 'admin')
    llm = _row(made, admin, grants=PUBLIC).id
    agent = _row(made, admin, base=llm, meta=SENT)

    assert _send(admin, URL, {'id': agent.id, 'access_grants': grants}).status_code == 200
    assert _meta(agent.id) == _full(SENT)


@pytest.fixture
def listed(made, monkeypatch):
    """An LLM row and an agent on it, both stored with ``meta.hidden`` true and owned by the reader.

    ``get_all_base_models`` yields one base model of the LLM row's own id. The model caches start
    empty, so the replaced list is read, and ``app.state`` gets its own back afterwards.
    """
    from open_webui import main
    from open_webui.utils import models as utils_models

    reader = _user(made)
    llm = _row(made, reader, meta={**HIDDEN, 'description': 'llm'})
    agent = _row(made, reader, base=llm.id, meta=SENT)
    base = {'id': llm.id, 'name': llm.id, 'object': 'model', 'created': 0, 'owned_by': 'openai'}

    async def get_all_base_models(request, user=None):
        return [dict(base)]

    monkeypatch.setattr(utils_models, 'get_all_base_models', get_all_base_models)
    for name in ('MODELS', 'BASE_MODELS'):
        monkeypatch.setattr(main.app.state, name, getattr(main.app.state, name))
    main.app.state.MODELS, main.app.state.BASE_MODELS = {}, []
    return reader, llm, agent


# The entry's ``hidden``, ``description`` and ``tags`` (``absent`` when the key is not there), per row.
LISTED = {'agent': ('absent', 'kept', KEPT['tags']), 'llm': (True, 'llm', 'absent')}


@pytest.mark.parametrize('row', LISTED)
def test_the_model_list_withholds_the_key_of_an_agent_only(listed, row):
    reader, llm, agent = listed

    response = get_client().get('/api/models', headers=_session_headers(reader.id))

    assert response.status_code == 200
    entry = next(entry for entry in response.json()['data'] if entry['id'] == {'agent': agent, 'llm': llm}[row].id)
    assert tuple(entry['info']['meta'].get(key, 'absent') for key in ('hidden', 'description', 'tags')) == LISTED[row]


def test_the_single_model_read_returns_the_agent_as_stored(listed):
    reader, _llm, agent = listed

    response = get_client().get('/api/v1/models/model', params={'id': agent.id}, headers=_session_headers(reader.id))

    assert response.status_code == 200 and response.json()['meta']['hidden'] is True
