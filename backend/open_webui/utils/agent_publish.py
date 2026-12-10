"""Publish rules for agents: a published agent may depend only on what everyone can read.

An agent is a model row whose ``base_model_id`` is set; it is published when the grants a
write leaves on it hold ``user:*:read``. The models router calls ``filter_publish_grants``
at a write site in place of the grant filter. It applies that filter unchanged, then
refuses a write that would leave an agent published on a dependency that is not public.

A refusal is status 400 with ``detail`` = ``{'code': 'agent_publish_blocked', 'message',
'missing'}``. Each ``missing`` entry carries ``agent_id``, ``kind`` (``llm``, ``agent``,
``skill``, ``uploaded_skill``, ``knowledge``), ``id``, ``reason`` (``unpublished``,
``not_found``, ``self``), ``owned`` (the caller owns the dependency) and ``name`` only
when ``owned`` is true, so a refusal never names someone else's private resource.
The LLM chain is the only check so far; it gives kind ``llm``.
"""

from __future__ import annotations

from fastapi import HTTPException, status
from open_webui.models.access_grants import has_public_read_access_grant
from open_webui.models.config import Config
from open_webui.models.models import Models
from open_webui.utils.access_control import filter_allowed_access_grants
from sqlalchemy.ext.asyncio import AsyncSession

PUBLISH_BLOCKED = 'agent_publish_blocked'
PUBLISH_BLOCKED_MESSAGE = 'A published agent may only depend on models and resources that everyone can read.'


def _finding(agent_id: str, kind: str, dependency_id: str, reason: str, caller_id: str, owner_id=None, name=None):
    entry = {'agent_id': agent_id, 'kind': kind, 'id': dependency_id, 'reason': reason, 'owned': owner_id == caller_id}
    if entry['owned']:
        entry['name'] = name
    return entry


async def _llm_chain_findings(caller_id: str, agent, db: AsyncSession | None) -> list[dict]:
    """Every hop of the ``base_model_id`` chain needs a row with ``user:*:read``.

    The walk stops at an id it has seen, as ``has_base_model_access`` does, and at a hop
    without a row, whose own base is unknown.
    """
    findings = []
    seen = {agent.id}
    hop_id = agent.base_model_id
    while hop_id and hop_id not in seen:
        seen.add(hop_id)
        hop = await Models.get_model_by_id(hop_id, db=db)
        if hop is None:
            findings.append(_finding(agent.id, 'llm', hop_id, 'not_found', caller_id))
            break
        if not has_public_read_access_grant(hop.access_grants):
            findings.append(_finding(agent.id, 'llm', hop_id, 'unpublished', caller_id, hop.user_id, hop.name))
        hop_id = hop.base_model_id
    return findings


async def filter_publish_grants(
    user, model, access_grants: list | None, db: AsyncSession | None = None, *, stored_grants: list | None = None
) -> list | None:
    """Return the grants ``model`` may store, or raise the publish refusal.

    ``model`` is the row as the write would store it (``id``, ``base_model_id``). The grant
    filter (``sharing.public_models``) runs first: a caller who may not publish has the
    wildcard grant removed and is not checked. The rules bind administrators too.

    An update that carries no grants (``None``, unlike ``[]``) keeps ``stored_grants``: they
    are checked unfiltered, since the filter ran when they were stored, and ``None`` is
    returned so the write rewrites nothing.
    """
    grants = await filter_allowed_access_grants(
        await Config.get('user.permissions'),
        user.id,
        user.role,
        access_grants,
        'sharing.public_models',
    )
    kept = stored_grants if access_grants is None else grants
    if not model.base_model_id or not has_public_read_access_grant(kept):
        return grants
    missing = await _llm_chain_findings(user.id, model, db)
    if missing:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={'code': PUBLISH_BLOCKED, 'message': PUBLISH_BLOCKED_MESSAGE, 'missing': missing},
        )
    return grants
