"""Who lists and who may use agents and LLMs, with BYPASS_MODEL_ACCESS_CONTROL unset (#1075).

``get_filtered_models`` builds the model list and ``check_model_access`` of utils/models.py
guards the chat entry. Both are pinned for five callers against ten model kinds, every row
and grant written through the model layer: the published agent on a private LLM is a state the
write endpoints refuse. The ``rows`` fixture of ``test_agent_publish`` deletes every user,
group, model row and grant written here, also after a failed assertion.
"""

from __future__ import annotations

import os

import pytest
from open_webui.test.ocu_harness import _unique
from open_webui.test.utils import test_agent_publish
from open_webui.test.utils.test_agent_publish import PUBLIC

# Shared fixtures, bound by name so pytest resolves them here; their module owns their definitions.
# ``_config`` is autouse: it imports open_webui.config, which runs the migrations, before ``rows`` writes.
_config = test_agent_publish._config
rows = test_agent_publish.rows

CALLERS = ('owner', 'second', 'third', 'grouped', 'admin')

# The administrator owns the LLM rows P (``user:*:read``) and Q (no grants); the LLM N has no row.
# The owner O owns the agents A (no grants), B (published), C (granted to the second employee),
# D (granted to the group whose only member is the grouped employee), all on P, F (published) on Q,
# G (published) on N and H (published) on F: G and H pin the row-less base and the second hop of the chain.
# Callers: own = owner O, 2nd = second, 3rd = third, grp = the employee in the group, adm = administrator.
# + yes, - no.
TABLE = """
kind   listed                 usable
       own 2nd 3rd grp adm    own 2nd 3rd grp adm
P       +   +   +   +   +      +   +   +   +   +
Q       -   -   -   -   +      -   -   -   -   +
N       -   -   -   -   +      -   -   -   -   -
A       +   -   -   -   +      +   -   -   -   -
B       +   +   +   +   +      +   +   +   +   +
C       +   +   -   -   +      +   +   -   -   -
D       +   -   -   +   +      +   -   -   +   -
F       +   +   +   +   +      -   -   -   -   +
G       +   +   +   +   +      -   -   -   -   +
H       +   +   +   +   +      -   -   -   -   +
"""


def _expected():
    """``{(kind, caller): (listed, usable)}`` read from TABLE."""
    matrix = {}
    for line in TABLE.strip().splitlines()[2:]:
        kind, *flags = line.split()
        for index, caller in enumerate(CALLERS):
            matrix[kind, caller] = (flags[index] == '+', flags[index + len(CALLERS)] == '+')
    return matrix


async def _world(rows):
    """The five callers and the ten list entries, keyed by caller name and by kind."""
    admin = await rows.user('admin')
    owner, second, third, grouped = [await rows.user() for _ in range(4)]
    group = await rows.group(grouped)

    def grant(kind, principal):
        return [{'principal_type': kind, 'principal_id': principal.id, 'permission': 'read'}]

    llm_p = await rows.model(admin, grants=PUBLIC)
    llm_q = await rows.model(admin)
    absent = _unique('absent-llm')
    agent_f = await rows.model(owner, base=llm_q.id, grants=PUBLIC)
    made = {
        'P': llm_p,
        'Q': llm_q,
        'A': await rows.model(owner, base=llm_p.id),
        'B': await rows.model(owner, base=llm_p.id, grants=PUBLIC),
        'C': await rows.model(owner, base=llm_p.id, grants=grant('user', second)),
        'D': await rows.model(owner, base=llm_p.id, grants=grant('group', group)),
        'F': agent_f,
        'G': await rows.model(owner, base=absent, grants=PUBLIC),
        'H': await rows.model(owner, base=agent_f.id, grants=PUBLIC),
    }
    entries = {kind: {'id': row.id, 'name': row.name, 'info': row.model_dump()} for kind, row in made.items()}
    entries['N'] = {'id': absent, 'name': absent}
    callers = dict(zip(CALLERS, (owner, second, third, grouped, admin)))
    return callers, entries


async def _usable(user, entry):
    from open_webui.utils.models import check_model_access

    try:
        await check_model_access(user, entry)
    except Exception as refusal:
        assert str(refusal) == 'Model not found'
        return False
    return True


async def test_listed_and_usable_match_the_table(rows):
    from open_webui.utils.models import get_filtered_models

    callers, entries = await _world(rows)
    kind_of = {entry['id']: kind for kind, entry in entries.items()}
    actual = {}
    for name, user in callers.items():
        listed = {kind_of[entry['id']] for entry in await get_filtered_models(list(entries.values()), user)}
        for kind, entry in entries.items():
            actual[kind, name] = (kind in listed, await _usable(user, entry))

    assert actual == _expected()


@pytest.mark.parametrize('module_name', ['open_webui.utils.models', 'open_webui.main'])
def test_bypass_switches(module_name):
    """Unset in the process; the administrator bypass is on, which is why the chat entry skips the check for one."""
    import importlib

    module = importlib.import_module(module_name)

    assert 'BYPASS_MODEL_ACCESS_CONTROL' not in os.environ
    assert module.BYPASS_MODEL_ACCESS_CONTROL is False
    assert module.BYPASS_ADMIN_ACCESS_CONTROL is True
