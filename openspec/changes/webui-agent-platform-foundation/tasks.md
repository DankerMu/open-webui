# Tasks

Every task group is one module. A group that changes what the user sees carries its browser check, because `AGENTS.md` requires `make verify-ui` evidence in the same change as a UI change. Groups name the task groups they depend on.

## 1. Glossary

Depends on: none.

- [ ] 1.1 Add the nine entries to `openspec/glossary.md` (智能体, 主智能体, 大模型, 智能体团队, 团队领导, 成员, 任务列表, 调用方, 工作空间), each with its English name and `_Avoid_` line as `specs/agent-platform-vocabulary` requires. The 智能体 and 智能体团队 entries carry the two structural definitions; the 任务列表 and 调用方 entries say that a later Plan 3 work package builds them. Add 工作空间 to the `_Avoid_` line of 工作区. Replace the generic "Agent" in the definition text of existing entries with 智能体. Leave the 上传 skill entry untouched. Verify with explicit checks, each shown in the PR as the command or the quoted glossary line:
  - one heading per new term;
  - the `_Avoid_` line of 智能体 holds 专家 and 模型, that of 团队领导 holds 主理人, that of 大模型 holds 模型;
  - the sentence of the 智能体 entry that says an agent is a workspace custom model, and the sentence of the 智能体团队 entry that says a team is an agent with a member list and is its own team leader;
  - the sentence of the 任务列表 entry and of the 调用方 entry that says a later Plan 3 work package builds it;
  - the 工作空间 entry names 工作区 as a different thing, and the `_Avoid_` line of 工作区 holds 工作空间;
  - a case-sensitive search for the standalone word "Agent" over the definition text of the pre-existing entries, without `_Avoid_` lines, has no hit;
  - `git diff` shows no changed line in the 上传 skill entry.

  `make doc-gate` stays green.

Risk packs:

- Documentation — selected: the glossary is the deliverable. Covered by the explicit checks of 1.1 and `make doc-gate`.
- Every other pack — not selected: one Markdown file, no runtime behaviour.

Suggested fixture level: none - one documentation file, no runtime behaviour.
Minimal mergeable slice: atomic - one file whose entries reference each other (工作空间 and 工作区, 智能体团队 and 团队领导); a partial glossary would define a term by an undefined one.

## 2. Kind badge

Depends on: none.

- [ ] 2.1 Add `src/lib/utils/agent-kind.ts` with `modelKind(model)` and its Vitest file, test first. Cases: preset without `info.meta.team`; preset with one member; `team` not an object; `team` without `members`; `members` an empty array; `members` a non-empty string; non-preset with members; `team.members` beside `info` instead of under `info.meta`; missing `info`. `members` counts only when it is an array.
- [ ] 2.2 Show the kind badge in `ModelSelector/ModelItem.svelte` after the entry name, component test first: an agent shows `Agent`, a team shows `Team`, an LLM shows neither, no badge in `selectionOnly` mode, and a click calls the click callback once on the entry whose value attribute is the entry's id. Run `npm run i18n:parse` and set the zh-CN values of `Agent` and `Team` to 智能体 and 团队. This task owns those two keys.
- [ ] 2.3 Add the OCU-run spec `e2e/ocu-selector-kinds.e2e.ts` and register it in the spec list of `playwright.ocu.config.ts` and in `REQUIRED_SPECS` of `scripts/verify-ui-ocu.py`. As the run's owner (`admin(page)`), call `enableStubProvider`, create one custom model without members and one with `info.meta.team.members` through the API, open the chat selector in the zh-CN locale, and assert: the badges 智能体 and 团队; no badge on the stub LLM; selecting the badged agent makes it the chat's selected model; the base-model picker of the agent editor shows no badge. In `finally`, delete both models and restore the provider configuration. Save a screenshot under `.run/ui-evidence/`. Add "Selector kinds" to the `make verify-ui-ocu` row of the `AGENTS.md` Verification Matrix that begins "Video switch", and the matching entry to `docs/agents/verification-matrix.md` with what a pass does not prove; show `LC_ALL=C wc -c AGENTS.md` and the longest line in bytes, within 32768 and 307.

Verify with `make test-frontend`, `make typecheck`, `make lint-scoped`, `make coverage-gate PART=frontend`, `make verify-ui-ocu`, `make doc-gate`.

Risk packs:

- Schema / field names — selected: the kind is read from `preset` and `info.meta.team.members`. Covered by the nine `modelKind` cases of 2.1.
- Legacy compatibility — selected: a click still selects the entry, and `selectionOnly` mode (the agent editor's base-model picker) shows no badge. Covered by the component cases of 2.2 and the browser assertions of 2.3.
- Documentation — selected: the Verification Matrix row and its `verification-matrix.md` entry. Covered by `make doc-gate` and the byte counts.
- Config / project setup — selected: 2.2 runs `npm run i18n:parse`, which rewrites every locale, and 2.3 registers a spec in `playwright.ocu.config.ts` and `REQUIRED_SPECS`. Covered by the zh-CN values of 2.2 and `make verify-ui-ocu` running the new spec.
- Concurrency / shared state — selected: 2.3 changes the provider configuration and creates two models in the run's stack. Covered by the `finally` of 2.3 that deletes both models and restores the provider configuration, and by the rest of `make verify-ui-ocu` staying green.
- Public API, File IO, Auth, Resource limits, Error handling, Release — not selected: no endpoint, file, permission, limit, failure path or dependency is touched; the badge only renders.

Suggested fixture level: compact - one pure function and markup in one component; no shared state, no entry-point logic.
Minimal mergeable slice: atomic - `modelKind` may not merge without a caller (`AGENTS.md` § Code Canonicality), the badge is its first caller, and the badge may not merge without its browser evidence.

## 3. Selector filter extraction

Depends on: none.

- [ ] 3.1 Extract the existing filter logic of `ModelSelector/Selector.svelte` into `ModelSelector/model-filter.ts` without changing behaviour: building the connection and tag options, matching an entry against the active tag or connection, and the transition from a chosen filter value to the next tag and connection state, including the empty value that clears both. Write the Vitest file first as a characterisation of today's behaviour: local, external, direct; tag match without regard to case; no filter; switching between a tag and a connection; clearing. Then replace the two duplicated filter chains, the option block and the transition in the selector with calls. The module takes the translate function as a parameter named `t`; add the module to the `input` list of `i18next-parser.config.ts` and run `npm run i18n:parse`: the locale files must show no change. `Selector.svelte` ends below 1363 lines. Verify with `make test-frontend`, `make typecheck`, `make lint-scoped`, `make coverage-gate PART=frontend`, and `make verify-ui-ocu` to show the existing selector flows still pass.

Risk packs:

- Legacy compatibility — selected: the connection and tag filters must behave exactly as before. Covered by the characterisation cases of 3.1, written before the move, and the existing selector flows in `make verify-ui-ocu`.
- Config / project setup — selected: the module joins the `input` list of `i18next-parser.config.ts`. Covered by `npm run i18n:parse` showing no locale change.
- Concurrency / shared state — selected: the two filter state variables move from inline code to a transition function. Covered by the switching and clearing cases of 3.1.
- Public API, File IO, Schema, Auth, Resource limits, Error handling, Release, Documentation — not selected: no endpoint, file, field, permission, limit, failure path, dependency or document changes.

Suggested fixture level: expanded - the selector is the shared entry point of every chat, and the task moves working code out of an oversized file.
Minimal mergeable slice: atomic - the two filter chains, the option block and the transition share the two state variables; extracting one alone would leave the same rule written in two places.

## 4. Kind filter

Depends on: 2, 3.

- [ ] 4.1 Add the kind filter to `model-filter.ts`, test first: the options `LLM` and `Agent` always, `Team` only when the model list without hidden entries holds a team, in that order and before the connection and tag options; no kind option in `selectionOnly` mode; the search term and the active filter do not change the options; a `kind:` value selects by `modelKind`; choosing a kind clears tag and connection, choosing a tag or connection clears the kind, and the empty value clears all three; a hidden agent is not matched when hidden entries are not included. Run `npm run i18n:parse` and set the zh-CN value of `LLM` to 大模型. This task owns that key only.
- [ ] 4.2 Wire the kind into `Selector.svelte`: one more state variable, passed to the module's calls, and joined to the condition that resets the highlight and the scroll position. `Selector.svelte` stays below 1363 lines.
- [ ] 4.3 Extend `e2e/ocu-selector-kinds.e2e.ts`: the filter row offers 大模型, 智能体 and 团队 first; choosing 大模型 lists only the stub LLM; with 智能体 active, a search term lists only the matching agent; choosing "all" lists every kind again; after choosing a kind that still lists the chat's selected model the highlight is on that model, and after choosing a kind that does not list it the highlight is on the first listed entry; the base-model picker of the agent editor has no kind option. Save a screenshot under `.run/ui-evidence/`.

Verify with `make test-frontend`, `make typecheck`, `make lint-scoped`, `make coverage-gate PART=frontend`, `make verify-ui-ocu`.

Risk packs:

- Legacy compatibility — selected: tag and connection filtering and the `selectionOnly` picker stay as they are. Covered by the 3.1 cases kept green and the `selectionOnly` cases of 4.1 and 4.3.
- Concurrency / shared state — selected: one more filter state variable; one active filter at a time; the highlight and scroll reset on a kind change. Covered by the transition cases of 4.1 and the highlight assertions of 4.3.
- Config / project setup — selected: the `LLM` key enters every locale. Covered by `npm run i18n:parse` and the zh-CN value.
- Public API, File IO, Schema, Auth, Resource limits, Error handling, Release, Documentation — not selected: no endpoint, file, new field (the kind reuses `modelKind`), permission, limit, failure path, dependency or document changes.

Suggested fixture level: expanded - the selector is the shared entry point of every chat.
Minimal mergeable slice: atomic - the module change has no effect until the selector passes the kind, and the selector change may not merge without its browser evidence.

## 5. Workspace tabs

Depends on: none.

- [ ] 5.1 Add `src/lib/utils/workspace-tabs.ts` and its Vitest file, test first: the order agents, skills, knowledge, prompts, tools with ids equal to the URL segments (`models`, `skills`, `knowledge`, `prompts`, `tools`) and the five addresses; `visibleWorkspaceTabs` for an administrator with plugins on and off, for each single permission, for the pair `workspace.models` and `workspace.skills` (exactly those two tabs, in that order), for `workspace.tools` with plugins off, and for no permission; `workspaceLanding` for the same cases, including an administrator, skills before knowledge, only tools with plugins off, and `/` for none.
- [ ] 5.2 Render the tab bar of `src/routes/(app)/workspace/+layout.svelte` from that list with the first label `Agents`, keeping each tab's count and active marker keyed by its id, and make `+page.svelte` use `workspaceLanding`. Run `npm run i18n:parse` and set the zh-CN value of `Agents` to 智能体. The address guard is not edited.
- [ ] 5.3 Add `e2e/workspace-tabs.e2e.ts` to the baseline walk. It sets the zh-CN locale itself (`localStorage` `locale`, then reload) and does not import the OCU fixtures. As the seeded administrator: read the number of custom models through the API, then create two custom models; open `/workspace`; assert the five labels in order and that no tab reads 模型; the 智能体 tab is active and shows the count read before plus 2; click each tab and assert its address; open `/workspace/skills` directly and assert the active tab. As a user with role `user` created through the API: open `/workspace/prompts` and assert the browser ends at `/`. Delete the two models and the user in `finally`, so a failed run leaves nothing behind. Save a screenshot under `.run/ui-evidence/`. Add "Workspace tabs" to the `make verify-ui` row of the `AGENTS.md` Verification Matrix and the matching entry to `docs/agents/verification-matrix.md`; show the byte counts as in 2.3.

Verify with `make test-frontend`, `make typecheck`, `make lint-scoped`, `make coverage-gate PART=frontend`, `make verify-ui`, `make doc-gate`. When a locale file conflicts with another branch, rebase and run `npm run i18n:parse` again; do not merge locale files by hand.

Risk packs:

- Auth / permissions — selected: tab visibility and landing follow the workspace permissions. Covered by the permission cases of 5.1 and the ordinary user sent to `/` in 5.3; the address guard is not edited.
- Legacy compatibility — selected: URLs, the count store and the active marker stay keyed by the URL segment. Covered by the address and count assertions of 5.3.
- Documentation — selected: the Verification Matrix row and its entry. Covered by `make doc-gate` and the byte counts.
- Concurrency / shared state — selected: 5.3 writes two models and one user into the harness database, which `make verify-ui` reuses between runs. Covered by 5.3 reading the custom-model count before it creates the models and asserting the tab count relative to it, and deleting the models and the user in `finally`.
- Public API, Config, File IO, Schema, Resource limits, Error handling, Release — not selected: no endpoint, setting, file, field, limit, failure path or dependency changes.

Suggested fixture level: compact - one route layout, one landing page and one helper; permissions are read, not changed; the browser spec's writes are cleaned up in `finally`.
Minimal mergeable slice: atomic - the order lives in the helper and both pages read it; landing alone would send users to a tab order the bar does not show yet, and neither page may change without its browser evidence.

## 6. Router registry

Depends on: none.

- [ ] 6.1 Add `backend/open_webui/test/routers/test_route_table.py` and the snapshot `backend/open_webui/test/routers/__snapshots__/routes.json`. The test takes the application from the directory's session `client`, asserts the configuration the snapshot holds for (`ENV` is `dev`, SCIM off, admin analytics on, OCU workspace on), lists `(path, sorted methods, name, tags)` for every API route in registration order, leaving mounts out, and compares the list with the snapshot generated from the current code. Show in the PR that removing one `include_router` line makes it fail. Verify with the test module alone and inside `make test-backend`, and `make lint-scoped`.
- [ ] 6.2 Move the registration block `main.py:822-865` into `backend/open_webui/routers/registry.py` as `register_routers(app)`, call it once at the same place, and move the imports only the block used. Add tests that call `register_routers` on a fresh app with the SCIM flag and the admin-analytics flag each on and off and assert the presence or absence of routes under `/api/v1/scim/v2` and `/api/v1/analytics`. The snapshot of 6.1 shows no changed line. `main.py` holds no `include_router` call and ends at least 30 lines below 3043; show the lines of `main.py` around the single `register_routers(app)` call, which sits after the `/ws` mount and before the first route `main.py` defines; show the output of the unused-import rule run on `main.py` alone. Add the decision record `docs/decisions/implemented/architecture/<date>-router-registry.md` with the alternatives from `design.md`. Verify with the test modules, `make lint-scoped`, `make coverage-gate PART=backend`, `make dev-stop` then `make smoke`, `make decisions-verify`.

Risk packs:

- Public API — selected: every API route must still be served under the same path, methods, name and tags. Covered by the snapshot test of 6.1, unchanged by 6.2, and `make smoke` against a running stack.
- Config / project setup — selected: the SCIM and admin-analytics flags keep deciding two registrations. Covered by the fresh-app cases of 6.2 with each flag on and off.
- Legacy compatibility — selected: registration order is preserved and `main.py` keeps the imports it still uses. Covered by the ordered snapshot and the unused-import run on `main.py`.
- Documentation — selected: the decision record. Covered by `make decisions-verify`.
- File IO, Schema, Auth, Concurrency, Resource limits, Error handling, Release — not selected: the routers move unchanged; no handler, dependency or permission check is edited.

Suggested fixture level: expanded - every request is routed through the moved block.
Minimal mergeable slice: task 6.1 - the snapshot test passes on the unmoved code, changes no production file and merges alone.

## 7. Harness permissions

Depends on: none.

- [ ] 7.1 Export the nine variables as `true` in `scripts/dev-env.sh` with a comment naming the failure they prevent, and list them in `.env.example`. Add `smoke/agent-platform-permissions.hurl`: as the administrator create a user with role `user` under a generated address (`{{newUuid}}`), sign in as that user, read `GET /api/v1/users/permissions`, assert the nine on, `workspace.tools` and `workspace.prompts` off and `access_grants.allow_users` and `allow_groups` on, then delete the user as the administrator. The file saves no default permissions. Add the decision record `docs/decisions/implemented/feature/<date>-agent-platform-default-permissions.md`: the nine permissions, why the code defaults stay off, the rejected alternatives. Add an "Employee workspace permissions" row with `make smoke` to the `AGENTS.md` Verification Matrix and the matching entry to `docs/agents/verification-matrix.md`; show the byte counts as in 2.3. Verify with `make dev-stop`, `make db-reset` (once: a `.run/data` created before this task stores the record with the nine off), `make dev-bg`, `make seed`, then `make smoke`, run twice; `make verify-ui`, `make verify-ui-ocu` and `make smoke-proxy` stay green; `make doc-gate`, `make decisions-verify`.

Risk packs:

- Auth / permissions — selected: an ordinary user gains nine permissions, and only those. Covered by the assertions of the new smoke file, including `workspace.tools` and `workspace.prompts` off.
- Config / project setup — selected: `scripts/dev-env.sh` feeds the baseline walk, the OCU run and `make smoke-proxy`. Covered by keeping `make verify-ui`, `make verify-ui-ocu` and `make smoke-proxy` green.
- Concurrency / shared state — selected: the smoke file runs against the shared harness database and must not leave a user or a default-permission record behind. Covered by the generated address, the delete step and running `make smoke` twice.
- Documentation — selected: the decision record and the Verification Matrix row. Covered by `make decisions-verify`, `make doc-gate` and the byte counts.
- Legacy compatibility — selected: existing checks might assume an ordinary user has no Workspace permission, and `.env.example` gains nine entries. Covered by `make verify-ui`, `make verify-ui-ocu` and `make smoke-proxy` staying green under the new environment.
- Public API, File IO, Schema, Resource limits, Error handling, Release — not selected: no endpoint, file, field, limit, failure path or dependency changes; the variables already exist in `config.py`.

Suggested fixture level: expanded - permissions and harness configuration that every later check runs under.
Minimal mergeable slice: atomic - the variables without the smoke assertion are unproven, and the assertion without the variables fails.

## 8. Permission precedence guard

Depends on: none.

- [ ] 8.1 Add `backend/open_webui/test/test_default_permission_precedence.py`, with no production change. A fixture saves the stored `user.permissions` row, or its absence, and restores or deletes it afterwards. Cases: `Config.PERSISTENT_ENABLED` is true; with the defaults replaced, through `monkeypatch.setattr(Config, 'DEFAULTS', …)`, by a copy that has the nine on and no stored row, `Config.get('user.permissions')` returns that copy; after storing a row with `workspace.models` off it returns the row with `workspace.models` off; the nine variables are absent from the test process environment and the nine code defaults in `config.py` are off; after the fixture, `Config.DEFAULTS` is the original object again. Verify with the test module and `make lint-scoped`. To show no row was left behind, count the `user.permissions` rows of the `config` table in the harness database before and after `make test-backend` and show both counts; they are equal. This check does not need the smoke file of group 7.

Risk packs:

- Auth / permissions — selected: the test pins that a stored default-permission record beats the defaults. Covered by its precedence cases.
- Concurrency / shared state — selected: backend tests share `.run/data` with the development server, and `Config.DEFAULTS` is a class-level dict every later test in the session reads. Covered by the fixture that restores or deletes the row, the row counts before and after `make test-backend`, and replacing `Config.DEFAULTS` only through `monkeypatch.setattr` with an assertion that the original object is back after the fixture.
- Every other pack — not selected: a test-only file with no production change.

Suggested fixture level: compact - a test-only file that pins existing behaviour.
Minimal mergeable slice: atomic - the cases share one fixture and one function under test.

## 9. Deployment overlay `[ocu]`

Depends on: none.

- [ ] 9.1 In the OCU repository, add the nine variables with the value `"true"` to the Open WebUI service of `deploy/production-like-test/compose.webui.override.yml`, with a comment naming Plan 3, and extend `tests/deploy/test_overlay_structure.py` to assert that the set of `USER_PERMISSIONS_*` keys of the service equals the nine, which also proves the absence of `USER_PERMISSIONS_WORKSPACE_TOOLS_ACCESS` and of every `USER_PERMISSIONS_ACCESS_GRANTS_*` variable. Verify with `python -m unittest discover -s tests/deploy -v`, the command the OCU CI runs.

Risk packs:

- Config / project setup — selected: production configuration of the Open WebUI service. Covered by the overlay structure test.
- Auth / permissions — selected: exactly the nine permissions turn on; tools access and access grants stay unset. Covered by the set-equality assertion of 9.1.
- Release / packaging — selected: the variables reach the container only through this overlay, not the image. Covered by the structure test parsing the file `deploy/up.sh` uses; the live deployment is out of scope (owner deploys by hand).
- Public API, File IO, Schema, Concurrency, Resource limits, Error handling, Legacy compatibility, Documentation — not selected: nine new keys in one mapping; nothing else in the file changes.

Suggested fixture level: expanded - production configuration.
Minimal mergeable slice: atomic - nine lines of one mapping and the assertion on them.

## 10. Operator document

Depends on: 8, 9.

- [ ] 10.1 Write `docs/agent-platform-permissions.md` in Chinese with the content `specs/webui-employee-workspace-permissions` lists: the nine permissions and variables; that the image does not carry the variables and the deploy script must start the stack from a checkout whose overlay holds them; that the variables decide only an instance's first start, with the four origins of a stored record (every start stores a missing one); the admin-UI step, with sharing before public sharing, as the required step on an instance that has already started, the LAN instance included; the check with a user in no group, including Public in the visibility dialog of a new knowledge base; the note on group permissions. Name the overlay file of task 9.1. Link the document from the Plan 3 line of `AGENTS.md` § Project Identity and show the byte counts as in 2.3. Verify with `make doc-gate`.

Risk packs:

- Documentation — selected: the operator document is the deliverable. Covered by `make doc-gate` and the content list of `specs/webui-employee-workspace-permissions`.
- Every other pack — not selected: one Markdown file and one link.

Suggested fixture level: none - documentation only.
Minimal mergeable slice: atomic - one page whose check and fallback only make sense together.
