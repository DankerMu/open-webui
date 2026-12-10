---
id: 2026-12-10-agent-no-hidden-state
title: An agent has no hidden state
kind: feature
status: implemented
date: 2026-12-10
supersedes: none
references: docs/plans/2026-12-08-agent-platform.md, webui-agent-center, DankerMu/open-webui#1073, 2026-12-10-agent-publish-rules
---

# An agent has no hidden state

## Problem

`meta.hidden` was stored as sent, for agents and LLMs alike. Every hidden filter of the interface (selector, `@` mention, default model, notes, automations) reads it from the entries of `GET /api/models`, so a hidden agent was left out of all of them. The agent center has no hide control: an agent is unpublished or disabled instead. The OpenSpec change is `webui-agent-center`, task group 9; its `design.md` § Decisions → No hidden agents and the owner decision "Hidden" hold the detail.

## Decision

- An agent (a row with `base_model_id`) has no hidden state. LLMs keep theirs.
- Write side: `filter_publish_grants` and `check_sync_publish` in `backend/open_webui/utils/agent_publish.py` remove `hidden` from the `meta` of the agent row they are given, in place, before any rule runs. Create, update, import and sync store that object, so they store the agent without the key, published or not. `routers/models.py` does not change.
- The key is dropped silently. The request succeeds with the answer it gave before, and no message says so.
- Access update passes the stored row and stores no `meta`, so the stored key stays until the next save.
- Read side: the agent branch of `get_all_models` in `backend/open_webui/utils/models.py` removes `hidden` from the entry's `info.meta`. An agent hidden earlier is listed at once. The branch for rows without `base_model_id` is not touched.
- The key is withheld from the chat model list only. The Workspace list, the single-model read and the export return rows as stored; a row not saved since may still carry it. No migration rewrites stored rows. The frontend filters do not change.
- Unpublishing or disabling an agent replaces hiding it.
- Proof: `backend/open_webui/test/routers/test_models_agent_hidden.py` (each write path, access update, the model list, the single-model read).

## Alternatives considered

- **Refuse a save that carries the key** (named by task 9.2 of the change) — Own reasoning: the hide controls of the list page still send the key, so their saves of an agent would fail; a silent drop keeps them working until they are removed.
- **A migration that rewrites stored rows** (from the issue's Out of Scope) — Own reasoning: the chat model list already withholds the key, so a stored row needs no rewrite, and a migration could not be undone.
- **Change the frontend filters** (from `design.md` § Goals / Non-Goals and § Decisions → No hidden agents) — about ten places read the key from the same list entries. Dropping it where the entry is built changes one place, and none of the filters.

## Consequences

- The hide controls of the list page stop working for agents until task groups 15, 16 and 30 remove them. The row switch still shows a toast that says the model is hidden, then the list is read again and the row shows as visible.
- The administrator's settings toggle `hidden` on agent entries too. That update already fails validation for an agent row (task group 8); after this change it would have no effect on an agent either.
- An agent hidden before this change becomes visible at once in the selector and every other chat model list.
- A hidden LLM stays hidden, and an update of that row keeps the key.
