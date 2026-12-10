# Tasks

Every task group is one module and one pull request. A group that changes what the user sees carries its browser check, because `AGENTS.md` requires `make verify-ui` evidence in the same change as a UI change. Groups name the task groups they depend on. Tests are written first and shown red before the change.

Three files may not grow: `backend/open_webui/routers/models.py` (988 lines), `src/lib/components/workspace/Models.svelte` (940) and `src/lib/components/workspace/Models/ModelEditor.svelte` (1074). A group that edits one of them shows its line count before and after.

Groups 1 to 8 edit `utils/agent_publish.py` or `routers/models.py`; groups 13 to 16, 22 and 23 edit `workspace/Models.svelte`; groups 17 to 21 and 24 edit `ModelEditor.svelte`. On a conflict, rebase; regenerate `src/lib/i18n/` with `npm run i18n:parse`, never merge locale files by hand.

## 1. Publish rule module and the LLM rule

Depends on: none.

- [ ] 1.1 Write the test file for `backend/open_webui/utils/agent_publish.py` under `backend/open_webui/test/`, against rows in the harness database. Cases: an agent with `user:*:read` on an LLM whose row holds `user:*:read` passes; the LLM row without the wildcard grant gives one entry of kind `llm`, reason `unpublished`; no LLM row gives reason `not_found`; a two-hop chain whose second hop is private names the second hop; an agent without the wildcard grant is not checked; a grant to a group only is not checked; a row without `base_model_id` is not checked; an administrator is refused like anyone else; a caller without `sharing.public_models` has the wildcard grant removed and is not checked; every entry carries `agent_id`, `kind`, `id`, `reason`, `owned`, and `name` only when `owned` is true.
- [ ] 1.2 Add the module: the existing grant filter (`sharing.public_models`) applied first and unchanged, the published test, the LLM-chain check, and the refusal (status 400, `detail.code` `agent_publish_blocked`, `message`, `missing`).
- [ ] 1.3 Write route tests through `TestClient` for create, update and access update: a refused request returns the body above and writes nothing (no row after create; row and grants unchanged after update and access update); a valid one succeeds; an update that changes only `meta` of a published agent is checked; a request without a session and a request from a user who may not write the agent get the answer they got before, with no `missing`. Then replace the three multi-line grant-filter calls in `routers/models.py` with one call each to the module.
- [ ] 1.4 Add `backend/open_webui/utils/agent_publish.py` to `AGENTS.md` § Critical Paths (evidence: the 400 and 409 matrix tests and `make smoke`). Add a decision record under `docs/decisions/implemented/feature/` for the publish rules: five dependency kinds, administrators bound, knowledge mode ignored until WP4, the LLM rule, no migration of existing agents, and the alternatives rejected in `design.md`. Show `LC_ALL=C wc -c AGENTS.md` and the longest line in bytes, within 32768 and 307.

Verify with the two pytest modules, `make lint-scoped`, `make coverage-gate PART=backend`, `make anti-drift`, `make smoke`, `make doc-gate`, `make decisions-verify`.

Risk packs:

- Auth / permissions — selected: the module decides whether a wildcard grant is stored. Covered by the caller cases of 1.1 and the unchanged-answer cases of 1.3.
- Public API — selected: three endpoints gain a 400 body. Covered by 1.3.
- Error handling / partial outputs — selected: a refusal must write nothing. Covered by 1.3.
- Legacy compatibility — selected: unpublished agents and LLM rows behave as before. Covered by the not-checked cases of 1.1 and the existing `make smoke`.
- Documentation — selected: Critical Paths and the decision record. Covered by `make doc-gate` and `make decisions-verify`.
- Config, File IO, Schema, Concurrency, Resource limits, Release — not selected: no setting, file, column, shared state, limit or dependency changes.

Suggested fixture level: expanded - the module gates access grants on three public endpoints.
Minimal mergeable slice: atomic - the module may not merge without a caller (`make anti-drift`), and a rule on one of the three single-row endpoints that the next one bypasses protects nothing; the three call sites are one line each.

## 2. Member rule

Depends on: 1.

- [ ] 2.1 Add test cases, then the check: with `meta.team.members` a list, a published member passes; an unpublished member gives kind `agent`, reason `unpublished`; an id with no row, or naming a row without `base_model_id`, gives `not_found`; the agent's own id gives `self`; an empty list, a `team` that is not an object, and `members` that is not a list are no member list. One route test: an update of a published agent that adds an unpublished member is refused and the row is unchanged.

Verify with the two pytest modules, `make lint-scoped`, `make coverage-gate PART=backend`.

Risk packs:

- Schema / field names — selected: the check reads `meta.team.members`. Covered by the shape cases of 2.1.
- Auth / permissions — selected: the rule refuses a publish. Covered by 2.1.
- Every other pack — not selected: one check in an existing module; the response shape does not change.

Suggested fixture level: compact - one check added to an existing module; the contract and the call sites are those of group 1.
Minimal mergeable slice: atomic - one check and its cases.

## 3. Skill rules

Depends on: 1.

- [ ] 3.1 Add test cases, then the two checks. Native: every id in `meta.skillIds` with `user:*:read` passes; a private one gives kind `skill`, reason `unpublished`; an unknown id gives `not_found`. Uploaded: the same three for names in `meta.ocuSkills` with kind `uploaded_skill`. For both: a Skill the caller owns has `owned` true and its name; one owned by someone else has `owned` false and no name; two failures give two entries. One route test: creating a published agent with a private native Skill is refused and no row exists.

Verify with the two pytest modules, `make lint-scoped`, `make coverage-gate PART=backend`.

Risk packs:

- Schema / field names — selected: `meta.skillIds`, `meta.ocuSkills`, the `skill` and `ocu_skill` grant types. Covered by 3.1.
- Auth / permissions — selected: `name` must not reveal someone else's private Skill. Covered by the ownership cases of 3.1.
- Every other pack — not selected: two checks in an existing module.

Suggested fixture level: compact - two checks added to an existing module.
Minimal mergeable slice: atomic - the two checks share their cases' fixtures and the ownership rule; either alone leaves the other Skill kind as the way around the rule.

## 4. Knowledge rule

Depends on: 1.

- [ ] 4.1 Add test cases, then the check: a `collection` item whose knowledge base holds `user:*:read` passes; a private one gives kind `knowledge`, reason `unpublished`; an unknown id gives `not_found`; items of type `file`, `note`, `chat` and `folder` are not checked; `meta.knowledgeMode` set to `user` changes nothing; the ownership and `name` rule as in group 3. One route test: the access-update endpoint called with `user:*:read` for an agent that binds a private knowledge base is refused and the stored grants are unchanged.

Verify with the two pytest modules, `make lint-scoped`, `make coverage-gate PART=backend`.

Risk packs:

- Schema / field names — selected: the item `type` and the knowledge grant type. Covered by 4.1.
- Auth / permissions — selected: a private knowledge base must not ride out on a published agent, whatever `knowledgeMode` says. Covered by 4.1.
- Every other pack — not selected: one check in an existing module.

Suggested fixture level: compact - one check added to an existing module.
Minimal mergeable slice: atomic - one check and its cases.

## 5. Import path

Depends on: 1.

- [ ] 5.1 Write route tests for `POST /models/import` as an administrator: a new published agent on a non-public LLM is refused with status 400 (not 500) and nothing of that import is stored, a valid model earlier in the same payload included; an update without grants of an existing published agent that sets its `base_model_id` to a non-public LLM is refused and the row is unchanged; an update whose grants remove the wildcard grant is not checked; a valid import succeeds as before. Then validate every agent the import would leave published before writing anything, raise the refusal as 400 outside the existing catch-all, and replace the two grant-filter calls with calls to the module.

Verify with the route pytest module, `make lint-scoped`, `make coverage-gate PART=backend`, `make smoke`.

Risk packs:

- Error handling / partial outputs — selected: a refusal in the middle of a batch must leave nothing behind, and must not become a 500. Covered by 5.1.
- Auth / permissions — selected: import must not be the way around the rules. Covered by 5.1.
- Legacy compatibility — selected: a valid import and a metadata-only import behave as before. Covered by 5.1.
- Every other pack — not selected.

Suggested fixture level: expanded - a bulk write path with its own error handling.
Minimal mergeable slice: atomic - the insert and the update branch share the validation pass that runs before either writes.

## 6. Sync path

Depends on: 1.

- [ ] 6.1 Write route tests for `POST /models/sync`: a payload with a published agent on a non-public LLM is refused with 400 and no row is changed or removed; a valid payload behaves as before; a non-administrator gets the answer it got before. Then validate every agent of the payload that would be published before `Models.sync_models` runs.

Verify with the route pytest module, `make lint-scoped`, `make coverage-gate PART=backend`.

Risk packs:

- Error handling / partial outputs — selected: sync deletes rows that the payload omits; a refusal must come before that. Covered by 6.1.
- Auth / permissions — selected: the administrator-only guard is unchanged. Covered by 6.1.
- Every other pack — not selected.

Suggested fixture level: expanded - an administrator path that overwrites and deletes rows.
Minimal mergeable slice: atomic - one validation call before one write.

## 7. Member dependents

Depends on: 1.

- [ ] 7.1 Write module tests, then the lookup: the published teams whose `meta.team.members` lists a given agent id; unpublished teams and malformed `team` values are left out.
- [ ] 7.2 Write route tests, then wire update, access update and delete: unpublishing or deleting an agent that a published team lists answers 409 with `detail.code` `agent_has_dependents`, `message` and `dependents` (`id`, `name`), and changes nothing; the same request with `confirm_dependents=true` proceeds and the team keeps the id; an agent listed only by an unpublished team needs no confirmation; a change that keeps the agent published needs none; a user who may not write the agent gets the answer given before, with no `dependents`; sync that removes a listed member is not checked.

Verify with the two pytest modules, `make lint-scoped`, `make coverage-gate PART=backend`, `make smoke`.

Risk packs:

- Public API — selected: three endpoints gain a 409 body and a query parameter. Covered by 7.2.
- Auth / permissions — selected: the permission checks run first and no team is revealed to a caller who may not write. Covered by 7.2.
- Error handling / partial outputs — selected: a refused request changes nothing. Covered by 7.2.
- Legacy compatibility — selected: requests without dependents behave as before. Covered by 7.2 and the existing `make smoke`.
- Every other pack — not selected.

Suggested fixture level: expanded - a delete path and a new request parameter on public endpoints.
Minimal mergeable slice: atomic - one lookup and three one-line call sites; a confirmation on delete that unpublish bypasses would mislead the owner.

## 8. No hidden agents

Depends on: 1.

- [ ] 8.1 Write tests, then the two changes. The publish module drops `meta.hidden` from every agent it lets through (create, update, import) and keeps it on a row without `base_model_id`. The function in `backend/open_webui/utils/models.py` that builds the model list gives an agent's entry no `hidden` key when its row holds `meta.hidden` true, and keeps `hidden` true on an LLM's entry.

Verify with the pytest modules, `make lint-scoped`, `make coverage-gate PART=backend`, `make smoke`.

Risk packs:

- Legacy compatibility — selected: hidden LLMs stay hidden; an agent hidden earlier becomes visible. Covered by 8.1.
- Schema / field names — selected: one key of `meta`. Covered by 8.1.
- Every other pack — not selected.

Suggested fixture level: expanded - the model list every client loads is built by the changed function.
Minimal mergeable slice: atomic - the two halves hold one invariant: without the drop on save the key survives in rows that the Workspace list and exports read; without the list change agents hidden earlier stay hidden.

## 9. Smoke check of the publish contract

Depends on: 2, 3, 7.

- [ ] 9.1 Add `smoke/agent-publish.hurl`, runnable twice (generated ids and address, cleanup at the end). As the administrator: make an LLM row public and create an ordinary user. As that user: create a private native Skill; create a published agent that binds it and assert status 400, `detail.code`, one entry of kind `skill` with `owned` true and the Skill's name; publish the Skill; create the agent published and assert success; create a second published agent that lists the first as a member; unpublish the first and assert 409 with the second in `dependents`; repeat with `confirm_dependents=true` and assert success. Delete what was created.
- [ ] 9.2 Add "Agent publish rules" to the `make smoke` rows of the `AGENTS.md` Verification Matrix and the matching entry to `docs/agents/verification-matrix.md` with what a pass does not prove (knowledge, uploaded Skills, import and sync are covered by pytest only). Show the byte counts as in 1.4.

Verify with `make smoke` run twice, `make doc-gate`.

Risk packs:

- Public API — selected: the two refusal bodies as a client receives them. Covered by 9.1.
- Config / project setup — selected: a new smoke file. Covered by `make smoke`.
- Concurrency / shared state — selected: the check shares the harness database. Covered by generated ids, the cleanup and the second run.
- Documentation — selected: the matrix row. Covered by `make doc-gate`.
- Every other pack — not selected: no production code.

Suggested fixture level: compact - one test file and two documentation rows.
Minimal mergeable slice: atomic - the matrix row may not exist without the check it names.

## 10. Access test without the bypass

Depends on: none.

- [ ] 10.1 Add a backend test at `get_filtered_models` and `check_model_access` for an owner, another employee, a third employee and an administrator against: an agent without grants; a published agent on a public LLM; an agent granted to the second employee only; an LLM row with `user:*:read`; an LLM row without grants; an LLM without a row; a published agent on a non-public LLM (listed for the employee, chat refused). The test asserts that `BYPASS_MODEL_ACCESS_CONTROL` is unset in its process, restores or deletes every row it writes, and changes no production code.

Verify with the pytest module, `make lint-scoped`.

Risk packs:

- Auth / permissions — selected: the test is the evidence that removing the bypass leaves private agents private. Covered by 10.1.
- Concurrency / shared state — selected: backend tests share `.run/data` with the development server. Covered by the cleanup of 10.1.
- Every other pack — not selected: no production code.

Suggested fixture level: compact - one test file that pins inherited behaviour.
Minimal mergeable slice: atomic - one test file.

## 11. `[ocu]` Overlay without the bypass

Depends on: none.

- [ ] 11.1 In the OCU repository, remove `BYPASS_MODEL_ACCESS_CONTROL` and its comment from `deploy/production-like-test/compose.webui.override.yml`, and change `tests/deploy/test_overlay_structure.py` to assert that the Open WebUI service's environment has no such entry. Update the place in the OCU documentation that explains the variable. The pull request is in the OCU repository; this repository tracks it (#1059).

Verify with the overlay structure test of the OCU repository and that repository's checks for the changed documentation.

Risk packs:

- Config / project setup — selected: a production overlay value. Covered by the structure test.
- Auth / permissions — selected: the variable switches access control off. Covered by the structure test and by group 10.
- Documentation — selected: the OCU documentation names the variable. Covered by the OCU repository's checks.
- Every other pack — not selected.

Suggested fixture level: expanded - a production configuration value that controls access.
Minimal mergeable slice: atomic - the structure test asserts the overlay; they change together.

## 12. Operator document

Depends on: 1, 10, 11.

- [ ] 12.1 In `docs/agent-platform-permissions.md`, replace the section that says private agents are visible to every employee with what `specs/webui-agent-visibility` requires: no bypass; the manual step in the admin panel's model settings, repeated for every LLM added later; the two consequences of a missed LLM; the rule for agents published earlier; the check with an ordinary user in no group. Add a decision record under `docs/decisions/implemented/feature/` for removing the bypass and choosing the manual step over an automatic grant and over a changed default.

Verify with `make doc-gate`, `make decisions-verify`.

Risk packs:

- Documentation — selected: the document is the deliverable. Covered by the five items of 12.1, each quoted in the pull request, and `make doc-gate`.
- Every other pack — not selected: two Markdown files.

Suggested fixture level: none - documentation only.
Minimal mergeable slice: atomic - the decision record explains the step the document describes.

## 13. Agent center: remove the toolbar functions

Depends on: none.

- [ ] 13.1 Add `e2e/agent-center.e2e.ts` to the baseline walk. As the administrator, create two agents through the API, open `/workspace/models` in the zh-CN locale, and assert that both are listed and that none of these is present: the import control, the export control, the actions menu with enable all, disable all, show all and hide all, the tag filter, the sortable column headers, the community discovery link. Delete the agents in `finally`. Save a screenshot under `.run/ui-evidence/`.
- [ ] 13.2 Remove those controls, their handlers and state from `workspace/Models.svelte`. The list keeps its current default order. Delete every client in `src/lib/apis/models/index.ts` that loses its last caller, and run `npm run i18n:parse`.
- [ ] 13.3 Add "Agent center" to the `make verify-ui` row of the `AGENTS.md` Verification Matrix and the matching entry to `docs/agents/verification-matrix.md`. Show the byte counts as in 1.4.

Verify with `make verify-ui`, `make test-frontend`, `make typecheck`, `make lint-scoped`, `make anti-drift`, `make doc-gate`.

Risk packs:

- Legacy compatibility — selected: the list, search, pagination and the entry menu must still work. Covered by 13.1 and the rest of the baseline walk.
- Config / project setup — selected: `npm run i18n:parse` rewrites the locales and a spec joins the baseline walk. Covered by `make verify-ui`.
- Documentation — selected: the matrix row. Covered by `make doc-gate`.
- Public API, Auth, File IO, Schema, Concurrency, Error handling, Release — not selected: controls are removed; no endpoint, permission or data changes.

Suggested fixture level: compact - controls removed from one page.
Minimal mergeable slice: atomic - deletion only, about 300 lines; each control's removal is proven by the same absence assertion and gives the user nothing on its own, and the page is not deployed between work packages.

## 14. Agent center: remove the entry functions

Depends on: 13.

- [ ] 14.1 Extend the spec: an entry offers edit and delete to a caller who may write and none of clone, export, share, hide or show, pin and copy link, with the Shift key held or not.
- [ ] 14.2 Remove those functions, their handlers and the Shift-key listeners from `workspace/Models.svelte`, put edit and delete directly on the entry, delete `workspace/Models/ModelMenu.svelte`, delete the clients that lose their last caller, and run `npm run i18n:parse`.

Verify with `make verify-ui`, `make test-frontend`, `make typecheck`, `make lint-scoped`, `make anti-drift`.

Risk packs:

- Legacy compatibility — selected: edit and delete must still work. Covered by 14.1.
- Config / project setup — selected: `npm run i18n:parse`. Covered by `make verify-ui`.
- Every other pack — not selected.

Suggested fixture level: compact - controls removed from one page and one deleted component.
Minimal mergeable slice: atomic - `ModelMenu.svelte` can be deleted only when its last item is gone, and its items are removed by the same absence assertion.

## 15. Agent center: tabs and title

Depends on: 14.

- [ ] 15.1 Extend the spec with an ordinary user (move the sign-in helper of `e2e/workspace-tabs.e2e.ts` to a shared file if both specs need it). Given a published agent of the administrator, an unpublished one, one granted to the user and one the user owns: 全部 is selected on arrival and shows three; 我的 shows the user's own only; search narrows the list; a search that matches nothing shows the "no agent" text; with 31 readable agents the first page shows 30 and the pagination control leads to the last one; the page title is 智能体中心; clicking the 智能体 tab of the Workspace arrives here.
- [ ] 15.2 Replace the view selector with the two tabs (全部 sends no `view_option`, 我的 sends `created`), set the title key `Agent Center`, the search placeholder and the empty text. Run `npm run i18n:parse` and set the zh-CN values. This task owns the keys `Agent Center`, `Mine`, `Search Agents` and `No agents found`.

Verify with `make verify-ui`, `make test-frontend`, `make typecheck`, `make lint-scoped`.

Risk packs:

- Auth / permissions — selected: 全部 must not show an agent the caller cannot read. Covered by 15.1 (the list endpoint decides; the page adds no filter).
- Resource limits — selected: pagination at 30. Covered by 15.1.
- Config / project setup — selected: new keys. Covered by the zh-CN assertions of 15.1.
- Every other pack — not selected.

Suggested fixture level: compact - markup and two request parameters on one page.
Minimal mergeable slice: atomic - the tabs replace one control; the title and texts are single lines of the same page.

## 16. Agent center: cards

Depends on: 15.

- [ ] 16.1 Add `workspace/Models/AgentCard.svelte` with its Vitest file first. Cases: avatar, name, description or the "no description" text, author or the "deleted user" text; badge 智能体 for an agent and 团队 for a non-empty member list; seven members give five avatars and the number 2; 未发布 without `user:*:read`; 已禁用 and no 召唤 when inactive; the 召唤 address is `/?models=` plus the URL-encoded id; a reader gets none of edit, delete or the enable switch; a writer gets all three and each calls its callback once; a click on the card body calls nothing; `meta.hidden` changes nothing.
- [ ] 16.2 Render the list as cards in `workspace/Models.svelte` and wire summon, edit, delete with its confirmation, and the enable switch. Run `npm run i18n:parse`. This task owns the keys `Summon` and `Unpublished`.
- [ ] 16.3 Extend the spec: a card of someone else's published agent shows the author, the badge and 召唤 only; the user's own unpublished agent shows 未发布; 召唤 arrives at `/?models=<encoded id>`; disabling shows 已禁用 and removes 召唤; delete removes the card and the agent. Save a screenshot.

Verify with `make test-frontend`, `make coverage-gate PART=frontend`, `make typecheck`, `make lint-scoped`, `make anti-drift`, `make verify-ui`.

Risk packs:

- Auth / permissions — selected: write controls only for writers. Covered by the reader and writer cases of 16.1 and 16.3.
- Schema / field names — selected: `meta.team.members`, `access_grants`, `write_access`, `is_active`. Covered by 16.1.
- Legacy compatibility — selected: edit, delete and enable keep working. Covered by 16.3.
- Every other pack — not selected.

Suggested fixture level: compact - one new component and the markup of one page.
Minimal mergeable slice: atomic - the component may not merge without its caller (`make anti-drift`), and the page may not change without its browser evidence.

## 17. Editor: move the bindings block

Depends on: none.

- [ ] 17.1 Add `e2e/agent-editor.e2e.ts` to the baseline walk as a characterisation, green before the move: an agent created through the API with one knowledge base, one tool, one native Skill and one filter is opened in the editor and saved unchanged, and the stored `meta` holds the same four bindings; then the tool is removed and a second native Skill added, and the stored `meta` holds exactly that.
- [ ] 17.2 Move the bindings block of `ModelEditor.svelte` (knowledge, tools, native Skills, filters, default filters, actions) into `workspace/Models/AgentBindings.svelte` with its Vitest file: it shows the given selections and reports a change of each. `ModelEditor.svelte` ends below 1074 lines. Behaviour is unchanged for the agent editor and for the administrator's LLM settings page.

Verify with `make test-frontend`, `make coverage-gate PART=frontend`, `make typecheck`, `make lint-scoped`, `make anti-drift`, `make verify-ui`, and `make verify-ui-ocu` to show the existing editor flows still pass.

Risk packs:

- Legacy compatibility — selected: three pages use the editor. Covered by 17.1 written before the move and by `make verify-ui-ocu`.
- Concurrency / shared state — selected: the bindings are two-way bound state that moves across a component boundary. Covered by the change case of 17.1.
- Every other pack — not selected: a behaviour-preserving move.

Suggested fixture level: expanded - a component shared by the agent editor and the administrator's LLM settings.
Minimal mergeable slice: atomic - one block moves; half a move leaves the bindings split across two files.

## 18. Editor: publish switch

Depends on: 17.

- [ ] 18.1 Add `src/lib/utils/agent-publish.ts` with its Vitest file first: `isPublished(grants)`; `setPublished(grants, on)` adds `user:*:read` once, and off removes every user-wildcard and anyone-wildcard grant and keeps named grants; the offering rule (both sharing permissions, or administrator, or already published).
- [ ] 18.2 In `ModelEditor.svelte`, in agent mode only, show the 发布 switch beside the name under the offering rule, bound to the grants that are saved; offer the access dialog only to an administrator. The administrator's LLM settings page is unchanged. `ModelEditor.svelte` stays within 1074 lines. Run `npm run i18n:parse`. This task owns the key `Publish`.
- [ ] 18.3 Add `e2e/agent-publish.e2e.ts` to the baseline walk. An ordinary user: sees the switch and no control that opens the access dialog; publishes an agent on a public LLM row and the stored grants hold `user:*:read`; with a group grant added through the API, turning the switch off keeps the group grant and removes the wildcard grant. An administrator: sees both controls, and choosing Public in the dialog turns the switch on. Save a screenshot. Add "Agent publish" to the `make verify-ui` row of the Verification Matrix and its entry in `docs/agents/verification-matrix.md`; show the byte counts as in 1.4.

Verify with `make test-frontend`, `make coverage-gate PART=frontend`, `make typecheck`, `make lint-scoped`, `make anti-drift`, `make verify-ui`, `make doc-gate`.

Risk packs:

- Auth / permissions — selected: the switch writes the wildcard grant, and employees lose the per-person dialog. Covered by 18.1 and 18.3.
- Legacy compatibility — selected: named grants survive; the LLM settings page is unchanged. Covered by 18.1 and 18.3.
- Documentation — selected: the matrix row. Covered by `make doc-gate`.
- Every other pack — not selected.

Suggested fixture level: expanded - a new control that writes access grants.
Minimal mergeable slice: atomic - the helper may not merge without a caller, and the switch is its first caller.

## 19. Editor: publish refusal dialog

Depends on: 1, 18.

- [ ] 19.1 Add to `agent-publish.ts`, test first, a reader that turns a thrown error into the `missing` entries or nothing.
- [ ] 19.2 Add `workspace/Models/PublishBlockedDialog.svelte` with its Vitest file first: it lists every entry with its kind and reason; the shown name is the refusal's `name`, else the name supplied by the caller for that id, else the id; it reports closing.
- [ ] 19.3 Let the two route pages under `src/routes/(app)/workspace/models/` pass an `agent_publish_blocked` refusal to the editor instead of showing a toast, and let the editor open the dialog. The agent stays as stored.
- [ ] 19.4 Extend `e2e/agent-publish.e2e.ts`: a user publishes an agent whose LLM row is not public; the dialog names the LLM with its kind; the agent is still unpublished.

Verify with `make test-frontend`, `make coverage-gate PART=frontend`, `make typecheck`, `make lint-scoped`, `make anti-drift`, `make verify-ui`.

Risk packs:

- Error handling — selected: a refusal must reach the dialog and never a raw toast. Covered by 19.1 and 19.4.
- Public API — selected: the dialog reads the 400 body of group 1. Covered by 19.1.
- Legacy compatibility — selected: other save errors still show as before. Covered by a case of 19.1 for an error that is not a refusal.
- Every other pack — not selected.

Suggested fixture level: compact - one component and the error path of one flow.
Minimal mergeable slice: atomic - the reader, the dialog and the editor's error path each need the next as their caller.

## 20. Editor: publish dependencies together

Depends on: 3, 4, 19.

- [ ] 20.1 Extend the dialog, test first: an entry of kind `knowledge` or `skill` with `owned` true and reason `unpublished` has a selection control and every other entry has none; 一并发布 is disabled with nothing selected; it calls the publish callback for each selected entry in order and then the retry callback; when a callback fails it stops, shows the error and does not retry.
- [ ] 20.2 In the editor, implement the two callbacks: read the knowledge base's or the native Skill's current grants, apply `setPublished(grants, true)` and store them through the existing access-update client; then repeat the save.
- [ ] 20.3 Extend the spec: a user binds their own private knowledge base and their own private native Skill and publishes; the dialog lists both with selection controls; 一并发布 publishes both and the agent; with a private Skill of another user bound as well, the repeated request is refused and the dialog shows only that Skill, without a selection control.

Verify with `make test-frontend`, `make coverage-gate PART=frontend`, `make typecheck`, `make lint-scoped`, `make verify-ui`.

Risk packs:

- Auth / permissions — selected: the action writes grants on other resources; it may only offer the caller's own. Covered by 20.1 and 20.3.
- Error handling / partial outputs — selected: a failure half way leaves published what was published and stops. Covered by the failure case of 20.1.
- Legacy compatibility — selected: named grants on the dependency are kept. Covered by 20.2 using `setPublished` and a case of 20.3 that reads the stored grants.
- Every other pack — not selected.

Suggested fixture level: expanded - the interface changes access grants of knowledge bases and Skills.
Minimal mergeable slice: atomic - the selection control has no purpose without the action, and the action none without the callbacks.

## 21. Editor: dependents confirmation

Depends on: 7, 18.

- [ ] 21.1 Add to `agent-publish.ts`, test first, a reader that turns a thrown error into the `dependents` list or nothing. Give `updateModelById` an optional confirmation argument that adds `confirm_dependents=true`.
- [ ] 21.2 Let the edit page pass an `agent_has_dependents` refusal to the editor; the editor shows the existing confirmation dialog with the team names and, on agreement, repeats the save with the confirmation.
- [ ] 21.3 Extend `e2e/agent-publish.e2e.ts`: a published team created through the API lists the user's published agent; turning the switch off and saving shows the confirmation with the team's name; declining leaves the agent published; agreeing unpublishes it.

Verify with `make test-frontend`, `make coverage-gate PART=frontend`, `make typecheck`, `make lint-scoped`, `make verify-ui`.

Risk packs:

- Error handling — selected: the 409 must reach the confirmation. Covered by 21.1 and 21.3.
- Public API — selected: the client sends the new parameter. Covered by 21.1.
- Every other pack — not selected.

Suggested fixture level: compact - one error path in one flow, using an existing dialog.
Minimal mergeable slice: atomic - the reader and the client argument need the editor as their caller.

## 22. Cards: publish switch

Depends on: 16, 20.

- [ ] 22.1 Extend `AgentCard.svelte`, test first: a writable card under the offering rule shows the switch in the state of `isPublished`; toggling calls its callback once with the wanted state; a reader's card has no switch.
- [ ] 22.2 In `workspace/Models.svelte`, a toggle stores `setPublished` of the card's grants through `updateModelAccessGrants` and updates the card; a refusal opens `PublishBlockedDialog` with the same two callbacks as the editor, moved to a shared place so they exist once, and the retry repeats the access update.
- [ ] 22.3 Extend `e2e/agent-center.e2e.ts`: publishing from a card removes 未发布; publishing an agent that binds the user's own private knowledge base opens the dialog and 一并发布 publishes both; a card of someone else's agent has no switch.

Verify with `make test-frontend`, `make coverage-gate PART=frontend`, `make typecheck`, `make lint-scoped`, `make anti-drift`, `make verify-ui`.

Risk packs:

- Auth / permissions — selected: a second place that writes the wildcard grant. Covered by 22.1 and 22.3.
- Error handling — selected: a refusal leaves the card unpublished. Covered by 22.3.
- Legacy compatibility — selected: the editor keeps working after the callbacks move. Covered by the editor cases of `e2e/agent-publish.e2e.ts` in the same `make verify-ui`.
- Every other pack — not selected.

Suggested fixture level: expanded - a new control that writes access grants from the list page.
Minimal mergeable slice: atomic - the switch without the refusal dialog would show a raw error on the most common refusal.

## 23. Cards: dependents confirmation

Depends on: 21, 22.

- [ ] 23.1 Give `updateModelAccessGrants` and `deleteModelById` the optional confirmation argument, test first. In `workspace/Models.svelte`, an `agent_has_dependents` refusal of a toggle or a delete shows the confirmation with the team names; agreeing repeats the request with the confirmation; declining leaves the agent as it was and the switch on.
- [ ] 23.2 Extend `e2e/agent-center.e2e.ts`: with a published team listing the user's published agent, turning the card's switch off shows the confirmation, declining keeps it published and agreeing unpublishes it; deleting a listed agent shows the confirmation and agreeing deletes it.

Verify with `make test-frontend`, `make typecheck`, `make lint-scoped`, `make verify-ui`.

Risk packs:

- Error handling — selected: the 409 on two actions. Covered by 23.2.
- Public API — selected: two clients send the new parameter. Covered by 23.1.
- Every other pack — not selected.

Suggested fixture level: compact - one error path on two actions of one page.
Minimal mergeable slice: atomic - unpublish and delete share the reader, the dialog and the client argument; either alone leaves the other showing a raw error.

## 24. Editor wording

Depends on: 17.

- [ ] 24.1 Add `e2e/ocu-agent-editor-wording.e2e.ts` and register it in the spec list of `playwright.ocu.config.ts` and in `REQUIRED_SPECS` of `scripts/verify-ui-ocu.py`. In the zh-CN locale: `/workspace/models/create` shows 智能体名称, 智能体 ID and 大模型, and no text of the editor contains 模型 outside 大模型; saving without an LLM gives a message that names the 大模型 and no other 模型; saving a new agent gives a message with 智能体 and without 模型; the editor opened for an LLM in the administrator's model settings reads 模型名称 and has no 发布 switch. Clean up in `finally`. Save a screenshot.
- [ ] 24.2 Change every string the agent editor and its two route pages show in agent mode to new keys, leaving the `preset={false}` rendering on today's keys. Run `npm run i18n:parse` and set the zh-CN values. This task owns those keys. `ModelEditor.svelte` stays within 1074 lines.
- [ ] 24.3 Add "Agent editor wording" to the `make verify-ui-ocu` row of the Verification Matrix that begins "Video switch" and its entry in `docs/agents/verification-matrix.md`; show the byte counts as in 1.4.

Verify with `make verify-ui-ocu`, `make test-frontend`, `make typecheck`, `make lint-scoped`, `make doc-gate`.

Risk packs:

- Legacy compatibility — selected: the administrator's LLM settings page shares the component and must not change. Covered by the last assertion of 24.1.
- Config / project setup — selected: new keys, a spec registered in two places. Covered by `make verify-ui-ocu` running the new spec.
- Documentation — selected: the matrix row. Covered by `make doc-gate`.
- Every other pack — not selected: text only.

Suggested fixture level: compact - text of one component and two pages.
Minimal mergeable slice: atomic - a half-renamed editor is the state this group removes; the strings are proven by one text scan.
