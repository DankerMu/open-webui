# Tasks

Every task group is one module with one verification path. Groups name the task groups they depend on.

## 1. Glossary

Depends on: none.

- [ ] 1.1 Add the nine entries to `openspec/glossary.md` (智能体, 主智能体, 大模型, 智能体团队, 团队领导, 成员, 任务列表, 调用方, 工作空间), each with its English name and `_Avoid_` line as `specs/agent-platform-vocabulary` requires; add 工作空间 to the `_Avoid_` line of 工作区; replace the generic "Agent" in existing entries with 智能体; leave the 上传 skill entry untouched. Verify with `make doc-gate` and a search that leaves "Agent" only inside identifiers, product names and parenthesised English names.

Suggested fixture level: none - one documentation file, no runtime behaviour.
Minimal mergeable slice: atomic - one file whose entries reference each other (工作空间 and 工作区, 智能体团队 and 团队领导); a partial glossary would define a term by an undefined one.

## 2. Kind classification

Depends on: none.

- [ ] 2.1 Add `src/lib/utils/agent-kind.ts` with `modelKind(model)` and its Vitest file, test first: preset without `meta.team`, preset with one member, preset with an empty list, preset with a non-object `meta.team`, non-preset with `meta.team.members`, missing `info`. Verify with `make test-frontend`.

Suggested fixture level: compact - an isolated pure function with no caller yet.
Minimal mergeable slice: atomic - one function and its test; nothing smaller compiles.

## 3. Selector filter

Depends on: 2.

- [ ] 3.1 Extract the existing filter logic of `ModelSelector/Selector.svelte` into `ModelSelector/model-filter.ts` without changing behaviour: building the connection and tag options, and matching an entry against the active tag or connection. Write the Vitest file first as a characterisation of today's behaviour (local, external, direct, tag match ignoring case, no filter), then replace the two duplicated filter chains and the option block in the selector with calls. Add the module to the `input` list of `i18next-parser.config.ts` and run `npm run i18n:parse`; the locale files must show no change. `Selector.svelte` ends below 1363 lines. Verify with `make test-frontend`, `make typecheck`, `make lint-scoped`.
- [ ] 3.2 Add the kind filter to `model-filter.ts` and the selector, test first: one option per kind present, placed before the connection and tag options, with the keys `LLM`, `Agent`, `Team`; a `kind:` value selects by `modelKind`; choosing a kind clears tag and connection and the reverse; the search combines with it. Run `npm run i18n:parse` and set the zh-CN values 大模型, 智能体, 团队. `Selector.svelte` stays below 1363 lines. Verify with `make test-frontend`, `make typecheck`, `make lint-scoped`.

Suggested fixture level: expanded - the selector is the shared entry point of every chat, and 3.1 moves working code out of an oversized file.
Minimal mergeable slice: task 3.1 - the extraction changes no behaviour, its characterisation tests pass on their own, and the selector works as before without the kind filter.

## 4. Kind badge

Depends on: 2.

- [ ] 4.1 Show the kind badge in `ModelSelector/ModelItem.svelte` after the entry name, component test first: an agent shows `Agent`, a team shows `Team`, an LLM shows neither, and the click still reports the entry's id. Run `npm run i18n:parse` and set the zh-CN values of `Agent` and `Team` if task 3.2 has not. Verify with `make test-frontend`, `make typecheck`, `make lint-scoped`.

Suggested fixture level: compact - markup in one component, no shared state.
Minimal mergeable slice: atomic - one conditional element and its test.

## 5. Selector browser check

Depends on: 3, 4.

- [ ] 5.1 Add a Playwright spec to the OCU run of `make verify-ui`: create one custom model without members and one with `meta.team.members` through the API as the seeded administrator, open the selector in the zh-CN locale, and assert the badges 智能体 and 团队, no badge on the stub LLM, the three kind options, and that choosing 大模型 lists only the LLM. Delete the two models afterwards. Save a screenshot under `.run/ui-evidence/`. Verify with `make verify-ui-ocu`.

Suggested fixture level: compact - a test-only file that uses the existing OCU fixtures.
Minimal mergeable slice: atomic - one spec with one setup; the badge and filter assertions share the same two models.

## 6. Workspace tabs

Depends on: none.

- [ ] 6.1 Add `src/lib/utils/workspace-tabs.ts` and its Vitest file, test first: the order agents, skills, knowledge, prompts, tools with the five addresses; `visibleWorkspaceTabs` for an administrator, for each single permission, for tools with plugins off, and for no permission; `workspaceLanding` for the same cases, including skills before knowledge and `/` for none.
- [ ] 6.2 Render the tab bar of `src/routes/(app)/workspace/+layout.svelte` from that list with the first label `Agents`, and make `+page.svelte` use `workspaceLanding`. Run `npm run i18n:parse` and set the zh-CN value of `Agents` to 智能体. The address guard and the count badges behave as before. Verify with `make test-frontend`, `make typecheck`, `make lint-scoped`.

Suggested fixture level: compact - one route layout and one helper; permissions are read, not changed.
Minimal mergeable slice: task 6.1 - the helper and its tests merge without a caller and change nothing on screen.

## 7. Workspace tabs browser check

Depends on: 6.

- [ ] 7.1 Add a Playwright spec to the baseline walk of `make verify-ui`: as the seeded administrator in the zh-CN locale, open `/workspace`, assert the five labels in order and that no tab reads 模型, click each tab and assert its address, and open `/workspace/skills` directly and assert the active tab. Save a screenshot under `.run/ui-evidence/`. Verify with `make verify-ui`.

Suggested fixture level: compact - a test-only file on an existing route.
Minimal mergeable slice: atomic - one spec on one page.

## 8. Router registry

Depends on: none.

- [ ] 8.1 Add a backend test that lists `(path, sorted methods, name, tags)` for every route of the application in registration order and compares it with a committed snapshot generated from the current code. Show that removing one `include_router` line makes it fail. Verify with the test module, `make lint-scoped`, `make coverage-gate`.
- [ ] 8.2 Move the registration block `main.py:822-865` into `backend/open_webui/routers/registry.py` as `register_routers(app)`, call it from the same place, and move the imports only the block used. Add tests that call `register_routers` on a fresh app with the SCIM flag and the admin-analytics flag each on and off. The snapshot of 8.1 shows no change; `main.py` ends at least 30 lines below 3043. Verify with the test modules, `make lint-scoped`, `make coverage-gate`, `make smoke`.

Suggested fixture level: expanded - `main.py` is a Critical Path and the shared entry point of every request.
Minimal mergeable slice: task 8.1 - the snapshot test passes on the unmoved code and merges alone.

## 9. Harness permissions

Depends on: none.

- [ ] 9.1 Export the six variables as `true` in `scripts/dev-env.sh`, each with a comment naming the failure it prevents, and list them in `.env.example`. Add a `smoke/*.hurl` file that creates a user with role `user` as the administrator, signs in as that user, reads `GET /api/v1/users/permissions` and asserts the six on and `workspace.tools` off, without saving default permissions. Run the full `make verify-ui` and fix any check that assumed an ordinary user has no Workspace. Verify with `make smoke`.

Suggested fixture level: expanded - permissions and harness configuration that every later check runs under.
Minimal mergeable slice: atomic - the variables without the smoke assertion are unproven, and the assertion without the variables fails.

## 10. Permission precedence guard

Depends on: none.

- [ ] 10.1 Add a backend test, with no production change: without a stored row `Config.get('user.permissions')` returns the default; after an upsert it returns the stored row, including a row that turns `workspace.models` off; and the six code defaults in `config.py` are off when the variables are unset. Verify with the test module and `make lint-scoped`.

Suggested fixture level: compact - a test-only file that pins existing behaviour.
Minimal mergeable slice: atomic - three assertions on one function in one file.

## 11. Deployment overlay `[ocu]`

Depends on: none.

- [ ] 11.1 In the OCU repository, add the six variables with the value `"true"` to the Open WebUI service of `deploy/production-like-test/compose.webui.override.yml`, with a comment naming Plan 3, and extend the overlay structure test to assert the six and the absence of `USER_PERMISSIONS_WORKSPACE_TOOLS_ACCESS`. Verify with the OCU overlay tests.

Suggested fixture level: expanded - production configuration.
Minimal mergeable slice: atomic - six lines of one mapping and the assertion on them.

## 12. Operator document

Depends on: 9, 10.

- [ ] 12.1 Write `docs/agent-platform-permissions.md` in Chinese with the content `specs/webui-employee-workspace-permissions` lists: the six permissions, the six variables, the precedence rule, the check after a restart and the admin-UI fallback. Link it from the Plan 3 line of `AGENTS.md` § Project Identity. Verify with `make doc-gate`.

Suggested fixture level: none - documentation only.
Minimal mergeable slice: atomic - one page whose check and fallback only make sense together.

## 13. Verification matrix

Depends on: 5, 7, 9.

- [ ] 13.1 Name the new surfaces in the `AGENTS.md` Verification Matrix: Workspace tabs on the `make verify-ui` row, selector kinds on the `make verify-ui-ocu` row, employee workspace permissions on a `make smoke` row. Add the matching entries to `docs/agents/verification-matrix.md`, each stating what a pass does not prove. Keep `AGENTS.md` within its size limits. Verify with `make doc-gate`.

Suggested fixture level: none - documentation only.
Minimal mergeable slice: atomic - the table row and its detail entry must agree, and `make doc-gate` checks them together.
