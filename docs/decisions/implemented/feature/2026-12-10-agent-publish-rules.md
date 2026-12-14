---
id: 2026-12-10-agent-publish-rules
title: A published agent may depend only on what everyone can read
kind: feature
status: implemented
date: 2026-12-10
supersedes: none
references: docs/plans/2026-12-08-agent-platform.md, webui-agent-center, DankerMu/open-webui#1065, DankerMu/open-webui#1066, 2026-12-09-agent-platform-default-permissions
---

# A published agent may depend only on what everyone can read

## Problem

An agent is a model row whose `base_model_id` is set; it is published when its grants hold `user:*:read`. Before this change any caller with `sharing.public_models`, or an administrator, could publish an agent whose LLM, members, Skills or knowledge bases other employees cannot read. Once the model access bypass is gone (DankerMu/open-webui#1059), an agent published on an LLM employees cannot read stops answering them (`design.md` § Risks). The models router stored grants after the grant filter alone (`filter_allowed_access_grants(..., 'sharing.public_models')`) at create, update, access update and import, and sync stored them unfiltered. The OpenSpec change is `webui-agent-center`, task groups 1 to 7; its `design.md` § Decisions → Publish rules and § Owner decisions of 2026-12-09 hold the detail. The [default permissions record](2026-12-09-agent-platform-default-permissions.md) is why an ordinary employee can publish at all.

## Decision

- `backend/open_webui/utils/agent_publish.py` is the one place the rules live. Create, update and access update in `routers/models.py` each call `filter_publish_grants` once in place of the grant filter; import and sync follow (see below). The module runs that filter first, unchanged: a caller who may not publish loses the wildcard grant silently, the agent is saved unpublished, and no rule is checked.
- The rules run only when the grants the row holds after the write hold `user:*:read`, and only for a row with `base_model_id`. A row without one (an LLM) is never checked. When an update carries no grants (`None`, not `[]`), the row keeps its stored grants; the rules are checked against them unfiltered, since the filter ran when they were stored, and nothing is rewritten. `[]` unpublishes and is not checked.
- Administrators are bound by the rules like every other caller (owner decision).
- Five dependency kinds are decided (owner decision "Rule scope"): the LLM chain (`llm`), members of `meta.team.members` (`agent`), native Skills of `meta.skillIds` (`skill`), uploaded Skills of `meta.ocuSkills` (`uploaded_skill`) and `collection` items of `meta.knowledge` (`knowledge`). Each must name a row with `user:*:read`.
- The LLM rule is in force: every hop of the `base_model_id` chain needs a row with `user:*:read`; a hop without a row is `not_found`; the walk stops at an id it has seen, as `has_base_model_access` does. It is checked against the stored rows and the values the write would store. Toggle stores neither grants nor `meta` and is not checked.
- The other four kinds land in the module and reach these paths through the same calls: members (DankerMu/open-webui#1067), Skills (#1068), knowledge bases (#1069). Import (#1070) and sync (#1071) get their own call. Each step only makes the rules stricter; a path not yet wired behaves as before.
- `file` items of `meta.knowledge` are not checked, and the owner accepted the result on 2026-12-10 (#1104): every reader of an agent may read its file items, so publishing the agent publishes them, as chat passages and as downloads through `GET /api/v1/files/{id}/content`. The save check asks only whether the saver may read the file, so a file from someone else's knowledge base can be published this way. Follow-up note (2026-12-13, #1116): `models.default_metadata` no longer fills `knowledge` into an agent entry, so no file item reaches an agent that way; LLM entries are still filled.
- `meta.knowledgeMode` is ignored until WP4 delivers its run-time resolution: every knowledge base of a published agent must be public, whatever the key says (owner decision "Knowledge mode").
- Malformed values name nothing and are skipped, not reported: a binding that is not a list counts as empty, an entry that is not a non-empty string or a `collection` item without a string `id` is ignored, and a `team` whose `members` is not a list is no member list. Nothing private can ride on a value the run time cannot resolve.
- The server's chat path (`process_chat_payload` in `utils/middleware.py`) reads the stored `meta.skillIds` through `distinct_ids` (#1103), so a value the rule skips adds no Skill id on the server and does not fail the request. Follow-up note (2026-12-13, #1116): the chat page reads `skillIds` with the rule's reading too (`src/lib/utils/default-skill-ids.ts`), before it keeps the reader's active Skills. The default-metadata merge (`get_all_models` in `utils/models.py`) skips `skillIds`, `ocuSkills`, `knowledge`, `team` and `hidden` for agent entries only, so an agent runs with the bindings its row stores; LLM entries are still filled.
- A refusal is status 400 with `detail` = `{code: 'agent_publish_blocked', message, missing}`; each entry carries `agent_id`, `kind`, `id`, `reason` (`unpublished`, `not_found`, `self`), `owned`, and `name` only when the caller owns the dependency. A refused write stores nothing. A caller without a session, or one who may not write the agent, gets the answer that path gave before, so no dependency is revealed.
- Existing published agents that break a rule are not migrated or listed (owner decision "Existing violators"). They keep working until their next save, which is refused with the list of what is missing.
- Proof: the route tests of `backend/open_webui/test/routers/test_models_access_update.py` (the 400 matrix of create, update, access update and toggle) and the module tests of `backend/open_webui/test/utils/test_agent_publish.py`, plus `make smoke`, which until the smoke check of the publish contract (#1074) is a regression run only. `AGENTS.md` § Critical Paths lists the module with that evidence.

## Alternatives considered

- **Only the kinds the WP2 interface can set** (from `design.md` § Decisions → Publish rules) — the other `meta` keys are writable through the API today, and each later work package would reopen this module.
- **Honour `knowledgeMode` now** (from `design.md` § Non-Goals and the owner decision "Knowledge mode") — the run-time resolution that gives the key its meaning arrives in WP4; until then the key cannot exempt a private knowledge base.
- **Exempt administrators** (from the owner decision "Administrators") — the owner bound administrators and guarded `POST /sync` too. Own reasoning: an administrator's published agent on a private dependency fails for employees just the same.
- **Migrate or list the existing violators** (from `design.md` § Non-Goals and the owner decision "Existing violators") — the owner chose refusal at the next save, with the list of what is missing.
- **Refuse instead of filter when a writer may not publish** (from `design.md` § Non-Goals and the owner decision "A writer who may not publish") — the grant filter stays unchanged and still unpublishes on save; the interface says so beforehand.
- **A publish rule for file items, or a warning in the publish dialog** (from #1104, options B and C) — the owner chose to record the risk instead. The rule would have changed the refusal schema and the co-publish dialog; the warning would not have covered the API.
- **Filter the stored grants again on an update without grants** (from `tasks.md` task 2.1) — the filter would drop the wildcard grant for a writer without `sharing.public_models`, who could then change a published agent's LLM unchecked.

## Consequences

- An existing published agent can become unsaveable until its dependencies are published; the refusal names them.
- An LLM an administrator has not made public cannot carry a published agent, which makes a missed manual step visible to whoever tries.
- A file attached to a published agent is public, whoever owns it; nothing warns the publisher (#1104).
- No reverse check: unpublishing or deleting a Skill, a knowledge base or an LLM leaves the agents that use it published until their next save (`design.md` § Non-Goals). The member reverse check is [its own decision](2026-12-10-agent-member-dependents.md) (#1072).
