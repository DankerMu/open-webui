# Proposal

## Why

Plan 3 (`docs/plans/2026-12-08-agent-platform.md`) turns workspace custom models into agents. Its first work package (WP1) prepares the ground every later package stands on. The entry points still say "Models". The chat selector cannot tell an agent from an LLM. Employees have no workspace permission by default. `backend/open_webui/main.py` sits exactly at its line ceiling, so no later package can register a router.

## What Changes

- The glossary gains the Plan 3 vocabulary, and its existing entries stop using "Agent" as a generic word.
- The Workspace tab bar reads 智能体, 技能, 知识库, 提示词, 工具, in that order. URLs do not change.
- The chat model selector marks agents and agent teams with a kind badge and offers a kind filter (大模型, 智能体, 团队).
- The router registration block of `main.py` moves into a new module. The served routes are identical.
- The deployment and the harness turn on six default permissions, so an employee can create and publish agents, knowledge bases and Skills. An operator document states the check after a restart and the fallback in the admin UI.

No migration, no new endpoint, no dependency change. The agent center, the skill center, the agent editor wording and every team feature belong to later work packages.

## Capabilities

### New Capabilities

- `agent-platform-vocabulary`: the glossary terms that name agents, agent teams, their parts, the LLM and the Workspace section.
- `webui-workspace-tabs`: order, labels, visibility and landing rule of the Workspace tab bar.
- `webui-selector-kinds`: classification of a selector entry as LLM, agent or agent team, its badge and the kind filter.
- `webui-router-registry`: one module registers the application's routers; the set of served routes is preserved.
- `webui-employee-workspace-permissions`: the six default permissions the agent platform needs, where the deployment and the harness set them, and what the operator checks.

### Modified Capabilities

None.

## Impact

- **Frontend**: `src/routes/(app)/workspace/+layout.svelte`, `src/routes/(app)/workspace/+page.svelte`, `src/lib/components/chat/ModelSelector/Selector.svelte` (1363 lines, may not grow), `ModelSelector/ModelItem.svelte`, new `src/lib/utils/agent-kind.ts` and `ModelSelector/model-filter.ts`, `i18next-parser.config.ts`, `src/lib/i18n/` (regenerated).
- **Backend**: `backend/open_webui/main.py` (3043 lines, a Critical Path, shrinks), new `backend/open_webui/routers/registry.py`.
- **Harness**: `scripts/dev-env.sh`, `scripts/smoke.sh`, `.env.example`.
- **OCU repository** (`[ocu]`): `deploy/production-like-test/compose.webui.override.yml` and its structure test.
- **Docs**: `openspec/glossary.md`, new `docs/agent-platform-permissions.md`, `AGENTS.md` Verification Matrix, `docs/agents/verification-matrix.md`.
- **Source of truth**: Plan 3 § Design 0 and 1, § 会碰到的超限文件, § 工作包与依赖 (row WP1), and the owner's decisions of 2026-12-09 recorded in `design.md`.
