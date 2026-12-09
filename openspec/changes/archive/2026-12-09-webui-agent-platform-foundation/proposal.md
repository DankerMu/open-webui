# Proposal

## Why

Plan 3 (`docs/plans/2026-12-08-agent-platform.md`) turns workspace custom models into agents. Its first work package (WP1) prepares the ground every later package stands on. The entry points still say "Models". The chat selector cannot tell an agent from an LLM. Employees have no workspace or sharing permission by default. `backend/open_webui/main.py` sits exactly at its baseline line count and may not grow, so no later package can register a router.

## What Changes

- The glossary gains the Plan 3 vocabulary, and its existing entries stop using "Agent" as a generic word.
- The Workspace tab bar reads 智能体, 技能, 知识库, 提示词, 工具, in that order. URLs do not change.
- The chat model selector marks agents and agent teams with a kind badge and offers a kind filter (大模型, 智能体, 团队).
- The router registration block of `main.py` moves into a new module. The served routes are identical.
- The deployment and the harness turn on nine default permissions: workspace access, sharing and public sharing, each for models, knowledge and skills. With them an employee can create these three kinds of resource and choose Public in the existing visibility dialog. Every start stores the default-permission record when none exists, so the variables decide only an instance's first start; on an instance that has already started, the LAN instance included, an administrator turns the nine on in the admin UI once. An operator document states this step and the check.

No migration, no new endpoint, no dependency change. The agent center, the skill center, the agent editor wording and every team feature belong to later work packages.

## Capabilities

### New Capabilities

- `agent-platform-vocabulary`: the glossary terms that name agents, agent teams, their parts, the LLM and the Workspace section.
- `webui-workspace-tabs`: order, labels, visibility and landing rule of the Workspace tab bar.
- `webui-selector-kinds`: classification of a selector entry as LLM, agent or agent team, its badge and the kind filter.
- `webui-router-registry`: one module registers the application's routers; the set of served routes is preserved.
- `webui-employee-workspace-permissions`: the nine default permissions the agent platform needs, where the deployment and the harness set them, and what the operator checks.

### Modified Capabilities

None.

## Impact

- **Frontend**: `src/routes/(app)/workspace/+layout.svelte`, `src/routes/(app)/workspace/+page.svelte`, `src/lib/components/chat/ModelSelector/Selector.svelte` (1363 lines, may not grow), `ModelSelector/ModelItem.svelte`, new `src/lib/utils/agent-kind.ts`, `src/lib/utils/workspace-tabs.ts` and `ModelSelector/model-filter.ts`, `i18next-parser.config.ts`, `src/lib/i18n/` (regenerated), `playwright.ocu.config.ts`, two new specs under `e2e/`.
- **Backend**: `backend/open_webui/main.py` (3043 lines, every request is routed through the moved block, shrinks), new `backend/open_webui/routers/registry.py`. `main.py` is not on the `AGENTS.md` Critical Paths list; the change treats the move with that rigour anyway.
- **Harness**: `scripts/dev-env.sh`, a new file under `smoke/`, `.env.example`, `scripts/verify-ui-ocu.py` (spec registration).
- **OCU repository** (`[ocu]`): `deploy/production-like-test/compose.webui.override.yml` and its structure test.
- **Docs**: `openspec/glossary.md`, new `docs/agent-platform-permissions.md`, `AGENTS.md` (Verification Matrix rows and one link under Project Identity), `docs/agents/verification-matrix.md`, two decision records under `docs/decisions/`.
- **Source of truth**: Plan 3 § Design 0 and 1, § 会碰到的超限文件, § 工作包与依赖 (row WP1), and the owner's decisions of 2026-12-09 recorded in `design.md`.

## Triage

One change, one epic (#1036) and eleven sub-issues, (#1037) to (#1047), one per task group except group 6, which has two (#1042 for 6.1, #1043 for 6.2). Each group's fixture level, risk packs and evidence floor are in `tasks.md` under that group. The upstream suggested level is kept for every group.

```text
Issue type: feature (groups 2, 4, 5, 7, 9), refactor (3, 6), test (8), docs (1, 10)
Fixture level: expanded (3, 4, 6, 7, 9), compact (2, 5, 8), none (1, 10)
Upstream suggested level: per group in tasks.md (agree for every group)
Blast radius: every chat (selector), every request (router block), every employee's permissions (harness, overlay)
Selected risk packs: per group in tasks.md
Evidence floor: the "Verify with" commands of each group, plus its browser spec where the group changes what the user sees
```
