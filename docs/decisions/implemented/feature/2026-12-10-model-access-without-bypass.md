---
id: 2026-12-10-model-access-without-bypass
title: Model access control is no longer bypassed, and an administrator makes each LLM public by hand
kind: feature
status: implemented
date: 2026-12-10
supersedes: 2026-10-22-ocu-harness-computer-use-tool (visibility half only)
references: docs/plans/2026-12-08-agent-platform.md, webui-agent-center, DankerMu/open-webui#1059, DankerMu/open-webui#1075, DankerMu/open-webui#1076, DankerMu/open-computer-use#309, 2026-10-22-ocu-harness-computer-use-tool, 2026-12-09-agent-platform-default-permissions, 2026-12-10-agent-publish-rules
---

# Model access control is no longer bypassed, and an administrator makes each LLM public by hand

## Problem

The `[ocu]` deployment overlay set `BYPASS_MODEL_ACCESS_CONTROL: "true"`, so every signed-in user could list and use every model ([the 2026-10-22 record](../architecture/2026-10-22-ocu-harness-computer-use-tool.md), owner decision 4). Once employees can create agents ([default permissions](2026-12-09-agent-platform-default-permissions.md)), that also listed every private agent for every employee, and let every employee use it. The OpenSpec change is `webui-agent-center`; its `design.md` § Context "Access without the bypass", § Decisions → Access without the bypass (#1059) and the owner decision "LLM visibility after the bypass is removed (#1059)" hold the detail. Plan 3 records the same choice as Ledger 36.

## Decision

- The overlay no longer sets `BYPASS_MODEL_ACCESS_CONTROL` (#1059, DankerMu/open-computer-use#309). The harness never set it, and it defaults to off.
- Grants decide who lists and uses a model. An ordinary user is offered a model, and may chat with it, only when the user owns its row or holds a read grant on it, directly, through a group or through `user:*:read`. To chat with an agent, the same holds for every model on its `base_model_id` chain. A model without a row is offered to administrators only. This is inherited behaviour; no production code changes.
- An administrator makes each LLM public by hand, in the model settings of the admin panel, and does so again for every LLM added later. For an LLM without a row, making it public writes the row. Nothing automates this step (owner decision).
- `docs/agent-platform-permissions.md` states the step, what a missed LLM does, what happens to agents published earlier, and the check: an ordinary user in no group is offered every LLM in the chat selector and is not offered another user's unpublished agent.
- Proof: `backend/open_webui/test/utils/test_model_access_without_bypass.py` (#1075) pins who lists and who may use each kind of model and agent, and asserts that the variable is unset in its process. The overlay structure test of the OCU repo (`tests/deploy/test_overlay_structure.py`) asserts that the WebUI service's environment has no such entry.
- This record supersedes the visibility half of the 2026-10-22 record: the second half of its title, owner decision 4, its paragraph "Visibility (OCU deploy overlay)" and the alternatives that compare per-model rows with the bypass. Its tool-attachment half stands. That record rejected per-model rows with read grants; this record chooses them, for the LLMs an administrator makes public.

## Alternatives considered

- **Grant `user:*:read` automatically to every LLM row** (from `design.md` § Non-Goals and the owner decision "LLM visibility after the bypass is removed") — the owner chose a manual step. Own reasoning: a grant on rows reaches only rows that exist, while a provider model has no row until someone writes one, so a new LLM would still need a step.
- **Change the default so that a row-less LLM is offered to everyone** (from `design.md` § Decisions → Access without the bypass and the owner decision "LLM rule") — the removal changes no production code, and the publish rules treat a hop without a row as not public. Own reasoning: the default sits in inherited access code that every chat request passes; and every new provider model would be open without an administrator choosing it, which is the bypass again for LLMs.
- **Keep the bypass** (from the [default permissions record](2026-12-09-agent-platform-default-permissions.md), § Consequences, and `design.md` § Context) — with it, an agent an employee leaves Private is listed for and usable by every employee. The owner accepted that for WP1 only; Plan 3 Ledger 36 removes the bypass. Own reasoning: while every model is open, the publish rules protect nothing.

## Consequences

- After the upgrade, employees are offered only the LLMs that are already public or shared with them, until the administrator has made each one public.
- A missed LLM is not offered to employees, and an agent based on it cannot be published; the refusal makes the omission visible to whoever tries.
- An agent published earlier on an LLM that is not public stays listed for employees, but their chat requests are refused until the administrator makes that LLM public.
- Nothing guards the manual step except the check of the operator document. Since (#1114) and (#1098) the public switch of the model settings shows the server's refusal, and agent rows no longer offer it, but the check, not the switch, confirms the step.
- The `ocu-harness-computer-use-tool` spec is modified by the change's delta; its Purpose sentence is corrected when the change is archived.
