---
id: 2026-12-08-hard-fork-from-upstream
title: The repository stops syncing with upstream Open WebUI
kind: process
status: implemented
date: 2026-12-08
supersedes: none
references: docs/plans/2026-12-08-agent-platform.md; AGENTS.md Module Boundaries; CONTEXT.md Bounded Contexts; constraints.yaml baseline
---

# The repository stops syncing with upstream Open WebUI

## Problem

Since 2026-09-20 the fork has tracked upstream Open WebUI, and staying rebase-able was a first-class constraint. New behavior had to land beside upstream code, in new modules, and an upstream file took the smallest possible diff.

Plan 3 (`docs/plans/2026-12-08-agent-platform.md`) turns the workspace pages, the model selector, the delegation chain and skill storage into an agent platform. Those are upstream's own modules. Built beside them, the platform would need a second copy of each, which the Code Canonicality rules forbid. Built inside them under the minimal-diff rule, it cannot be built at all.

## Decision

The owner decided on 2026-12-08:

- **No upstream sync.** Upstream tag v0.11.3 (`2a960a5`) is the last upstream base. The repository takes no rebase and no merge from `open-webui/open-webui`. An upstream fix is taken by porting it by hand as an ordinary change.
- **Inherited code is the project's own.** A change may rework a file inherited from upstream when its task names that file: a plan, an OpenSpec fixture or an issue. The rule that new behavior stays off the "upstream spine", and the minimal-diff rule that protected rebases, are withdrawn.

The decision changes no gate:

- `constraints.yaml baseline.rev` stays the scope base of every gate. A file added since that commit meets the full L3 gate. A file modified since that commit may not gain lint violations, and may not gain lines while it is over 800 lines (`scripts/lint-scoped.sh`). A higher line ceiling for one file still needs the owner's approval and an entry under `size_limits.bounded_overrides`.
- Refactoring a file the task does not name stays forbidden. The reason is now a focused diff, no longer a clean rebase.
- A dependency upgrade still needs explicit confirmation, and an Alembic migration must still be named in a plan.

The owner also allowed large changes to the sibling `open-computer-use` checkout. That repository records its own decisions when the OCU work of Plan 3 lands.

## Alternatives considered

- **Keep tracking upstream and build the platform on seams** — the workspace pages, the selector and the delegation chain would each exist twice, or upstream's version would stay visible next to the new one.
- **Keep tracking upstream and carry large patches** — every sync would re-resolve conflicts in the files Plan 3 changes most (`Chat.svelte`, `middleware.py`, `ModelEditor.svelte`), for as long as the project lives.
- **Contribute the platform upstream** — it depends on the OCU sandbox and on this deployment's rules, and the project controls neither acceptance nor timing upstream.

## Consequences

- Upstream security fixes and features stop arriving on their own. Nobody is assigned to watch upstream advisories; that is an open follow-up.
- Because a file over 800 lines may not grow, a rework of an oversized inherited file starts by extracting code into new modules.
- "Upstream" in the gate descriptions, in `constraints.yaml` and in `docs/agents/` now means the code as it stood at v0.11.3. Those texts are left as they are.
- These records rejected an alternative because it touched the upstream spine or broke the rebase rule. Their decisions stand; that one reason no longer applies if the question is reopened:
  - `2026-10-22-ocu-harness-computer-use-tool`
  - `2026-10-27-messages-unsigned-thinking`. Its archive trigger, a rebase onto upstream v0.11.4, can no longer fire.
  - `2026-10-27-terminal-claude-gateway`
  - `2026-11-02-ocu-video-production`
  - `2026-11-06-knip-gate-fork-touched-lines`
  - `2026-11-07-ocu-uploaded-skills`
  - `2026-11-11-ocu-knowledge-file-copy`
- The repository's `LICENSE` files are unchanged and keep applying. This record did not review them.
