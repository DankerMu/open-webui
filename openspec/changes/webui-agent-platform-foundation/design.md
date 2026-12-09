# Design

## Context

Source: Plan 3 (`docs/plans/2026-12-08-agent-platform.md`) § Design 0 and 1, § 会碰到的超限文件, and row WP1 of § 工作包与依赖. The owner settled the open branches of WP1 on 2026-12-09; they are the table under Decisions.

Facts read from the code at `19f48daa21`:

- **Workspace tabs.** `src/routes/(app)/workspace/+layout.svelte` (253 lines) renders five hand-written tab blocks in the order models, knowledge, prompts, skills, tools, each behind its own permission check. `+page.svelte` picks the landing tab in the order models, knowledge, prompts, tools, skills.
- **Selector.** `ModelSelector/Selector.svelte` is 1363 lines, the same as at the baseline, so it may not grow. It holds the filter state in `selectedTag` and `selectedConnectionType`, builds the filter options in a reactive block, and repeats the same two filter callbacks in the search and the non-search branch. `ModelItem.svelte` is 328 lines.
- **Preset flag.** The server marks a custom model with `preset: true` (`backend/open_webui/utils/models.py:232`). `ModelMeta` allows extra keys, so `meta.team` needs no schema change.
- **i18n.** `i18next-parser.config.ts` has `keepRemoved: false`: a key no scanned file uses is deleted. It scans `src/**/*.{js,svelte}` plus the `.ts` files listed by name. zh-CN has no `Agents`, `Agent`, `Team` or `LLM` key.
- **Router block.** `backend/open_webui/main.py` is 3043 lines, the same as at the baseline. Lines 822-865 are 33 `include_router` calls, two of them conditional (admin analytics, SCIM). The route table also depends on the process: `ENV` controls `/docs` and `/openapi.json`, `ENABLE_OCU_WORKSPACE` controls the workspace routes, and a frontend build adds mounts.
- **Permissions.**
  - `Config.get('user.permissions')` returns the stored row when persistent configuration is enabled and a row exists, and the import-time default otherwise (`backend/open_webui/models/config.py:141-147`). Persistent configuration is on by default (`config.py:3237`).
  - Four paths write the row: an administrator saving the default permissions (`routers/users.py:440-443`), a configuration import (`routers/configs.py:100-102`), the legacy configuration migration (`migrations/versions/3ff2c63645b8_reshape_config_to_per_key_rows.py`), and every application start: `main.py` calls `seed_registered_defaults()`, whose `Config.seed_defaults` (`models/config.py`) inserts every registered key that has no row, with the value the environment gives at that start. An instance that has started once therefore always holds the row. (Found while implementing task 8.1; the first draft listed three paths.)
  - A user's effective permissions are the defaults combined with those of the user's groups (`utils/access_control/__init__.py:43-67`).
  - The visibility dialog offers Public only when both the sharing and the public-sharing permission are on (`src/lib/components/workspace/common/AccessControl.svelte:532`), and the admin panel shows the public-sharing switch only under an enabled sharing switch (`admin/Users/Groups/Permissions.svelte:253`). The backend checks `sharing.public_*` only.
  - All nine variables exist in `config.py` and default to off.
- **Harness.**
  - `scripts/dev-env.sh` exports the backend environment; the OCU run and `make smoke-proxy` source it too. Backend pytest takes only four path values from it (`backend/conftest.py`), and shares `.run/data` with the development server.
  - `make smoke` runs `smoke/*.hurl` with the seeded administrator and reuses a running server.
  - The baseline browser walk ignores `e2e/ocu-*.e2e.ts` and has no model. The OCU run takes its specs from an explicit list in `playwright.ocu.config.ts` and `REQUIRED_SPECS` of `scripts/verify-ui-ocu.py`, signs in as a generated owner (`admin(page)` in `e2e/ocu-auth.ts`), and serves an LLM only after `enableStubProvider` (`e2e/ocu-skill-fixtures.ts`).
- **Selector reuse.** The agent editor uses the same selector for its base-model picker, in `selectionOnly` mode; `ModelItem.svelte` already receives that flag.
- **Glossary.** `openspec/glossary.md` already defines 工作区 as the OCU workspace of a chat, and uses "Agent" for the acting model in two entries. The `_Avoid_` line of 沙箱 lists "agent box"; that is a word to avoid, not a generic use.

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

| Branch               | Decision                                                                                                                                                                                                                                                                                                                                                           |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Scope                | WP1 only, as one change.                                                                                                                                                                                                                                                                                                                                           |
| Deployment cadence   | Production deploys only after all ten work packages. The half-renamed state after WP1 is accepted.                                                                                                                                                                                                                                                                 |
| Wording scope        | Only the entry points change: the Workspace tabs and the chat selector.                                                                                                                                                                                                                                                                                            |
| Workspace tabs       | 智能体, 技能, 知识库, 提示词, 工具; URLs unchanged.                                                                                                                                                                                                                                                                                                                |
| Selector             | Kind badge plus kind filter; list order unchanged.                                                                                                                                                                                                                                                                                                                 |
| Badge scope          | Badge on agents and teams only; all three kinds in the filter. The 大模型 and 智能体 options are always offered.                                                                                                                                                                                                                                                   |
| Permissions          | Nine variables in the OCU deploy overlay, effective on restart: workspace access, sharing and public sharing for models, knowledge and skills. A document with the check and the admin-UI fallback; no code default change, no database write. The owner raised the count from six to nine after review showed that the dialog offers Public only with sharing on. |
| Per-person sharing   | Accepted side effect of the sharing permissions: knowledge bases can be shared with named users or groups, and so can agents and Skills until WP2 and WP3 replace their dialogs.                                                                                                                                                                                   |
| Glossary             | All eight Plan 3 terms now; the 上传 skill entry waits for WP3.                                                                                                                                                                                                                                                                                                    |
| Team kind            | Ships in WP1; its filter option appears only when the list holds a team.                                                                                                                                                                                                                                                                                           |
| Permissions, amended | Because every start stores the record, the variables decide the permissions only at an instance's first start. The owner kept the variables (fresh installations and the harness) and made the admin-UI save the required step on an instance that has already started, the LAN instance included. Still no code default change and no migration.                  |
| Model access bypass  | The overlay's existing `BYPASS_MODEL_ACCESS_CONTROL: "true"` makes a Private agent visible to and usable by every employee once the nine permissions are on. Accepted for WP1, because production deploys only after all ten work packages; WP2 removes the bypass (#1059).                                                                                        |
| Agent editor wording | Moves to WP2, which splits the editor.                                                                                                                                                                                                                                                                                                                             |

### Glossary

Nine new entries: the eight terms the owner chose, plus 工作空间. The ninth is needed because 工作区 already means the OCU workspace of a chat and Plan 3 uses 工作空间 for the Open WebUI section; without an entry the two collide. 任务列表 and 调用方 describe things later packages build, and their entries say so. Entries follow the file's existing form: bold canonical term with the English name, one paragraph, an `_Avoid_` line.

### Workspace tabs

- New module `src/lib/utils/workspace-tabs.ts` owns the order and the permission rule. It exports the ordered tab ids with their addresses, `visibleWorkspaceTabs(user, config)` and `workspaceLanding(user, config)`. The layout and the landing page both call it, so the order exists once.
- `+layout.svelte` renders the tabs from that list. Labels stay literal `$i18n.t(...)` calls in the Svelte file, because the parser must see each key. The first tab's key changes from `Models` to `Agents`.
- Tab ids stay the URL segments (`models`, `skills`, …). The count store and the active marker are keyed by that segment today; keeping the ids keeps both working, and only the label of the first tab changes.
- `+page.svelte` calls `workspaceLanding`. Landing changes for one case only: a user who may view skills and a later tab now lands on skills, because skills moved to second place.
- The guard that sends a user away from an address they may not view stays as it is.

Alternative rejected: reorder the five blocks in place. It leaves the order written twice, in the layout and in the landing page, which is how the two already disagree today.

### Selector kinds

- New module `src/lib/utils/agent-kind.ts` exports `modelKind(model): 'llm' | 'agent' | 'team'`. Plan 3 names this module; WP2 reuses it for the agent center. It reads `model.preset` and `model.info.meta.team.members`, and requires `members` to be an array.
- New module `ModelSelector/model-filter.ts` takes over what `Selector.svelte` does inline today: building the filter options, deciding whether an entry passes the active filter, and the transition from one chosen filter value to the next state. It then gains the kind options, the kind match and the `kind:` transition.
  - The 大模型 and 智能体 options are always built; 团队 is built when the model list, without hidden entries, holds a team. The search term and the active filter play no part.
  - In `selectionOnly` mode it builds no kind option.
  - It receives the translate function as an argument and calls it with literal keys, and its path is added to the parser's `input` list, as two `.ts` files already are.
  - `Selector.svelte` keeps one more state variable for the kind and replaces its two duplicated filter chains and its option block with calls. The file ends shorter than 1363 lines.
- Filter values gain the prefix `kind:` beside `connection:` and `tag:`. One filter is active at a time, as today.
- `ModelItem.svelte` shows the badge after the name, using two literal branches (`Agent`, `Team`), and not in `selectionOnly` mode. The badge needs no change to `Selector.svelte`, so it does not wait for the extraction.
- The kind joins the condition that resets the highlight and the scroll position.
- Keys: `Agents` (tab), `Agent`, `Team`, `LLM`. `npm run i18n:parse` writes them into every locale; zh-CN gets 智能体, 智能体, 团队, 大模型. `Agent Team`, `Agent Center`, `Team Leader`, `Skill Center`, `Summon` and `Publish` from Plan 3's list are not added here: no WP1 code uses them, and the parser would delete them.

Alternative rejected: add the kind options inline in `Selector.svelte`. The file is at its ceiling, and the inline filter code is already written twice.

### Router registry

- New module `backend/open_webui/routers/registry.py` exports `register_routers(app)`. It holds the 33 registrations in their current order, with the two flags read in that module.
- `main.py` calls it at the place of the old block. Imports that only the block used move with it; an import `main.py` still needs stays.
- The route table is the oracle. A test lists `(path, sorted methods, name, tags)` for every API route of the application, in order, and compares the list with a committed snapshot. The snapshot is generated before the move and must not change in the move.
  - The test lives in `backend/open_webui/test/routers/` and takes the application from that directory's session `client`, so it runs under the same configuration alone and in the full suite. It first asserts the configuration the snapshot was taken under: `ENV` is `dev`, SCIM is off, admin analytics is on, the OCU workspace is on.
  - Mounts have no methods or tags and depend on a frontend build; the listing leaves them out.
  - The snapshot is a JSON file under `backend/open_webui/test/routers/__snapshots__/`, which the PR size check excludes and the Python line limit does not apply to.
- The conditional routers are tested on a fresh `FastAPI()` by calling `register_routers` with the SCIM flag and the admin-analytics flag each patched on and off, so no second import of `main` is needed. Admin analytics is on by default, so the snapshot alone cannot show that its condition survived.
- A decision record under `docs/decisions/implemented/architecture/` states the move and the two alternatives rejected here.

Alternative rejected: mount the new routers under an existing router, as `ocu_skills` is mounted under `ocu_workspaces`. Plan 3 adds four unrelated routers; none has a natural parent, and `main.py` would still have no spare line for the other in-place changes Plan 3 lists for it.

### Permissions

- **Harness.** `scripts/dev-env.sh` exports the nine variables as `true`, with a comment naming the failure they prevent. `.env.example` lists them.
- **Proof.** A new `smoke/*.hurl` file creates a user with role `user` through the administrator, under a generated address so that it can run twice, signs in as that user, reads `GET /api/v1/users/permissions`, asserts the nine on, `workspace.tools` and `workspace.prompts` off and the two access-grants keys on, and deletes the user. It writes no default-permission record. The harness database follows the variables only if it was created under them: the backend's first start on an empty `.run/data` stores the record from the variables then. A local `.run/data` created before task 7.1 keeps its stored record with the nine off, so the task resets it once (`make db-reset`); CI starts from an empty database. The harness sets no default group, so the user belongs to none.
- **Regression surface.** The OCU run and `make smoke-proxy` start from the same environment file, so both must stay green together with the baseline walk. No existing check was found that relies on an ordinary user lacking the Workspace.
- **Precedence guard.** A backend test pins the facts the operator document relies on. It replaces the defaults with a copy that has the nine on, stores a row with `workspace.models` off and reads it back off; without a row it reads the default. It asserts that persistent configuration is enabled. It asserts that the nine variables are unset in the test process and that the nine code defaults are then off. It restores the stored row it found, or deletes the one it wrote, because backend tests share `.run/data` with the development server and a row left behind would make the variables inert for `make smoke`. The test changes no production code.
- **Overlay.** `[ocu]` `deploy/production-like-test/compose.webui.override.yml` gains the nine variables, and the overlay structure test asserts them and the absence of the tools-access and access-grants variables.
- **Document.** `docs/agent-platform-permissions.md`, in Chinese like the other operator guides, with the content the spec lists.
- A decision record under `docs/decisions/implemented/feature/` states the nine permissions, why the code defaults stay off, and the alternatives the owner rejected (code defaults, a forced database write).

### Sketch seams under test

- **`modelKind(model)`** — the one place classification is decided; a pure function, so every edge case is cheap.
- **`model-filter.ts` exports** — the existing connection and tag behaviour is characterised here before the kind filter is added, without rendering the 1363-line selector.
- **`ModelItem` rendered with a model** — the badge is markup; only a render proves it.
- **`workspace-tabs.ts` exports** — order, visibility and landing for any permission set, without creating users and groups in a browser test.
- **The application's route table** (`app.routes`) — the highest seam that shows a moved registration changed nothing.
- **`register_routers` on a fresh app** — the only way to exercise both values of a start-time flag in one process.
- **`GET /api/v1/users/permissions` over HTTP in `make smoke`** — proves the variable names reach an ordinary user's effective permissions in a running stack.
- **`Config.get('user.permissions')`** — the seam where the stored row beats the default.
- **The `ModelItem` click callback** — proves the badge leaves selection alone without rendering the whole selector.
- **The browser** — one Playwright spec for the tab bar in the baseline walk, one for the selector in the OCU run, which is the only stack that can serve a model. Each ships in the same change as the UI it proves, because `AGENTS.md` requires `make verify-ui` evidence for a UI change.
- **The overlay file as its structure test parses it** — the existing seam for overlay content in the OCU repository.

## Open Questions

- None open. The overlay question is closed: the owner stated on 2026-12-09 that the LAN instance is deployed from images. `[ocu]` `deploy/up.sh` starts the Open WebUI service from the imported image with `docker-compose.webui.yml` plus `deploy/production-like-test/compose.webui.override.yml`, without building or pulling, and that file declares the service's `environment` with `!override`. A variable therefore reaches the container only when this file lists it; the image does not carry it.

None of the five items Plan 3 § Assumptions leaves for the fixture stage concerns WP1: they belong to WP2 (author data in the model list), WP4 (knowledge resolution), WP6 (stub model) and WP8 (member panel, task list card).

## Not yet specified

- When and how the roughly twenty other places that share the `Models` / `Model` key change their wording. Some list LLMs and agents together, so one replacement value is wrong for them; each needs its own look when its page is reworked.
- Whether the selector needs grouping or a default kind once many agents are published.

## Risks / Trade-offs

- **The harness gives every ordinary user the nine permissions.** No existing check was found to depend on the opposite; the harness task keeps the baseline walk, the OCU run and `make smoke-proxy` green.
- **The LAN instance already holds a default-permission record, so the variables are inert there.** Every start stores the record when it is missing, so an instance that has run before has one with the nine off. The document makes the admin-UI save the required step on such an instance, a few switches and one save, and the check confirms it.
- **A group permission hides a default that is still off.** The document's check must be done with a user in no group.
- **Sharing permissions open per-person sharing.** The owner accepted it; Plan 3 § Design 1 keeps `access_grants.allow_users` and `allow_groups` as they are.
- **The unused-import requirement on `main.py` is not fully mechanical.** `make lint-scoped` compares the count of findings with the baseline, so a removed old finding could hide a new one. The move task runs the unused-import rule on the file and shows the output.
- **The route snapshot is long.** It is reviewed once when it is generated and must show no hunk in the move.
- **`register_routers` reads flags in its own module.** A flag imported by value at module load cannot change later; the test patches the name the function reads.
- **`i18n:parse` rewrites every locale file.** The diff is large but generated, and i18n files do not count against the PR size limit.
- **A team badge can be forged before WP6.** Any owner of a custom model can write `meta.team` through the existing API and get the 团队 badge. It changes a label only; delegation does not exist until WP6.
