---
id: 2026-12-10-agent-member-dependents
title: Ask before unpublishing or deleting a member of a published team
kind: feature
status: implemented
date: 2026-12-10
supersedes: none
references: docs/plans/2026-12-08-agent-platform.md, webui-agent-center, DankerMu/open-webui#1072, 2026-12-10-agent-publish-rules
---

# Ask before unpublishing or deleting a member of a published team

## Problem

The [publish rules](2026-12-10-agent-publish-rules.md) check a write that leaves an agent published. Nothing looked the other way. Unpublishing or deleting an agent left every published team that lists it in `meta.team.members` with a member employees cannot read, or one that no longer exists, and nobody was told. The OpenSpec change is `webui-agent-center`, task group 8; its `design.md` § Decisions → Member dependents and the owner decisions "Reverse check" and "Bulk paths" hold the detail.

## Decision

- `check_member_dependents` in `backend/open_webui/utils/agent_publish.py` is the one reverse check. Update, access update and delete in `routers/models.py` call it once, after their permission checks and, on update and access update, after `filter_publish_grants`. A caller who may not write the agent gets the answer the route gave before, and no team is named.
- It covers members only. The published teams are the published agents whose `meta.team.members` lists the agent, read with the helpers of the forward rule. The agent itself does not count.
- It runs only when the stored row is a published agent and the write leaves it unpublished: the grants the filter returns lack `user:*:read`, or the row is deleted. An update without `access_grants` keeps the stored grants and unpublishes nothing. A caller who may not publish reaches the check too, because the filter drops the wildcard grant.
- The refusal is status 409 with `detail` = `{code: 'agent_has_dependents', message, dependents}`; each entry is the `id` and `name` of a team, ordered by id. A refused request changes nothing. A published team is readable by everyone, so its name is shown to every caller.
- It is advisory. The same request with `confirm_dependents=true` proceeds, and anyone who may do the action may confirm. The team keeps the id in its member list.
- It covers the interactive paths only. Import, sync and delete-all do not call it (owner decision "Bulk paths"), and the toggle path stores no grants.
- Cost: the lookup reads every model row and its grants once, and only for an unconfirmed request that unpublishes or deletes a published agent. An ordinary save reads nothing.
- Proof: the 409 matrix of `backend/open_webui/test/routers/test_models_member_dependents.py` and the module tests of `backend/open_webui/test/utils/test_agent_publish.py`. `AGENTS.md` § Critical Paths names both matrices for the module.

## Alternatives considered

- **A hard block** (from the owner decision "Reverse check") — the owner chose a confirmation that anyone who may do the action may give. Own reasoning: a block would stop an owner from unpublishing or deleting an agent because someone else's team lists it.
- **A check for every dependency kind** (from `design.md` § Non-Goals) — unpublishing a Skill, a knowledge base or an LLM would need a lookup on each of their routers. The agent that uses one is refused at its next save instead. Revive when someone reports that another person's unpublish broke their agent.
- **The bulk paths** (from the owner decision "Bulk paths") — import, sync and delete-all are administrator tools without a confirmation step in the interface. Revive when a bulk path gets a caller in the interface.
- **Remove the id from the team on confirm** (from the issue's Out of Scope) — the team keeps the id. Own reasoning: removing it would rewrite another owner's agent as a side effect; the member rule refuses the team's next save until its owner fixes the list.

## Consequences

- Until the interface sends the confirmation (task groups 25 to 27 and 29), a request that needs it fails in the interface. The server still refuses and changes nothing.
- The access switch of the administrator settings page (`src/lib/components/admin/Settings/Models.svelte:566`) swallows the error. It reaches the 409 when an administrator makes an agent public and then private again in one page visit; (#1098) tracks that switch. The update at `:472` reaches neither refusal.
- An import that unpublishes a member, a sync and delete-all can still leave a published team with a member employees cannot read.
- A team saved between the check and the write is not seen; the check is advisory.
