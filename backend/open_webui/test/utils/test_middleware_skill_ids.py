"""The Skill ids the chat run time asks for: ``meta.skillIds`` read as the publish rule reads it (#1103).

``process_chat_payload`` runs against the harness database until the Skill load, where a recorder
in place of ``Skills.get_skills`` keeps the ``ids`` it is given and ends the call. Each case names
the request's own ``skill_ids``: mostly the known id ``K``, which sorts before every other id, so the
load runs even when ``skillIds`` names nothing. The recorded value must be one list, sorted and
distinct: ``skillIds`` stored out of order fails a result in the stored order; eight ids in reverse
order fail a list in hash order in all but a negligible share of runs; a set fails the list check;
an id that two sources name (the request and ``skillIds``, or a mention and the request) fails
concatenated sources; a request id that sorts after the agent's fails a result that keeps the
request's ids first. The mention ``M`` sorts between ``K`` and ``A``, so a result that appends the
mentions after the sorted request and ``skillIds`` fails ``mention`` (#1116). A request id named twice
fails a result that removes only the ids two sources share (``request_repeated``). With ``skillIds``
empty, a request out of order and a mention fail both a result that sorts only when ``skillIds``
names an id and the appended mentions (``empty_mention_out_of_order``). A request without
``skill_ids`` or with ``None`` still loads the agent's ids, and the statement takes ``skill_ids`` out
of the request in every case. Nothing is written.
"""

from __future__ import annotations

import copy
from types import SimpleNamespace
from typing import NamedTuple

import pytest
from open_webui.test import ocu_harness  # noqa: F401  configures the harness env before open_webui.env loads
from open_webui.utils import middleware

K = 'skill-0'
S = 'skill-entry'
A = 'skill-a'
B = 'skill-b'
M = 'skill-1'  # sorts between K and A
Z = 'skill-z'
EIGHT = tuple(f'skill-{c}' for c in 'hgfedcba')  # reverse sorted; every one sorts after K
HELLO = 'hello'
MODEL_ID = 'agent-skill-ids'
NO_KEY = object()  # the request carries no ``skill_ids`` key


def meta(skill_ids):
    """A model entry whose ``meta.skillIds`` is ``skill_ids``."""
    return {'info': {'meta': {'skillIds': skill_ids}}}


def mention(skill_id):
    """A user message that mentions the Skill ``skill_id``."""
    return f'use <${skill_id}|Mentioned> please'


class Case(NamedTuple):
    entry: dict  # the model entry
    expected: list  # the ids the Skill load is asked for
    request: object = [K]  # the request's own ``skill_ids``, or NO_KEY; copied per run
    text: str = HELLO  # the text of the user message


CASES = {
    'dict': Case(meta({'skill-dict-key': True}), [K]),
    'string': Case(meta('xyz'), [K]),
    'none': Case(meta(None), [K]),
    'entries': Case(meta([S, None, 7, '', ['skill-nested']]), sorted([K, S])),
    'list': Case(meta([B, A, B]), sorted([K, A, B])),
    'empty': Case(meta([]), [K]),
    'absent': Case({'info': {'meta': {}}}, [K]),
    'no_info': Case({}, [K]),
    'both': Case(meta([K, A]), sorted([K, A])),
    'eight': Case(meta(list(EIGHT)), sorted([K, *EIGHT])),
    'mention': Case(meta([A]), [K, M, A], text=mention(M)),
    'mention_also_requested': Case(meta([A]), sorted([K, A]), text=mention(K)),
    'request_sorts_last': Case(meta([A]), sorted([A, Z]), request=[Z]),
    'request_without_key': Case(meta([A]), [A], request=NO_KEY),
    'request_none': Case(meta([A]), [A], request=None),
    'request_repeated': Case(meta([A]), [K, A], request=[K, K]),
    'empty_mention_out_of_order': Case(meta([]), [M, A, Z], request=[Z, A], text=mention(M)),
}


class _Loaded(Exception):
    """Raised by the recorder: the call has reached the Skill load."""


@pytest.mark.parametrize('case', list(CASES.values()), ids=list(CASES))
async def test_skill_load_asks_for_the_ids_the_publish_rule_reads(monkeypatch, case):
    from open_webui.models.skills import Skills

    asked = []

    async def recorder(user_id=None, ids=None, db=None):
        asked.append(ids)
        raise _Loaded

    monkeypatch.setattr(Skills, 'get_skills', recorder)
    model = {'id': MODEL_ID, 'name': MODEL_ID, **copy.deepcopy(case.entry)}
    before = copy.deepcopy(model)
    request = SimpleNamespace(
        app=SimpleNamespace(state=SimpleNamespace(MODELS={MODEL_ID: model})), state=SimpleNamespace(), cookies={}
    )
    user = SimpleNamespace(id='user-skill-ids', email='skill-ids@harness.local', name='Skill Ids', role='user')
    form_data = {'model': MODEL_ID, 'messages': [{'role': 'user', 'content': case.text}]}
    if case.request is not NO_KEY:
        form_data['skill_ids'] = copy.deepcopy(case.request)
    metadata = {'chat_id': '', 'user_id': user.id, 'message_id': None, 'session_id': None}

    with pytest.raises(_Loaded):
        await middleware.process_chat_payload(request, form_data, user, metadata, model)

    assert len(asked) == 1
    assert isinstance(asked[0], list)
    assert asked[0] == case.expected
    assert 'skill_ids' not in form_data
    assert model == before
