"""The Skill ids the chat run time asks for: ``meta.skillIds`` read as the publish rule reads it (#1103).

``process_chat_payload`` runs against the harness database until the Skill load, where a recorder
in place of ``Skills.get_skills`` keeps the ``ids`` it is given and ends the call. The request
names the known id ``K`` in ``skill_ids``, so the load runs in every case. Nothing is written.
"""

from __future__ import annotations

import copy
from types import SimpleNamespace

import pytest
from open_webui.test import ocu_harness  # noqa: F401  configures the harness env before open_webui.env loads
from open_webui.utils import middleware

K = 'skill-known'
S = 'skill-entry'
A = 'skill-a'
B = 'skill-b'
MODEL_ID = 'agent-skill-ids'

CASES = {
    'dict': ({'info': {'meta': {'skillIds': {'skill-dict-key': True}}}}, [K]),
    'string': ({'info': {'meta': {'skillIds': 'xyz'}}}, [K]),
    'none': ({'info': {'meta': {'skillIds': None}}}, [K]),
    'entries': ({'info': {'meta': {'skillIds': [S, None, 7, '', ['skill-nested']]}}}, sorted([K, S])),
    'list': ({'info': {'meta': {'skillIds': [A, B, A]}}}, sorted([K, A, B])),
    'empty': ({'info': {'meta': {'skillIds': []}}}, [K]),
    'absent': ({'info': {'meta': {}}}, [K]),
    'no_info': ({}, [K]),
}


class _Loaded(Exception):
    """Raised by the recorder: the call has reached the Skill load."""


@pytest.mark.parametrize('entry, expected', list(CASES.values()), ids=list(CASES))
async def test_skill_load_asks_for_the_ids_the_publish_rule_reads(monkeypatch, entry, expected):
    from open_webui.models.skills import Skills

    asked = []

    async def recorder(user_id=None, ids=None, db=None):
        asked.append(list(ids))
        raise _Loaded

    monkeypatch.setattr(Skills, 'get_skills', recorder)
    model = {'id': MODEL_ID, 'name': MODEL_ID, **entry}
    before = copy.deepcopy(model)
    request = SimpleNamespace(
        app=SimpleNamespace(state=SimpleNamespace(MODELS={MODEL_ID: model})), state=SimpleNamespace(), cookies={}
    )
    user = SimpleNamespace(id='user-skill-ids', email='skill-ids@harness.local', name='Skill Ids', role='user')
    form_data = {'model': MODEL_ID, 'messages': [{'role': 'user', 'content': 'hello'}], 'skill_ids': [K]}
    metadata = {'chat_id': '', 'user_id': user.id, 'message_id': None, 'session_id': None}

    with pytest.raises(_Loaded):
        await middleware.process_chat_payload(request, form_data, user, metadata, model)

    assert asked == [expected]
    assert model == before
