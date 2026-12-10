"""Publish rules for agents: a published agent may depend only on what everyone can read.

An agent is a model row whose ``base_model_id`` is set; it is published when the grants a
write leaves on it hold ``user:*:read``. The models router calls ``filter_publish_grants``
at a write site in place of the grant filter. It applies that filter unchanged, then
refuses a write that would leave an agent published on a dependency that is not public.
Sync calls ``check_sync_publish`` on its payload before it replaces the model table.

A refusal is ``AgentPublishBlocked``, an ``HTTPException`` with status 400 and ``detail`` =
``{'code': 'agent_publish_blocked', 'message', 'missing'}``; import re-raises that type past
its catch-all. Each ``missing`` entry carries ``agent_id``, ``kind`` (``llm``, ``agent``,
``skill``, ``uploaded_skill``, ``knowledge``), ``id``, ``reason`` (``unpublished``,
``not_found``, ``self``), ``owned`` (the caller owns the dependency) and ``name`` only
when ``owned`` is true, so a refusal never names someone else's private resource.
Five checks run, in this order: the LLM chain (kind ``llm``), the members of
``meta.team.members`` (kind ``agent``), the native Skills of ``meta.skillIds`` (kind ``skill``),
the uploaded Skills of ``meta.ocuSkills`` (kind ``uploaded_skill``) and the knowledge bases of
the ``collection`` items of ``meta.knowledge`` (kind ``knowledge``; ``meta.knowledgeMode`` is not read).
The chain and the members are looked up in the model table, and for sync in its payload;
Skills and knowledge bases are always the stored ones.

The reverse check is ``check_member_dependents``, called by update, access update and delete after
their permission checks: a write that unpublishes or deletes a published agent that published teams
list in ``meta.team.members`` is refused with status 409 and ``detail`` =
``{'code': 'agent_has_dependents', 'message', 'dependents'}`` (``id`` and ``name`` of each team)
unless the request confirms it. Import, sync and delete-all do not call it.

An agent has no hidden state: both entry points remove ``meta.hidden`` from the agent row they are
given, in place and before any rule runs, so the write stores it without the key, published or not.
A row without ``base_model_id`` keeps the key. Access update passes the stored row and stores no ``meta``.
"""

from __future__ import annotations

from dataclasses import dataclass

from fastapi import HTTPException, status
from open_webui.internal.db import get_async_db_context
from open_webui.models.access_grants import AccessGrants, has_public_read_access_grant
from open_webui.models.config import Config
from open_webui.models.knowledge import Knowledge
from open_webui.models.models import Models
from open_webui.models.ocu_skills import OCU_SKILL_RESOURCE_TYPE, OcuSkill
from open_webui.models.skills import Skill
from open_webui.utils.access_control import filter_allowed_access_grants
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

PUBLISH_BLOCKED = 'agent_publish_blocked'
PUBLISH_BLOCKED_MESSAGE = 'A published agent may only depend on models and resources that everyone can read.'
HAS_DEPENDENTS = 'agent_has_dependents'
HAS_DEPENDENTS_MESSAGE = 'Published teams list this agent as a member. Confirm to unpublish or delete it anyway.'


class AgentPublishBlocked(HTTPException):
    """The publish refusal; ``missing`` lists the dependencies that are not public."""

    def __init__(self, missing: list[dict]):
        detail = {'code': PUBLISH_BLOCKED, 'message': PUBLISH_BLOCKED_MESSAGE, 'missing': missing}
        super().__init__(status_code=status.HTTP_400_BAD_REQUEST, detail=detail)


def _finding(agent_id: str, kind: str, dependency_id: str, reason: str, caller_id: str, owner_id=None, name=None):
    entry = {'agent_id': agent_id, 'kind': kind, 'id': dependency_id, 'reason': reason, 'owned': owner_id == caller_id}
    if entry['owned']:
        entry['name'] = name
    return entry


async def _llm_chain_findings(caller_id: str, agent, models, db: AsyncSession | None) -> list[dict]:
    """Every hop of the ``base_model_id`` chain needs a row with ``user:*:read``.

    The walk stops at an id it has seen, as ``has_base_model_access`` does, and at a hop
    without a row, whose own base is unknown.
    """
    findings = []
    seen = {agent.id}
    hop_id = agent.base_model_id
    while hop_id and hop_id not in seen:
        seen.add(hop_id)
        hop = await models.get_model_by_id(hop_id, db=db)
        if hop is None:
            findings.append(_finding(agent.id, 'llm', hop_id, 'not_found', caller_id))
            break
        if not has_public_read_access_grant(hop.access_grants):
            findings.append(_finding(agent.id, 'llm', hop_id, 'unpublished', caller_id, hop.user_id, hop.name))
        hop_id = hop.base_model_id
    return findings


def _distinct_ids(values) -> list[str]:
    """The distinct non-empty strings of ``values``, in order of first appearance; a non-list names nothing."""
    if not isinstance(values, list):
        return []
    return list(dict.fromkeys(value for value in values if isinstance(value, str) and value))


def _member_ids(agent) -> list[str]:
    """The ids of ``meta.team.members``.

    ``team`` is an extra field of ``ModelMeta`` on both the stored row and the form. A ``team``
    that is not an object, or ``members`` that is not a list, is no member list.
    """
    team = getattr(agent.meta, 'team', None)
    return _distinct_ids(team.get('members') if isinstance(team, dict) else None)


def _member_finding(caller_id: str, agent, member_id: str, row) -> dict | None:
    if member_id == agent.id:
        return _finding(agent.id, 'agent', member_id, 'self', caller_id)
    if row is None or not row.base_model_id:
        return _finding(agent.id, 'agent', member_id, 'not_found', caller_id)
    if not has_public_read_access_grant(row.access_grants):
        return _finding(agent.id, 'agent', member_id, 'unpublished', caller_id, row.user_id, row.name)
    return None


async def _member_findings(caller_id: str, agent, models, db: AsyncSession | None) -> list[dict]:
    """Every member must be a published agent other than the agent itself.

    The members are read in one query, so the cost does not grow with the list. A member's own
    chain and members are not checked.
    """
    member_ids = _member_ids(agent)
    lookup = [member_id for member_id in member_ids if member_id != agent.id]
    rows = {row.id: row for row in await models.get_models_by_ids(lookup, db=db)} if lookup else {}
    findings = [_member_finding(caller_id, agent, member_id, rows.get(member_id)) for member_id in member_ids]
    return [finding for finding in findings if finding]


@dataclass(frozen=True)
class _StoredKind:
    """A dependency kind with its own table: grants of ``grant_type`` are keyed by ``key``.

    The owner is ``owner``; an entry's name is ``label``, or the key when the label is empty.
    """

    kind: str
    grant_type: str
    key: object
    owner: object
    label: object


_SKILL_KINDS = (
    ('skillIds', _StoredKind('skill', 'skill', Skill.id, Skill.user_id, Skill.name)),
    (
        'ocuSkills',
        _StoredKind(
            'uploaded_skill', OCU_SKILL_RESOURCE_TYPE, OcuSkill.name, OcuSkill.created_by, OcuSkill.display_name
        ),
    ),
)


_KNOWLEDGE = _StoredKind('knowledge', 'knowledge', Knowledge.id, Knowledge.user_id, Knowledge.name)


def _knowledge_ids(agent) -> list[str]:
    """The ids of the ``collection`` items of ``meta.knowledge``; an item of another type or shape names nothing."""
    items = getattr(agent.meta, 'knowledge', None)
    if not isinstance(items, list):
        return []
    return _distinct_ids(
        [item.get('id') for item in items if isinstance(item, dict) and item.get('type') == 'collection']
    )


async def _stored_findings(caller_id: str, agent, stored: _StoredKind, ids: list[str], db: AsyncSession | None):
    """Every id names a row of ``stored`` with ``user:*:read``, as stored.

    One query reads the three columns of the rows (never a Skill's content or ZIP) and one call
    reads their grants, so the cost does not grow with the list. A list that names nothing runs neither.
    """
    if not ids:
        return []
    async with get_async_db_context(db) as session:
        result = await session.execute(select(stored.key, stored.owner, stored.label).where(stored.key.in_(ids)))
        rows = {key: (owner, label or key) for key, owner, label in result.all()}
    grants = await AccessGrants.get_grants_by_resources(stored.grant_type, ids, db=db)
    findings = []
    for dependency_id in ids:
        if dependency_id not in rows:
            findings.append(_finding(agent.id, stored.kind, dependency_id, 'not_found', caller_id))
        elif not has_public_read_access_grant(grants[dependency_id]):
            owner_id, name = rows[dependency_id]
            findings.append(_finding(agent.id, stored.kind, dependency_id, 'unpublished', caller_id, owner_id, name))
    return findings


async def _skill_findings(caller_id: str, agent, db: AsyncSession | None) -> list[dict]:
    """Native Skills by id in ``meta.skillIds``, then uploaded Skills by name in ``meta.ocuSkills``."""
    findings = []
    for meta_key, stored in _SKILL_KINDS:
        ids = _distinct_ids(getattr(agent.meta, meta_key, None))
        findings += await _stored_findings(caller_id, agent, stored, ids, db)
    return findings


class _PayloadModels:
    """A sync payload read as the model table it becomes: the last row of each id is the one stored."""

    def __init__(self, rows: list):
        self._rows = {row.id: row for row in rows}

    async def get_model_by_id(self, model_id: str, db=None):
        return self._rows.get(model_id)

    async def get_models_by_ids(self, ids: list[str], db=None) -> list:
        return [self._rows[model_id] for model_id in ids if model_id in self._rows]


def _drop_hidden(model) -> None:
    """Remove ``meta.hidden`` from an agent row in place; ``hidden`` is an extra field of ``ModelMeta``."""
    if model.base_model_id:
        model.meta.model_extra.pop('hidden', None)


def _published(model, grants) -> bool:
    return bool(model.base_model_id) and has_public_read_access_grant(grants)


async def _missing(caller_id: str, model, models, db: AsyncSession | None) -> list[dict]:
    """The five rules in order; ``models`` is where the chain and the members are looked up."""
    missing = await _llm_chain_findings(caller_id, model, models, db)
    missing += await _member_findings(caller_id, model, models, db)
    missing += await _skill_findings(caller_id, model, db)
    missing += await _stored_findings(caller_id, model, _KNOWLEDGE, _knowledge_ids(model), db)
    return missing


async def filter_publish_grants(
    user, model, access_grants: list | None, db: AsyncSession | None = None, *, stored_grants: list | None = None
) -> list | None:
    """Return the grants ``model`` may store, or raise the publish refusal.

    ``model`` is the row as the write would store it (``id``, ``base_model_id``, ``meta``). The grant
    filter (``sharing.public_models``) runs first: a caller who may not publish has the
    wildcard grant removed and is not checked. The rules bind administrators too.

    An update that carries no grants (``None``, unlike ``[]``) keeps ``stored_grants``: they
    are checked unfiltered, since the filter ran when they were stored, and ``None`` is
    returned so the write rewrites nothing.
    """
    _drop_hidden(model)
    grants = await filter_allowed_access_grants(
        await Config.get('user.permissions'),
        user.id,
        user.role,
        access_grants,
        'sharing.public_models',
    )
    kept = stored_grants if access_grants is None else grants
    if not _published(model, kept):
        return grants
    missing = await _missing(user.id, model, Models, db)
    if missing:
        raise AgentPublishBlocked(missing)
    return grants


async def check_sync_publish(user, models: list, db: AsyncSession | None = None) -> None:
    """Raise the publish refusal at the first published row of a sync payload that breaks a rule.

    Sync replaces the model table with ``models``, so the chain and the members are looked up in
    the payload. Every published row is checked in payload order, an earlier row of a repeated id
    included, because each row's grants are written when sync handles it. No grant filter runs:
    the endpoint is for administrators, whom the filter lets through.
    """
    payload = _PayloadModels(models)
    for model in models:
        _drop_hidden(model)
        missing = await _missing(user.id, model, payload, db) if _published(model, model.access_grants) else []
        if missing:
            raise AgentPublishBlocked(missing)


async def _published_teams(agent_id: str, db: AsyncSession | None) -> list[dict]:
    """The ``id`` and ``name`` of the published agents other than ``agent_id`` whose members list it, by id."""
    rows = await Models.get_all_models(db=db)
    teams = [row for row in rows if row.id != agent_id and _published(row, row.access_grants)]
    return [
        {'id': row.id, 'name': row.name}
        for row in sorted(teams, key=lambda row: row.id)
        if agent_id in _member_ids(row)
    ]


async def check_member_dependents(model, access_grants: list | None, confirmed: bool, db: AsyncSession | None = None):
    """Raise the 409 when a write leaves the published agent ``model`` (the stored row) unpublished.

    ``access_grants`` are the grants the write stores: ``None`` keeps the stored ones, as for
    ``filter_publish_grants``, and delete passes ``[]``. Nothing is read unless the stored row is a
    published agent, the write leaves it unpublished and ``confirmed`` is false.
    """
    kept = model.access_grants if access_grants is None else access_grants
    if confirmed or not _published(model, model.access_grants) or has_public_read_access_grant(kept):
        return
    dependents = await _published_teams(model.id, db)
    if dependents:
        detail = {'code': HAS_DEPENDENTS, 'message': HAS_DEPENDENTS_MESSAGE, 'dependents': dependents}
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=detail)
