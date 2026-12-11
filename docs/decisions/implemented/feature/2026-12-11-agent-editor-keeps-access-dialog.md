---
id: 2026-12-11-agent-editor-keeps-access-dialog
title: The agent editor keeps the access dialog for every caller
kind: feature
status: implemented
date: 2026-12-11
supersedes: none
references: docs/plans/2026-12-08-agent-platform.md, webui-agent-center, DankerMu/open-webui#1083, 2026-12-09-agent-platform-default-permissions
---

# The agent editor keeps the access dialog for every caller

## Problem

Plan 3 gave employees one way to share an agent: publish it to everyone. The agent editor was to show an employee the 发布 switch in place of the 访问 button, and to keep the access dialog for administrators.

The plan did not state one consequence. The nine default permissions already let an employee share an agent with named people or groups. Without the dialog, an employee could not revoke or narrow such a share of their own agent, and would have to ask an administrator.

The question was put to the owner on 2026-12-11, before the part of #1083 that would have hidden the button, with three options: accept the consequence; keep the 访问 button for employees; put that part on hold.

## Decision

- The owner chose to keep the 访问 button for employees.
- In the agent editor every caller has the 发布 switch (`src/lib/components/workspace/Models/PublishSwitch.svelte`) and the 访问 button, beside the agent's name. Both are bound to the same list of grants, so each shows what the other changed.
- The switch adds or removes the grant to every user and keeps grants to named people and groups. Sharing with named people or groups, and revoking it, is done in the dialog.
- The administrator's LLM settings page shows no switch and keeps its 访问 button.
- Proof: `e2e/agent-publish.e2e.ts` (a member publishes with the switch; a group grant survives; dialog and switch in step) and `e2e/ocu-agent-editor-bindings.e2e.ts` (no switch on the LLM settings page).

## Alternatives considered

- **The dialog for administrators only** (Plan 3 and the first design of the change) — rejected by the owner: an employee must be able to take back a share they gave.
- **Put the question on hold and leave the button as it is** — the same interface for now, without a decision; rejected by the owner in favour of deciding.
- **A separate control for revoking named shares** — Own reasoning: the dialog already does it, and a second control would repeat it.

## Consequences

- Two controls write one list. Neither lets a user store what the other excludes: a model write never keeps an `anyone:*` grant, and the grant to every user is removed by the switch's off and by the dialog's Private alike.
- "Sharing is only publishing" no longer holds in the agent editor. The plan's lines that said so are corrected.
- The Skill center of WP3 is not decided by this. Whether an employee gets the access dialog there is asked when WP3 is specified.
- An agent shared with named people or groups stays readable by them after it is unpublished; the switch does not remove those grants.
