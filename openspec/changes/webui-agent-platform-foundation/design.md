# Design

## Context

Source: Plan 3 (`docs/plans/2026-12-08-agent-platform.md`) § Design 0 and 1, § 会碰到的超限文件, and row WP1 of § 工作包与依赖. The owner settled the open branches of WP1 on 2026-12-09; they are the table under Decisions.

Facts read from the code at `19f48daa21`:

- **Workspace tabs.** `src/routes/(app)/workspace/+layout.svelte` (253 lines) renders five hand-written tab blocks in the order models, knowledge, prompts, skills, tools, each behind its own permission check. `+page.svelte` picks the landing tab in the order models, knowledge, prompts, tools, skills.
- **Selector.** `ModelSelector/Selector.svelte` is 1363 lines, the same as at the baseline, so it may not grow. It holds the filter state in `selectedTag` and `selectedConnectionType`, builds the filter options in a reactive block, and repeats the same two filter callbacks in the search and the non-search branch. `ModelItem.svelte` is 328 lines.
- **Preset flag.** The server marks a custom model with `preset: true` (`backend/open_webui/utils/models.py:232`). `ModelMeta` allows extra keys, so `meta.team` needs no schema change.
- **i18n.** `i18next-parser.config.ts` has `keepRemoved: false`: a key no scanned file uses is deleted. It scans `src/**/*.{js,svelte}` plus the `.ts` files listed by name. zh-CN has no `Agents`, `Agent`, `Team` or `LLM` key.
- **Router block.** `backend/open_webui/main.py` is 3043 lines, the same as at the baseline. Lines 822-865 are 33 `include_router` calls, two of them conditional (admin analytics, SCIM).
- **Permissions.** `Config.get('user.permissions')` returns the stored row when one exists and the import-time default otherwise (`backend/open_webui/models/config.py:141-147`). The row is written only when an administrator saves the default permissions (`routers/users.py:440-443`). All six variables exist in `config.py` and default to off.
- **Harness.** `scripts/dev-env.sh` exports the backend environment. `make smoke` runs `smoke/*.hurl` with the seeded administrator. The baseline browser walk has no model; the OCU run serves a stub model.
- **Glossary.** `openspec/glossary.md` already defines 工作区 as the OCU workspace of a chat, and uses "Agent" for the acting model in two entries.

## Goals / Non-Goals

**Goals:**

- The five capabilities of `proposal.md`, each provable on its own.
- `main.py` and `Selector.svelte` end at or below their baseline line counts.
- Later work packages can register a router and classify a model without touching an oversized file.

**Non-Goals:**

- The agent center and skill center pages, the agent editor wording, the publish switch (WP2, WP3).
- Any other place that shows the shared `Models` / `Model` wording, including the admin settings page. The owner limited the wording change to the entry points.
- Changing the code defaults in `config.py`, or writing the default-permission record at start or by migration. Reintroduce a code default only if a second installation appears that does not go through the OCU overlay.
- Grouping or reordering the selector list by kind.
- Translations other than zh-CN for the new keys; the other locales fall back to the key.
- Creating a team. `meta.team` is only read here; WP6 writes it.
- Revising the 上传 skill glossary entry (WP3), and the `CONTEXT.md` amendments Plan 3 assigns to WP4, WP7 and WP9.

## Decisions

### Owner decisions of 2026-12-09

| Branch               | Decision                                                                                                                                                       |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Scope                | WP1 only, as one change.                                                                                                                                       |
| Deployment cadence   | Production deploys only after all ten work packages. The half-renamed state after WP1 is accepted.                                                             |
| Wording scope        | Only the entry points change: the Workspace tabs and the chat selector.                                                                                        |
| Workspace tabs       | 智能体, 技能, 知识库, 提示词, 工具; URLs unchanged.                                                                                                            |
| Selector             | Kind badge plus kind filter; list order unchanged.                                                                                                             |
| Badge scope          | Badge on agents and teams only; all three kinds in the filter.                                                                                                 |
| Permissions          | Six variables in the OCU deploy overlay, effective on restart; a document with the check and the admin-UI fallback; no code default change, no database write. |
| Glossary             | All eight Plan 3 terms now; the 上传 skill entry waits for WP3.                                                                                                |
| Team kind            | Ships in WP1; its filter option appears only when the list holds a team.                                                                                       |
| Agent editor wording | Moves to WP2, which splits the editor.                                                                                                                         |

### Glossary

Nine new entries: the eight terms the owner chose, plus 工作空间. The ninth is needed because 工作区 already means the OCU workspace of a chat and Plan 3 uses 工作空间 for the Open WebUI section; without an entry the two collide. 任务列表 and 调用方 describe things later packages build, and their entries say so. Entries follow the file's existing form: bold canonical term with the English name, one paragraph, an `_Avoid_` line.

### Workspace tabs

- New module `src/lib/utils/workspace-tabs.ts` owns the order and the permission rule. It exports the ordered tab ids with their addresses, `visibleWorkspaceTabs(user, config)` and `workspaceLanding(user, config)`. The layout and the landing page both call it, so the order exists once.
- `+layout.svelte` renders the tabs from that list. Labels stay literal `$i18n.t(...)` calls in the Svelte file, because the parser must see each key. The first tab's key changes from `Models` to `Agents`.
- `+page.svelte` calls `workspaceLanding`. Landing changes for one case only: a user who may view skills and a later tab now lands on skills, because skills moved to second place.
- The guard that sends a user away from an address they may not view stays as it is.

Alternative rejected: reorder the five blocks in place. It leaves the order written twice, in the layout and in the landing page, which is how the two already disagree today.

### Selector kinds

- New module `src/lib/utils/agent-kind.ts` exports `modelKind(model): 'llm' | 'agent' | 'team'`. Plan 3 names this module; WP2 reuses it for the agent center.
- New module `ModelSelector/model-filter.ts` takes over what `Selector.svelte` does inline today: building the filter options and deciding whether an entry passes the active filter. It then gains the kind options and the kind match.
  - It receives the translate function as an argument and calls it with literal keys, and its path is added to the parser's `input` list, as two `.ts` files already are.
  - `Selector.svelte` keeps one more state variable for the kind and replaces its two duplicated filter chains and its option block with calls. The file ends shorter than 1363 lines.
- Filter values gain the prefix `kind:` beside `connection:` and `tag:`. One filter is active at a time, as today.
- `ModelItem.svelte` shows the badge after the name, using two literal branches (`Agent`, `Team`).
- Keys: `Agents` (tab), `Agent`, `Team`, `LLM`. `npm run i18n:parse` writes them into every locale; zh-CN gets 智能体, 智能体, 团队, 大模型. `Agent Team`, `Agent Center`, `Team Leader`, `Skill Center`, `Summon` and `Publish` from Plan 3's list are not added here: no WP1 code uses them, and the parser would delete them.

Alternative rejected: add the kind options inline in `Selector.svelte`. The file is at its ceiling, and the inline filter code is already written twice.

### Router registry

- New module `backend/open_webui/routers/registry.py` exports `register_routers(app)`. It holds the 33 registrations in their current order, with the two flags read in that module.
- `main.py` calls it at the place of the old block. Imports that only the block used move with it; an import `main.py` still needs stays.
- The route table is the oracle. A test lists `(path, sorted methods, name, tags)` for every route of the application and compares the list with a committed snapshot. The snapshot is generated before the move and must not change in the move.
- The conditional routers are tested on a fresh `FastAPI()` by calling `register_routers` with each flag patched on and off, so no second import of `main` is needed.

Alternative rejected: mount the new routers under an existing router, as `ocu_skills` is mounted under `ocu_workspaces`. Plan 3 adds four unrelated routers; none has a natural parent, and `main.py` would still have no spare line for the other in-place changes Plan 3 lists for it.

### Permissions

- **Harness.** `scripts/dev-env.sh` exports the six variables as `true`, each line with a comment naming the failure it prevents. `.env.example` lists them.
- **Proof.** A new `smoke/*.hurl` file creates a user with role `user` through the administrator, signs in as that user, reads `GET /api/v1/users/permissions` and asserts the six on and `workspace.tools` off. It writes no default-permission record, so the harness database keeps following the variables.
- **Precedence guard.** A backend test pins the two facts the operator document relies on: without a stored row `Config.get('user.permissions')` is the default, and with a stored row it is the row. It also asserts that the six code defaults are off when the variables are unset. The test changes no production code.
- **Overlay.** `[ocu]` `deploy/production-like-test/compose.webui.override.yml` gains the six variables, and the overlay structure test asserts them and the absence of the tools variable.
- **Document.** `docs/agent-platform-permissions.md`, in Chinese like the other operator guides, with the content the spec lists.

### Sketch seams under test

- **`modelKind(model)`** — the one place classification is decided; a pure function, so every edge case is cheap.
- **`model-filter.ts` exports** — the existing connection and tag behaviour is characterised here before the kind filter is added, without rendering the 1363-line selector.
- **`ModelItem` rendered with a model** — the badge is markup; only a render proves it.
- **`workspace-tabs.ts` exports** — order, visibility and landing for any permission set, without creating users and groups in a browser test.
- **The application's route table** (`app.routes`) — the highest seam that shows a moved registration changed nothing.
- **`register_routers` on a fresh app** — the only way to exercise both values of a start-time flag in one process.
- **`GET /api/v1/users/permissions` over HTTP in `make smoke`** — proves the variable names reach an ordinary user's effective permissions in a running stack.
- **`Config.get('user.permissions')`** — the seam where the stored row beats the default.
- **The browser** — one Playwright check for the tab bar in the baseline walk, one for the selector in the OCU run, which is the only stack that serves a model. They give the screenshots `AGENTS.md` requires for a UI change.
- **The overlay file as its structure test parses it** — the existing seam for overlay content in the OCU repository.

## Open Questions

- Is `deploy/production-like-test/compose.webui.override.yml` the overlay the LAN instance is started from? The owner was told this assumption on 2026-12-09 and asked to correct it if wrong. If it is another file, the overlay task moves there; nothing else changes.

None of the five items Plan 3 § Assumptions leaves for the fixture stage concerns WP1: they belong to WP2 (author data in the model list), WP4 (knowledge resolution), WP6 (stub model) and WP8 (member panel, task list card).

## Not yet specified

- When and how the roughly twenty other places that share the `Models` / `Model` key change their wording. Some list LLMs and agents together, so one replacement value is wrong for them; each needs its own look when its page is reworked.
- Whether the selector needs grouping or a default kind once many agents are published.

## Risks / Trade-offs

- **The harness gives every ordinary user the six permissions.** An existing browser or backend check may assume an ordinary user has no Workspace. The harness task runs the full browser walk and fixes what it breaks in the same change.
- **A stored default-permission record on the LAN instance makes the variables inert.** The document's check finds it; the fallback is one save in the admin UI.
- **The route snapshot is long.** It is reviewed once when it is generated and must show no hunk in the move.
- **`register_routers` reads flags in its own module.** A flag imported by value at module load cannot change later; the test patches the name the function reads.
- **`i18n:parse` rewrites every locale file.** The diff is large but generated, and i18n files do not count against the PR size limit.
- **A team badge can be forged before WP6.** Any owner of a custom model can write `meta.team` through the existing API and get the 团队 badge. It changes a label only; delegation does not exist until WP6.
