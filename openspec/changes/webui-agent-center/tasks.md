# Tasks

Every task group is one module and one pull request. A group that changes what the user sees carries its browser check, because `AGENTS.md` requires `make verify-ui` evidence in the same change as a UI change. Groups name the task groups they depend on. Tests are written first and shown red before the change; a characterisation is shown green before a move.

Rules that hold for every group:

- **Files that may not grow.** `backend/open_webui/routers/models.py` (988 lines), `src/lib/components/workspace/Models.svelte` (940), `src/lib/components/workspace/Models/ModelEditor.svelte` (1074), `src/lib/components/admin/Settings/Models.svelte` (1261) and `src/lib/components/chat/ModelSelector/Selector.svelte` (1302). A group that edits one shows its line count before and after. `scripts/lint-scoped.sh` fails a modified inherited file only when it is above the 800-line limit and longer than it was at the fork's base (940 lines for `workspace/Models.svelte`). That page has been below 800 since group 15 (427 lines after group 30), so the gate no longer refuses lines added to it and would only fail above 940. Until group 33, when the renamed file falls under the 800-line gate, staying within 800 is this rule's to keep: a group that adds lines to the page states how many and why.
- **Diff gate.** Added plus removed lines stay within 400, tests and documents included; `src/lib/i18n/` and `openspec/changes/` do not count. Each group states its estimate; a group that finds itself above the gate stops and reports instead of asking for a label.
- **Same files.** Groups 1 to 9 edit `utils/agent_publish.py` or `routers/models.py`; groups 15 to 18, 21, 22, 26, 27, 30 and 33 touch `workspace/Models.svelte`, and groups 31 and 32 test it; groups 19, 20, 23, 25 and 28 edit `ModelEditor.svelte`. On a conflict, rebase; regenerate `src/lib/i18n/` with `npm run i18n:parse`, never merge locale files by hand.
- **Browser specs share one stack and run in parallel.** A spec creates rows only through `e2e/agent-fixtures.ts` (group 14), under its run prefix, and narrows the page by that prefix before it counts anything, apart from the tab-count poll of `workspace-tabs.e2e.ts` (group 14), which `design.md` § Agent center allows. It collects console and page errors through the same fixtures and ends with none, apart from the refusals it declares (group 23). The two specs of the OCU run (groups 19 and 28) create no row that another spec counts; they use the fixtures of that run, and the same collector, which group 14 moves into `e2e/agent-fixtures.ts`.
- **Last caller.** A group that removes the last caller of a helper or a client removes the helper in the same pull request. `getFullModel` of `workspace/Models.svelte` is shared by groups 15 and 17: whichever merges second deletes it. `make lint-scoped` shows what is left: the count of unused names in a file may only fall.
- **Licence markers.** The inherited interface marks its Open WebUI identifiers with comments that begin `LICENSE covers`; `workspace/Models.svelte` holds two (the browser title and the fallback logo) until group 21 moves the fallback logo, with its comment, into `workspace/Models/AgentCard.svelte`. A group that would remove or alter the marked identifier itself (the name, a logo) or its comment stops and reports to the owner before anything merges (`docs/decisions/implemented/process/2026-12-11-agent-list-community-surfaces-removed.md`). A group may change other text of a marked line when the identifier and the comment stay byte for byte, as the owner ruled on 2026-12-11 (`docs/decisions/implemented/architecture/2026-12-11-agent-center-in-place.md`); its pull request names the marker and shows the changed line. A pull request that edits a file holding a marker and changes no marked line says so.
- **`AGENTS.md` size.** A group that edits it shows `LC_ALL=C wc -c AGENTS.md` and the longest line in bytes, within 32768 and 307.

## 1. Publish rule module and the LLM rule on access update

Depends on: none.

- [ ] 1.1 Write the test file for `backend/open_webui/utils/agent_publish.py` under `backend/open_webui/test/`, against rows in the harness database, cleaning up what it writes. Cases: an agent with `user:*:read` on an LLM whose row holds `user:*:read` passes; the LLM row without the wildcard grant gives one entry of kind `llm`, reason `unpublished`; no LLM row gives `not_found`; a two-hop chain whose second hop is private names the second hop with kind `llm`; two rows that name each other end the walk and pass; an agent without the wildcard grant is not checked; a grant to a group only is not checked; a row without `base_model_id` is not checked; an administrator is refused like anyone else, including on a private LLM row the administrator owns (that entry has `owned` true and the row's `name`); a caller without `sharing.public_models` has the wildcard grant removed and is not checked; every entry carries `agent_id`, `kind`, `id`, `reason`, `owned`, and `name` only when `owned` is true. Ownership of a model row (kinds `llm` and `agent`): `owned` is true when the row's `user_id` is the caller, and `name` is the row's `name`; a `not_found` entry has `owned` false and no `name`.
- [ ] 1.2 Add the module: the existing grant filter (`sharing.public_models`) applied first and unchanged, the published test, the LLM-chain check, and the refusal (status 400, `detail.code` `agent_publish_blocked`, `message`, `missing`).
- [ ] 1.3 Write route tests through `TestClient` for access update, removing every row and grant they write: a refused request returns the body above and leaves the stored grants unchanged; a valid one succeeds; storing `user:*:read` on an existing row without `base_model_id` succeeds; an administrator's request for an id that has no row inserts a row without `base_model_id`, stores `user:*:read` and returns 200 without a check (the path the admin settings page uses to make a provider LLM public); `access_grants: []` on a published agent whose LLM is private succeeds and leaves it unpublished (the body field is required on this endpoint, so `[]` is an unpublish, never "carries none"). The answers that stay as they are, each with no `code` and no `missing`: no session gives 401 with `detail` `Not authenticated`; a caller who may not write an existing row gives 400 with the string `detail` of `ACCESS_PROHIBITED`; a non-administrator naming an id without a row gives 403. Because a refusal is also a 400, the module is called only after the write-permission check, so a caller who may not write the row learns nothing about its dependencies. Then replace the grant-filter call of access update in `routers/models.py` with one call to the module. No existing check under `e2e/`, `smoke/` or `backend/open_webui/test/` publishes an agent through this path (only the route snapshot names it), so none needs a public LLM row; re-check with `grep -rn "access/update"` before the pull request.
- Accepted limit of this group: the administrator's LLM settings page (`admin/Settings/Models.svelte:550-584`) also lists agents, and its public switch calls access update with `.catch(() => null)`; a refused agent publish there shows nothing but a `console.error`. No frontend change in this group; follow-up (#1098) tracks it.

Estimated diff: about 380 lines (module 130, module tests 180, route tests 60, router 10).

Verify with the two pytest modules, `make lint-scoped`, `make coverage-gate PART=backend`, `make anti-drift`, `make smoke`, `make verify-ui`. The spec scenario "Access update" is shown here through the LLM chain; its knowledge-base form is proven by group 5.

Risk packs:

- Auth / permissions — selected: the module decides whether a wildcard grant is stored. Covered by the caller cases of 1.1 and the unchanged-answer cases of 1.3.
- Public API — selected: one endpoint gains a 400 body. Covered by 1.3.
- Error handling / partial outputs — selected: a refusal must write nothing. Covered by 1.3.
- Legacy compatibility — selected: unpublished agents and LLM rows behave as before; existing browser and smoke checks stay green. Covered by the not-checked cases of 1.1, `make smoke` and `make verify-ui`.
- Concurrency / shared state — selected: backend tests share `.run/data` with the development server. Covered by the cleanup of 1.1 and 1.3.
- Config, File IO, Schema, Resource limits, Release, Documentation — not selected: no setting, file, column, limit, dependency or document changes.

Suggested fixture level: expanded - the module gates access grants on a public endpoint.
Minimal mergeable slice: atomic - `AGENTS.md` § Code Canonicality forbids the module without a caller, and access update is the smallest caller: one line, and the path the publish switch of a card uses.

## 2. Publish rules on create and update

Depends on: 1.

- [ ] 2.1 Write route tests for create and update: a refused create leaves no row; a refused update leaves the row and its grants unchanged; an update that keeps the grants of a published agent is checked (its `base_model_id` now names a non-public LLM: refused, row unchanged); the same update sent without `access_grants`, which keeps the stored grants, is refused in the same way; a valid request succeeds; the toggle endpoint disables and enables a published agent on a non-public LLM without a refusal; the no-session and non-writer answers are unchanged. Then replace the two grant-filter calls with calls to the module. An existing check that creates a published agent (browser specs, smoke files, backend tests) gets a public LLM row first.
  - **No grants in the request.** The module resolves it, because import (group 6) needs the same: `filter_publish_grants` takes the stored grants of the row read before the write (`model.access_grants`; the row is read at `routers/models.py:789`) as a new keyword-only argument with default `None`: update passes it; access update and the group 1 tests stay unchanged; create passes nothing, so a create without grants stores none, as today. When the request's grants are `None` (field absent or `null`, both `None` in `ModelForm`), the rules are checked against the stored grants **unfiltered** (the grant filter ran when they were stored; filtering them again would let a writer without `sharing.public_models` skip the check), and the module returns `None`, so the write keeps the stored grants (`models/models.py:551` rewrites nothing). `[]` is not "no grants": the filter returns `[]`, no rule is checked, and the update unpublishes the agent. Cases: a writer without `sharing.public_models` (the owner, after an administrator published the agent) sends an update without grants whose `base_model_id` names a private LLM: 400 `agent_publish_blocked`, row and grants unchanged; an update with `access_grants: []` on a published agent on a private LLM succeeds and leaves it unpublished.
  - **Module argument.** Both call sites pass `form_data` as it stands at the call: on create after the self-base clear (`:271-273`), on update after the `base_model_id` fallback and self-clear (`:818-822`); never the stored row.
  - **Answers that stay as they are, each checked before the module call** (a refusal is also a 400, so the string-detail answers must keep their shape). Create: no session 401 `Not authenticated`; a non-administrator without `workspace.models` 401 `UNAUTHORIZED` (the create form of "may not write"); id too long 400 `MODEL_ID_TOO_LONG`; an existing id 401 `MODEL_ID_TAKEN`; a non-administrator without `base_model_id` 401 `UNAUTHORIZED`; an id that clashes with a provider model 401 `MODEL_ID_TAKEN`; an unreadable file item 403 `ACCESS_PROHIBITED`. Update: no session 401; no row 401 `NOT_FOUND`; a non-writer 400 `ACCESS_PROHIBITED` (string detail); an unreadable file item 403; a non-administrator clearing `base_model_id` 401 `UNAUTHORIZED`. The route tests cover at least no session and the non-writer of each endpoint.
  - The route tests remove every row and grant they write.
  - No existing check creates a published agent at the time of writing (`e2e/workspace-tabs.e2e.ts:66` and `e2e/ocu-selector-kinds.e2e.ts:80-95` create agents without grants; no smoke file or backend test posts create or update); re-check with `grep` before the pull request. `make smoke`, `make verify-ui` and `make verify-ui-ocu` are then regression runs.
- [ ] 2.2 Add `backend/open_webui/utils/agent_publish.py` to `AGENTS.md` § Critical Paths (evidence: the 400 matrix tests and `make smoke`). Add a decision record under `docs/decisions/implemented/feature/` for the publish rules: five dependency kinds, administrators bound, knowledge mode ignored until WP4, the LLM rule, no migration of existing agents, malformed values skipped, and the alternatives rejected in `design.md`.

Estimated diff: about 250 lines.

Verify with the route pytest module, `make lint-scoped`, `make coverage-gate PART=backend`, `make smoke`, `make verify-ui`, `make verify-ui-ocu`, `make doc-gate`, `make decisions-verify`.

Risk packs:

- Auth / permissions — selected: two more endpoints refuse a publish. Covered by 2.1.
- Public API — selected: two endpoints gain the 400 body. Covered by 2.1.
- Error handling / partial outputs — selected: a refused create leaves no row. Covered by 2.1.
- Legacy compatibility — selected: existing checks that create agents stay green. Covered by `make smoke`, `make verify-ui`, `make verify-ui-ocu`.
- Documentation — selected: Critical Paths and the decision record. Covered by `make doc-gate` and `make decisions-verify`.
- Concurrency / shared state — selected: the route tests write rows and grants into the shared `.run/data`. Covered by their cleanup.
- Every other pack — not selected: no setting, file, column, limit or dependency changes.

Suggested fixture level: expanded - two public endpoints refuse writes they accepted before.
Minimal mergeable slice: atomic - two one-line call sites with one set of route tests; the record describes the rule these sites complete for single-row writes.

## 3. Member rule

Depends on: 1.

- [ ] 3.1 Add test cases, then the check: with `meta.team.members` a list, a published member passes; an unpublished member gives kind `agent`, reason `unpublished`; an id with no row, and an id naming a public row without `base_model_id`, give `not_found`; the agent's own id gives `self`; an empty list, a `team` that is not an object, `members` that is a string, and entries that are not non-empty strings are no finding. One route test: access update with `user:*:read` on an agent that lists an unpublished member is refused and the grants are unchanged. The agent sits on a public LLM row and its stored `meta.team.members` names one unpublished agent of another user, so the test compares the whole 400 body (`code`, a `message`, and `missing` equal to that one `agent` entry). The route test's row helper gains a `meta` argument for this.
  - **Where the list is read.** `model.meta` of the object the call site passes: the stored row on access update (`ModelModel`), the form on create and update (`ModelForm`). Both hold a required `ModelMeta`, which keeps `team` as an extra field. One module case passes a `ModelForm` whose `meta.team.members` names an unpublished agent and expects that `agent` entry, so the read is proven for both types.
  - **Lookup.** The distinct member ids other than the agent's own are read in one call to `Models.get_models_by_ids` (rows as stored before the write), so the number of queries does not grow with the list. Case: for a list of three members the module calls `Models.get_models_by_ids` once and never calls `Models.get_model_by_id` with a member id (the test counts the calls through wrappers that still run the real methods). A member only has to be a published agent: its own LLM chain and its own members are not checked.
  - **Entries.** One entry per distinct id, in the order of first appearance, after the `llm` entries. Ownership is the rule of group 1 for model rows: an `unpublished` entry has `owned` true and the row's `name` when the row's `user_id` is the caller; a `not_found` entry (no row, or a row without `base_model_id`, whoever owns it) has `owned` false and no `name`. A `self` entry has `owned` false and no `name`: on create there is no row to own, and the caller already knows the agent. Cases: a public LLM row the caller owns, named as a member, gives `not_found` with `owned` false and no `name`; the caller's own agent listing itself gives `self` with `owned` false and no `name`; a list that names the same unpublished member twice gives one entry; an agent on a private LLM with an unpublished member gives the `llm` entry and then the `agent` entry; an unpublished member the caller owns carries its `name`, one that another user owns does not.
  - **Unchanged.** Every case of groups 1 and 2 passes as it is. A team that the write leaves unpublished is not checked (case: an unpublished team that lists an unpublished member is not refused). The response shape does not change. The module docstring no longer says the LLM chain is the only check.
  - The tests remove every row and grant they write.
  - No existing check creates a published team at the time of writing (`e2e/ocu-selector-kinds.e2e.ts` creates teams without grants); that spec runs under `make verify-ui-ocu`, so the evidence that no existing check is affected is the `grep`: re-run `grep -rn "team" e2e smoke backend/open_webui/test` before the pull request. `make smoke` is a regression run of the API checks, and the evidence `AGENTS.md` § Critical Paths asks of a change to the module.

Estimated diff: about 150 lines.

Verify with the two pytest modules, `make lint-scoped`, `make coverage-gate PART=backend`, `make smoke`.

Risk packs:

- Schema / field names — selected: the check reads `meta.team.members`. Covered by the shape cases of 3.1.
- Auth / permissions — selected: the rule refuses a publish, and an entry must not name another user's private agent. Covered by 3.1.
- Legacy compatibility — selected: the create, update and access update paths get the rule through the calls they already make; existing checks that create teams stay green. Covered by the `grep` above (no existing check creates a published team) and `make smoke`.
- Resource limits / large input / discovery — selected: the member list has no size limit. Covered by the call-count case of 3.1.
- Public API — selected: create, update and access update refuse a request they accepted before; the response shape is the one group 1 defines. Covered by the route test of 3.1.
- Error handling / partial outputs — selected: a refused write stores nothing. Covered by the grants-unchanged assertion of the route test.
- Concurrency / shared state — selected: the tests write rows and grants into the shared `.run/data`. Covered by their cleanup.
- Every other pack — not selected: one check in an existing module; no setting, file, column or dependency changes.

Suggested fixture level: expanded - it changes what public endpoints accept for a published agent.
Minimal mergeable slice: atomic - one check and its cases.

## 4. Skill rules

Depends on: 1.

- [ ] 4.1 Add test cases, then the two checks. Native: every id in `meta.skillIds` with `user:*:read` passes; a private one gives kind `skill`, reason `unpublished`; an unknown id gives `not_found`. Uploaded: the same three for names in `meta.ocuSkills` with kind `uploaded_skill`. For both: a Skill the caller owns has `owned` true and its name (a native Skill is owned through its `user_id`; an uploaded Skill through its `created_by`, and its name is its display name, or its `name` when it has none); one owned by someone else has `owned` false and no name; two failures give two entries; a value that is not a list, and entries that are not non-empty strings, are no finding. One route test: access update with `user:*:read` on an agent that binds a private native Skill is refused.
  - **Where the lists are read.** `model.meta.skillIds` and `model.meta.ocuSkills`, extra fields of the `ModelMeta` that both the stored row and the form hold, as group 3 reads `team`. One module case per kind passes a `ModelForm` and expects the entry.
  - **Lookup.** Per kind, the distinct non-empty-string entries are read in one query for the rows and one call to `AccessGrants.get_grants_by_resources` for their grants (`skill` grants are keyed by the Skill id, `ocu_skill` grants by the Skill name), as stored. The row query selects only the columns the rule needs: `id`, `user_id`, `name` of `skill`; `name`, `created_by`, `display_name` of `ocu_skill`. It never loads a native Skill's `content` or an uploaded Skill's `data` (the ZIP, up to 50 MB, a deferred column). The Skill models are not edited, so the two selects live in the module. A list that names nothing runs no query.
  - **Lookup evidence.** The test records the statements the application engine sends with `_SelectRecorder` of `backend/open_webui/test/ocu_harness.py` (the module test file already imports that harness) and counts `AccessGrants.get_grants_by_resources` calls through a wrapper that still runs the real method. A statement belongs to a table when its `FROM` names exactly that table: `skill`, `ocu_skill` and `ocu_skill_user_disable` contain one another as substrings. Case per kind, with three entries (a public Skill, a private one, an unknown one): exactly one `SELECT` reads the kind's table; it does not name `skill.content` (native) or `ocu_skill.data` (uploaded); exactly one grant call has the kind's resource type (`skill` or `ocu_skill`), with the three distinct ids or names (grant calls of other resource types, such as `model` from the member lookup, are not counted). Case per kind: an empty list and a value that is not a list send no `SELECT` to the kind's table and make no grant call of its type.
  - **Entries.** One entry per distinct id or name, in order of first appearance; kinds in the order `llm`, `agent`, `skill`, `uploaded_skill`. The entry's `id` is the Skill id for `skill` and the Skill name for `uploaded_skill`. An `unpublished` entry has `owned` true and the name when the caller owns the Skill, `owned` false and no `name` otherwise; a `not_found` entry has `owned` false and no `name`. Cases per kind: the caller's own private Skill carries its name; another user's does not; an uploaded Skill with a display name carries the display name, one without carries its `name`; the same private Skill twice gives one entry; an agent with an unpublished member, a private native Skill and a private uploaded Skill gives the three entries in that order.
  - **Public means the wildcard grant, nothing else.** Cases per kind: a Skill whose only read grant names the caller, and one whose only read grant names a group the caller belongs to, give `unpublished` (the caller can read it, everyone cannot). Whether a native Skill is active, and whether the caller has disabled an uploaded Skill, do not matter. Cases: a public native Skill with `is_active` false passes; a public uploaded Skill the caller has disabled (`OcuSkills.set_enabled(caller, name, False)`) passes.
  - **Unchanged.** Every case of groups 1 to 3 passes as it is. An agent the write leaves unpublished is not checked (case: an unpublished agent that binds a private Skill of each kind is not refused). The response shape does not change. The module docstring names the four checks.
  - **Route test.** The agent sits on a public LLM row and its stored `meta.skillIds` names one private native Skill of another user; the test compares the whole 400 body and the stored grants, which stay unchanged.
  - The tests remove every Skill, uploaded Skill, grant, model row, user and group they write. An uploaded Skill is written through `OcuSkills.upsert` with a few bytes of data and removed with `OcuSkills.delete_with_grants_and_disables`. `upsert` stores `user:*:read` itself on a first insert (`models/ocu_skills.py:190-211`) and takes no display name: a private or named-grant uploaded Skill has its grants replaced after the insert with `AccessGrants.set_access_grants('ocu_skill', name, …)`, and a display name is set with `OcuSkills.set_display_name`. Skill ids and names are unique per run (`skill.name` is unique, and `upsert` replaces an existing uploaded Skill in place).
  - No existing check creates a published agent that binds a Skill at the time of writing; re-run `grep -rn "skillIds\|ocuSkills" e2e smoke backend/open_webui/test` before the pull request (`ocuSkillsMarker` in `e2e/ocu-skills.e2e.ts` is a window marker, not a binding). `make smoke` is a regression run of the API checks, and the evidence `AGENTS.md` § Critical Paths asks of a change to the module.

Estimated diff: about 300 lines.

Verify with the two pytest modules, `make lint-scoped`, `make coverage-gate PART=backend`, `make smoke`.

Risk packs:

- Schema / field names — selected: `meta.skillIds`, `meta.ocuSkills`, the `skill` and `ocu_skill` grant types. Covered by 4.1.
- Auth / permissions — selected: `name` must not reveal someone else's private Skill. Covered by the ownership cases of 4.1.
- Legacy compatibility — selected: create, update and access update get the two checks through the calls they already make; existing checks that bind Skills stay green. Covered by the `grep` above and `make smoke`.
- Resource limits / large input / discovery — selected: the lists have no size limit, and an uploaded Skill row holds a ZIP. Covered by the lookup-evidence cases of 4.1.
- Public API — selected: create, update and access update refuse a request they accepted before; the response shape is the one group 1 defines. Covered by the route test of 4.1.
- Error handling / partial outputs — selected: a refused write stores nothing. Covered by the grants-unchanged assertion of the route test.
- Concurrency / shared state — selected: the tests write rows and grants into the shared `.run/data`. Covered by their cleanup.
- Every other pack — not selected: two checks in an existing module; no setting, file, column or dependency changes. Documentation: only the module docstring changes; the decision record of group 2 already states the two Skill rules.

Suggested fixture level: expanded - it changes what public endpoints accept, and it decides which names a refusal reveals.
Minimal mergeable slice: atomic - the two checks share their fixtures and the ownership rule; either alone leaves the other Skill kind as the way around the rule.

## 5. Knowledge rule

Depends on: 1, 4.

- [ ] 5.1 Add test cases, then the check: a `collection` item whose knowledge base holds `user:*:read` passes; a private one gives kind `knowledge`, reason `unpublished`; an unknown id gives `not_found`; items of type `file`, `note`, `chat` and `folder` are not checked; a `collection` item without a string `id` and a `knowledge` value that is not a list are no finding; `meta.knowledgeMode` set to `user` changes nothing; the ownership and `name` rule as in group 4, through the same code; an agent with a private native Skill and a private knowledge base gives two entries. One route test: access update with `user:*:read` for an agent that binds a private knowledge base is refused and the stored grants are unchanged.
  - **Where the list is read.** `model.meta.knowledge`, a typed field of `ModelMeta` (`list[Any] | None`) on both the stored row and the form: a value that is not a list cannot be stored or sent (every write path validates `ModelMeta`; create and update answer 422), so the only "no list" a call site can pass is `None`. The case for "a `knowledge` value that is not a list" is `None`; the shared reader of group 4 already treats any other non-list as empty. The check keeps the items that are objects with `type` equal to `collection` and a non-empty string `id`. One module case passes a `ModelForm` and expects the entry.
  - **Through the code of group 4.** The check adds one kind to the shared lookup (`_StoredKind` and `_stored_findings` of `utils/agent_publish.py`): the `knowledge` table, grants of type `knowledge` keyed by the knowledge base id, owner `user_id`, name `name`. It adds no second copy of the ownership rule, the lookup or the reader of distinct ids.
  - **Lookup evidence**, as in group 4: for three `collection` items (a public knowledge base, a private one, an unknown id) the recorded statements hold exactly one `SELECT` whose `FROM` names exactly `knowledge` (`knowledge_file` and `knowledge_directory` are other tables), and exactly one `AccessGrants.get_grants_by_resources` call has the resource type `knowledge`, with the three ids. A list without `collection` items, and `None`, send no such `SELECT` and make no such call.
  - **Entries.** One entry per distinct id, in order of first appearance; kinds in the order `llm`, `agent`, `skill`, `uploaded_skill`, `knowledge`. An `unpublished` entry has `owned` true and the knowledge base's `name` when its `user_id` is the caller, `owned` false and no `name` otherwise; a `not_found` entry has `owned` false and no `name`. The name comes from the stored knowledge base, never from the item's own `name` field (case: an item that carries a `name` other than the stored one, for another user's private knowledge base, gives no `name`). Cases: the same private knowledge base in two items gives one entry; a list `[unknown, private, unknown2]` gives `not_found`, `unpublished`, `not_found` (the order is the list's: neither "found rows first" nor "missing first"; the order case of group 4 takes this input for the same reason); an agent that fails all five rules gives the kinds in the order above; an agent with a private native Skill and a private knowledge base gives the `skill` entry and then the `knowledge` entry; an agent whose `meta.team.members`, `meta.skillIds` and one `collection` item each name an id that no row has gives three `not_found` entries of kinds `agent`, `skill` and `knowledge`, in that order, each with `owned` false and no `name` (the spec scenario "Unknown member, native Skill and knowledge base").
  - **Public means the wildcard grant, nothing else.** Cases: a knowledge base whose only read grant names the caller, and one whose only read grant names a group the caller belongs to, give `unpublished`.
  - **Not checked.** Items of type `file`, `note`, `chat` and `folder`, each carrying the id of a private knowledge base as its `id`, are no finding. A `collection` item whose `id` is missing, empty or not a string, an item that is not an object, and an item without `type` are no finding. `meta.knowledgeMode` set to `user` on an agent with a private knowledge base is refused all the same.
  - **Unchanged.** Every case of groups 1 to 4 passes as it is, apart from two cases of group 4 whose inputs grow: the order case named above, and the unpublished-agent case, which now also binds a private knowledge base. An agent the write leaves unpublished is not checked (case: an unpublished agent that binds a private knowledge base is not refused). The check of file items against the saver's access (`_verify_knowledge_file_access` in `routers/models.py`) runs before the module and is not touched. The response shape does not change. The module docstring names the five checks.
  - **Route test.** The agent sits on a public LLM row and its stored `meta.knowledge` holds one `collection` item for a private knowledge base of another user; the test compares the whole 400 body and the stored grants, which stay unchanged.
  - The tests remove every knowledge base, grant, model row, user and group they write (`Knowledges.insert_new_knowledge`, `Knowledges.delete_knowledge_by_id`).
  - **Legacy item shapes resolve nothing.** Items without a `type` that carry `collection_name` or `collection_names` are not checked, and need not be: the legacy function-calling path rewrites them (`utils/middleware.py:2596-2611`) into shapes retrieval drops before any lookup (`retrieval/utils.py:1371-1627`: an item with `id` and no `type` matches no branch; a `collection` item without `id` finds no knowledge base), and the native path requires both `type` and `id` (`utils/tools.py:495-496`). So the rule and the run time agree on what a knowledge item names. Case: an item `{'collection_name': <id of a private knowledge base>}` and an item `{'collection_names': [<that id>]}` are no finding.
  - No existing check creates a published agent that binds a knowledge base at the time of writing (`e2e/` and `smoke/` name knowledge only as a tab and as permissions); re-run `grep -rn "knowledge" e2e smoke` and look at the model-creating helpers under `backend/open_webui/test/` before the pull request. `make smoke` is a regression run of the API checks, and the evidence `AGENTS.md` § Critical Paths asks of a change to the module.

Estimated diff: about 200 lines.

Verify with the two pytest modules, `make lint-scoped`, `make coverage-gate PART=backend`, `make smoke`.

Risk packs:

- Schema / field names — selected: the item `type` and the knowledge grant type. Covered by 5.1.
- Auth / permissions — selected: a private knowledge base must not ride out on a published agent, whatever `knowledgeMode` says, and `name` must not reveal someone else's private knowledge base. Covered by 5.1.
- Legacy compatibility — selected: create, update and access update get the check through the calls they already make; existing checks that bind knowledge stay green; legacy item shapes resolve nothing, as stated above. Covered by the `grep` above and `make smoke`.
- Resource limits / large input / discovery — selected: the list has no size limit. Covered by the lookup-evidence case of 5.1.
- Public API — selected: create, update and access update refuse a request they accepted before; the response shape is the one group 1 defines. Covered by the route test of 5.1.
- Error handling / partial outputs — selected: a refused write stores nothing. Covered by the grants-unchanged assertion of the route test.
- Concurrency / shared state — selected: the tests write rows and grants into the shared `.run/data`. Covered by their cleanup.
- Every other pack — not selected: one check in an existing module; no setting, file, column or dependency changes. Documentation: only the module docstring changes; the decision record of group 2 already states the knowledge rule.

Suggested fixture level: expanded - it changes what public endpoints accept, and it decides which names a refusal reveals.
Minimal mergeable slice: atomic - one check and its cases.

## 6. Import path

Depends on: 1, 3.

- [ ] 6.1 Write route tests for `POST /models/import` as an administrator, each deleting the rows it stored: a new published agent on a non-public LLM is refused with status 400 (not 500) and nothing of that import is stored, a valid model earlier in the same payload included; an update without grants of an existing published agent that sets its `base_model_id` to a non-public LLM is refused and the row is unchanged; a published agent whose LLM row arrives in the same payload and is not yet stored is refused with reason `not_found`; a published team that arrives together with its published member as a new row is refused and names the member with kind `agent`, reason `not_found`; an update whose grants remove the wildcard grant is not checked; a valid import succeeds as before. Then validate every agent the import would leave published before writing anything, let the refusal leave the existing catch-all as a 400, and replace the two grant-filter calls with calls to the module.
  - **Shape of the change.** The loop keeps its skips, in their order, and is not re-indented. Its two writes (`Models.update_model_by_id` at `routers/models.py:484`, `Models.insert_new_model` at `:528`) become appends to a list, and one loop after the row loop writes the list in payload order. So every row is checked before the first row is written. The two seven-line grant-filter calls (`:477-483`, `:521-527`) become calls to `filter_publish_grants`; they were the last callers of `filter_allowed_access_grants` in the router, so its import goes too. The file shows 973 lines before and at most 988 after.
  - **The refusal leaves the catch-all by its type.** The module raises the refusal as a subclass of `HTTPException` (same status and `detail` as today, so create, update and access update answer as before); import re-raises that type in an `except` clause placed before the existing `except Exception`. Nothing else leaves the catch-all, and no code moves out of the `try`: every other error inside import keeps its 500. Cases: an entry that fails `ModelForm` validation (for example `name` missing) answers 500 before and after (a characterisation, green before the change); the refused import answers 400 with the body of group 1.
  - **Module argument.** The update branch passes the merged form (`updated_model`: stored row plus payload, with `meta` merged key by key as `:466-469` does), never the payload; the insert branch passes `new_model`.
  - **No grants in the payload.** The update branch differs from `POST /model/update`: the merged form (`ModelForm(**{**existing_model.model_dump(), **model_data})`) carries the stored grants when the payload row has no `access_grants`, and the write re-stores them. `access_grants: null` is treated as an absent key: it is dropped from the payload row before the merge. The call passes the payload's list, or `None` when there is none, as the request grants and `stored_grants=existing_model.access_grants` on every update, and stores the result on the form only when the payload carried a list. So what a row's write stores, and what it is checked against, depend on that row and on the row stored before the import, and on nothing else. Cases, each on an existing published agent whose payload sets `base_model_id` to a private LLM: key absent refused; `access_grants: null` refused; `access_grants: []` accepted and the agent is left unpublished on the new base; a list with the wildcard refused. In each refused case the row and its grants are unchanged.
  - **An id named twice.** `existing_models` is read once, before the loop, so every row of an id is merged with, and checked against, the row stored before the import; a later row does not see an earlier one. With `null` treated as absent, a later row cannot keep grants an earlier row of the same payload stored. Cases on an existing unpublished agent X: `[X with the wildcard on a public LLM, X with access_grants null on a private LLM]` and the same with the second row's key absent both answer 200 and leave X unpublished on the private LLM (the second write re-stores the grants X had before the import); `[X with access_grants [] on a private LLM, X without grants on that LLM]` on an existing published X is refused, because the second row's write would re-store the wildcard. A new id named twice is inserted once, as today (the second insert fails and is ignored).
  - **A writer who may not publish.** The administrator cases cannot show that the stored grants are checked unfiltered (the filter keeps an administrator's grants). Case: an employee with `workspace.models_import`, without `sharing.public_models`, who owns a published agent (an administrator published it), imports it without grants: with a private LLM as the new base the import answers 400 and the row is unchanged; with a public LLM it answers 200 and the wildcard grant is still stored. The permissions are set as in group 2 (the in-process `Config.get` override of the route tests, extended to set a permission on as well as off: `workspace.models_import` is off by default).
  - **Payload order proves "before anything is written".** The module raises at the first row that breaks a rule, so the 400 names that row's dependencies only; findings are not collected across rows. In every batch case the dependency or the valid row comes first, and every LLM a case does not name as private is a stored row with `user:*:read`: `[public LLM row that is new, published agent on it]` is refused with `llm` `not_found` and the LLM row is not stored; `[published member that is new, published team that lists it]`, each on a stored public LLM, is refused with `agent` `not_found` and the member is not stored; `[valid unpublished agent, published agent on a stored private LLM]` is refused and the valid agent is not stored. Importing the member alone and then the team succeeds. A check that runs just before each row's own write would pass these with the rows stored; the pull request shows that mutation (the write moved back into the row loop) red.
  - **Skips stay before the module.** A row the importer may not write is skipped as today, before any rule runs. Case: the employee above imports a payload that names another user's published agent with a private LLM as its base: 200, no `missing`, the row unchanged.
  - **Not checked.** An update whose grants remove the wildcard (`[]` above, or a list without it). An LLM row (no `base_model_id`). A row that unpublishes a dependency of another row of the same payload (`[published team that lists stored member M, M with access_grants []]`): every row is checked against the rows stored before the import, and import runs no dependents check (owner decision on bulk paths). A valid import and a metadata-only import behave as before: case, an existing published agent on a public LLM imported with only a new description keeps its grants and gets the description.
  - **One behaviour change that comes with the deferred writes.** Before, a later row that raised left the earlier rows written and answered 500; now the earlier rows are not written either. Case: `[valid new agent, entry without name]` answers 500 and the valid agent is not stored. The entry without `name` carries a valid id that no row has: without an id it is skipped (200), and with a stored id the update branch takes the stored name. The same entry alone is the characterisation above. The pull request names this change.
  - **Event.** `MODEL_IMPORTED` fires once, after the write loop, with the `count` and `model_ids` the loop collected, in payload order, skipped rows left out, as today. It does not fire on a refusal or on a 500. Cases, with `publish_event` of the router replaced by a recorder: a valid import of two rows publishes one event with `count` 2 and the two ids in order; the refused batch publishes none.
  - **Accepted limit.** The only caller in the interface is the administrator's import (`src/lib/apis/models/index.ts:124-148`, `src/lib/components/admin/Settings/Models.svelte:727-737`), which passes `detail` to `toast.error`. For a refusal `detail` is now an object, so until group 29 (#1092) reads `detail.message` the toast is broken and the console shows an error. The server refuses all the same and stores nothing.
  - **Cost.** The rules run once per row the import would leave published; each run costs what a single save costs (the chain walk plus at most one batch per kind). The lookups are not shared across rows; sync (group 7) is the path that validates against its own payload.
  - The tests remove every row, grant, user and group they write, including rows a failed assertion would have left behind (ids are registered for cleanup before the request). No existing check posts `/models/import` (`grep -rn "models/import\|importModels" e2e smoke backend/open_webui/test`); re-run before the pull request.

Estimated diff: about 280 lines.

Verify with the two pytest modules (`backend/open_webui/test/utils/test_agent_publish.py`, `backend/open_webui/test/routers/test_models_access_update.py`), `make lint-scoped`, `make coverage-gate PART=backend`, `make smoke`.

Risk packs:

- Error handling / partial outputs — selected: a refusal in the middle of a batch must leave nothing behind, and must not become a 500; other errors keep their 500. Covered by the batch cases and the characterisation of 6.1.
- Auth / permissions — selected: import must not be the way around the rules, for an administrator and for a writer who may not publish; a row the importer may not write reveals nothing. Covered by 6.1.
- Public API — selected: import gains the 400 body of group 1; its other answers are unchanged. Covered by 6.1.
- Legacy compatibility — selected: a valid import and a metadata-only import behave as before; earlier rows of a failed batch are no longer written, which is named above. Covered by 6.1.
- Resource limits / large input / discovery — selected: a batch runs the rules once per published row. Covered by the cost bullet as a stated bound; no batching across rows here.
- Concurrency / shared state — selected: the tests write the shared harness database. Covered by the cleanup of 6.1.
- Every other pack — not selected: one route and one exception type; no setting, file, column or dependency changes. Documentation: the decision record of group 2 already states that import follows; the module docstring names the exception.

Suggested fixture level: expanded - a bulk write path with its own error handling.
Minimal mergeable slice: atomic - the insert and the update branch share the validation pass that runs before either writes.

## 7. Sync path

Depends on: 1, 3, 4, 5, 6.

- [ ] 7.1 Write route tests for `POST /models/sync` with `Models.sync_models` replaced by a recorder, because the real one rewrites the shared harness database: a payload with a published agent on a non-public LLM is refused with 400 and the recorder was not called; a payload that holds a public LLM row, a published agent on it and a published team listing that agent is accepted and the recorder was called once with it; a payload whose published team lists an agent that the payload holds unpublished is refused and the recorder was not called; a payload that omits an agent which a stored published team lists is accepted without any confirmation; a non-administrator gets the answer it got before. Then validate every agent of the payload that would be published, looking for the LLM chain and the members among the payload's rows, before `Models.sync_models` runs. The grant filter is not involved: the endpoint is for administrators, whom the filter lets through.
  - **Shape of the change.** The module gets one function for sync, which takes the caller and the payload's rows and raises the refusal of group 6 (`AgentPublishBlocked`). The route calls it once, before `Models.sync_models`; the route has no `try`, so the refusal answers 400 as it is. The function runs the same five rules as `filter_publish_grants`, through the same helpers: the chain walk and the member check take their rows from a lookup, which is the model table for the other paths and the payload for sync. There is no second copy of a rule. `routers/models.py` shows 976 lines before and at most 988 after.
  - **Which rows are checked.** Every row of the payload that has a `base_model_id` and whose `access_grants` hold `user:*:read`, in payload order. The function raises at the first row that breaks a rule, so the 400 names that row's dependencies only, as import does. `Models.sync_models` stores the payload's grants as they are; the check and `set_access_grants` both read them through `normalize_access_grants`, which keeps `principal_type`, `principal_id` and `permission` and ignores a grant's `id`, `resource_type` and `resource_id`, so the grants checked are the grants stored.
  - **The lookup is the payload, in both directions.** Cases, each with the LLM and again with a member: a row that is stored and public but absent from the payload does not count (a published agent on it is refused with `not_found`; a published team listing it is refused with `not_found`); a row that is stored private, or stored unpublished, and that the payload holds as public counts as public (accepted, recorder called once). The chain is walked inside the payload: `[public L, published agent B on L, published agent A on B]` is accepted; `[A on B, B on L]` with L stored and public but absent from the payload is refused with one entry: agent A, `llm`, L, `not_found` (A is the first row, and its second hop is looked for in the payload). Evidence that no rule reads the model table for sync: a module test runs the function on `[public L, published agent B on L, published member M on L, published team A on B listing M]` under the statement recorder of the module tests and finds no `SELECT` from `model`. The pull request shows the mutation (the lookups read the model table) red.
  - **An id named twice.** `Models.sync_models` writes the rows in payload order in one transaction (`models/models.py:612-631`). For an id that is stored, each row of it is an `UPDATE` and the last row is what stays, columns and grants. For an id that is new, the second insert fails, the transaction rolls back and nothing of the payload's columns is stored. So whenever the write succeeds, the row stored for an id is its last row in the payload, and the lookup holds exactly that: the last row of each id. Every published row is checked, an earlier row of a repeated id included. Cases: `[published agent on L, L private, L public]` is accepted; `[published agent on L, L public, L private]` is refused with `llm` `unpublished`; the same two orders with a member named twice give accepted, and refused with `agent` `unpublished`; `[public L, stored agent A unpublished, A published on L]` is accepted; `[public L, private P, A published on P, A unpublished]` is refused with one entry: agent A, `llm`, P, `unpublished`. The same with the two rows of A swapped (`[public L, private P, A unpublished on L, A published on P]`) is refused with the same entry. `[private L, A unpublished on L]` is accepted: a row without `user:*:read` is not checked. Each row is a write of its own (its grants are committed when the row is handled), so the first row of A is checked although the last one leaves A unpublished. In the member cases the payload also holds the public LLM that the published member row is on.
  - **All five rules run.** Skills and knowledge bases are the stored ones, for sync too. Case: a payload whose published agent binds a stored private Skill is refused with `skill` `unpublished` and the recorder was not called; the same for a stored private knowledge base.
  - **`owned` and `name`.** They follow the row found, as on every other path: for a payload row, its `user_id` as the payload gives it. The caller is an administrator and the name is the caller's own input.
  - **Accepted answer and event.** The recorder returns the rows it was given, so an accepted sync answers 200 with the payload's rows and fires one event `('model.synced', {'count': n, 'model_ids': [the ids in payload order]})`, as today. `MODEL_SYNCED` does not fire on a refusal. `publish_event` of the router is replaced by the recorder of group 6.
  - **Payload rows.** `SyncModelsForm.models` is `list[ModelModel]`: a row needs every field of `ModelModel` (`models/models.py:133-150`) and every grant every field of `AccessGrantModel`. The request helpers of the other routes send forms and would get 422; the sync cases build their rows with one helper of their own.
  - **Characterisations, green before the change.** A non-administrator gets 401 and the recorder was not called. A payload without any agent (two LLM rows), and an empty payload, call the recorder once with the payload, answer 200 with the recorder's rows and fire the one event with `count` 2 and the two ids, and with `count` 0 and no ids.
  - **The tests cannot reach the real sync.** The helper that posts `/models/sync` takes the recorder fixture as an argument and fails if `Models.sync_models` is not the recorder; no sync test posts in another way. One slip would delete every row of the harness database in the middle of the suite.
  - **Not checked.** The member-dependents check (owner decision on bulk paths): a payload that omits an agent which a stored published team lists is accepted. `Models.sync_models` itself is unchanged, and so is its failure: the columns are written in one transaction, but with the default settings the grants are committed row by row in sessions of their own (`models/models.py:623`, `:628`; `internal/db.py:517-523`). When the column transaction fails, the grants of the rows already handled stay stored, the error is swallowed, and the route answers 200 with `[]`. A request can cause that on purpose: a payload that passes the check and names a new id twice (`[public L, stored agent X published on L, N, N]`) leaves X with the payload's wildcard grant on the base X had before (on PostgreSQL; on SQLite the grant write of a stored row probably waits for the write lock and fails, which is not verified). The check cannot prevent a write that fails after it; this is the write-layer defect tracked in (#1107), whose comment names this payload. The endpoint is for administrators and has no caller in the interface.
  - **Cost.** No query on the model table. Per published row, at most two queries per stored kind it binds (the rows and their grants), as on a save.
  - No existing check posts `/models/sync` (`grep -rn "models/sync\|syncModels" src e2e smoke backend/open_webui/test` finds the route snapshot only), and the interface has no caller; the CI smoke run does not post it either.

Estimated diff: about 260 lines.

Verify with the two pytest modules (`backend/open_webui/test/utils/test_agent_publish.py`, `backend/open_webui/test/routers/test_models_access_update.py`), `make lint-scoped`, `make coverage-gate PART=backend`, `make anti-drift`, `make smoke`.

Risk packs:

- Error handling / partial outputs — selected: sync deletes rows that the payload omits; a refusal must come before that. Covered by the recorder of 7.1.
- Auth / permissions — selected: the administrator-only guard is unchanged; administrators are bound by the rules. Covered by 7.1.
- Public API — selected: sync gains the 400 body of group 1; its other answers are unchanged. Covered by 7.1.
- Legacy compatibility — selected: a payload without a published agent is handed over as before. Covered by the characterisations of 7.1.
- Resource limits / large input / discovery — selected: the payload can hold every model. Covered by the cost bullet: no query on the model table, a stated bound per published row.
- Concurrency / shared state — selected: the real sync would rewrite every row of the harness database. Covered by the recorder and the helper that requires it.
- Every other pack — not selected: one call in one route and one function in the module; no setting, file, column or dependency changes. Documentation: the decision record of group 2 already states that sync follows.

Suggested fixture level: expanded - an administrator path that overwrites and deletes rows.
Minimal mergeable slice: atomic - one validation call before one write.

## 8. Member dependents

Depends on: 1, 2, 3, 6.

- [ ] 8.1 Write module tests, then the lookup: the published teams whose `meta.team.members` lists a given agent id; unpublished teams and malformed `team` values are left out.
  - **One definition.** The lookup decides "published" and "lists" with the helpers of the forward rule (`_published`, `_member_ids`), in Python, over the rows `Models.get_all_models` returns (`models/models.py:236`: every row with its grants, in two queries; rows without `base_model_id` are filtered out in Python). No JSON predicate in SQL: it would be tested on SQLite only. No new method in `models/models.py`, which is outside this pull request, and no `select(Model)` of the module's own: its ORM rows hold `meta` as a dict, on which `_member_ids` finds nothing.
  - **Cases.** A published team that lists the id is returned with its `id` and `name`; two such teams are returned in a stable order (by id). Left out: a team without `user:*:read`; a row without `base_model_id` whose `meta.team.members` lists the id; a `team` that is not an object, `members` that is not a list, a member entry that is not a string; a team that lists other ids only; the agent itself, when it lists its own id.
- [ ] 8.2 Write route tests, then wire update, access update and delete: unpublishing or deleting an agent that a published team lists answers 409 with `detail.code` `agent_has_dependents`, `message` and `dependents` (`id`, `name`), and changes nothing; the same request with `confirm_dependents=true` proceeds and the team keeps the id; an agent listed only by an unpublished team needs no confirmation; a change that keeps the agent published needs none, also when the update carries no `access_grants`; unpublishing an agent that no team lists needs none; a user who may not write the agent gets the answer given before, with no `dependents`.
  - **Shape of the change.** The module gets one function for the three routes. It takes the stored row, the grants the write will leave, and the confirmation, and raises the 409. `None` for the grants means what it means to `filter_publish_grants`: the write keeps the stored grants. Delete passes `[]`. Each route gets the query parameter `confirm_dependents: bool = False` and one call, placed after the route's permission checks, after `filter_publish_grants` on update and access update, and before the write. Create, import, sync and delete-all get no call: the check is a function of its own and is not reachable through `filter_publish_grants`.
  - **Line budget of `routers/models.py`.** 977 lines now, limit 988. The change costs at most 11: three parameters, three calls, and the import of the module, which wraps to one name per line with a fourth name (line length 120, isort on). The three unused imports of the file (`asyncio`, `Optional`, `ModelListResponse`; `ruff check --select F401`) are removed in the same change, which frees 3. The pull request shows the count before and after.
  - **When the check runs.** Only when the stored row is a published agent (`base_model_id` set, stored grants hold `user:*:read`), the write leaves it not published (the grants the write stores lack `user:*:read`, or the row is deleted), and the request does not carry the confirmation. Otherwise the function reads nothing. Evidence: under the statement recorder of the module tests, a call for a write that keeps the agent published, a call for a stored unpublished agent, a call for an LLM row and a confirmed call each record no `SELECT` from `model`; a call that unpublishes without the confirmation does record one (the positive control).
  - **The grants checked are the grants stored.** On update and access update the function gets the grants `filter_publish_grants` returned. On update, a request without `access_grants` leaves the stored grants in place and is not an unpublish. Case: an employee without `sharing.public_models` owns a published agent that a published team lists (an administrator published both) and sends an update whose grants hold `user:*:read`: the filter drops the wildcard, so the answer is 409 and the row is unchanged; with `confirm_dependents=true` the answer is 200 and the stored grants lack the wildcard. The same employee's update without `access_grants` answers 200 and the wildcard stays. The pull request shows the mutation (the check reads the request's grants) red.
  - **The publish rules and this check do not meet.** A write that leaves the agent published runs the rules of groups 1 to 5 and never this check; a write that leaves a published agent unpublished runs this check and no rule. Neither runs for an LLM row, for an agent that was not published, or for the cases under "Not checked".
  - **Table of cases.** One table of path (update, access update, delete) by scenario, each with the stored state asserted afterwards: listed by a published team, no flag: 409 with body `{code: 'agent_has_dependents', message, dependents: [{id, name}]}` and exactly those keys; the row (its name, base and `meta`) and its grants are unchanged, the agent still exists, and no event fires (the recorder of group 6). `updated_at` is not asserted: it has a resolution of one second. The same with `confirm_dependents=true`: the request proceeds, and the team's `meta.team.members` still holds the id. With `confirm_dependents=false` given explicitly: 409. Listed by an unpublished team only: proceeds without the flag. Listed by no team: proceeds, with and without the flag. On update and access update, a change that keeps `user:*:read`: proceeds, with and without the flag. To keep the table short, the 409 row uses two published teams and asserts both in `dependents`, the explicit `false` is a parameter of that row, and the flag is a parameter of the rows that need none.
  - **Characterisations, green before the change.** The agent in each is a published agent that a published team lists, and the update and access update bodies unpublish it (`access_grants: []`), so the request would get the 409 if the check ran first. A user who may not write it gets, with and without the flag: update 400 `ACCESS_PROHIBITED`, access update 400 `ACCESS_PROHIBITED`, delete 401; no `dependents` in the body. An id without a row, with and without the flag: update 401, delete 401, access update 403 for a non-administrator. For an administrator, access update of an id without a row creates the row without `base_model_id` (pinned by 1.3); the check reads nothing for it. The pull request shows the mutation (the check placed before the permission check) red.
  - **Names.** `dependents` carries the team's `name` for every caller: a published team is readable by everyone.
  - **Not checked.** Import, sync and delete-all (owner decision on bulk paths). Case: an import that sets `access_grants: []` on a member of a published team answers 200 without the flag and unpublishes it. An administrator's update that clears `base_model_id` and keeps `user:*:read` turns a member into an LLM row; the spec does not cover it and nothing asks. The toggle path (`is_active`). Unpublishing a Skill, a knowledge base or an LLM that agents use.
  - **Accepted limit.** Until the interface groups below, no caller sends the confirmation, so a request that needs it fails in the interface. The server refuses all the same and changes nothing. The callers, as they are:
    - the editor page (`src/routes/(app)/workspace/models/edit/+page.svelte:39`), without a `catch`, so the 409 is an unhandled rejection: group 25 adds the confirmation;
    - the workspace list's delete (`src/lib/components/workspace/Models.svelte:183`), which passes `detail` to a toast, so the toast is broken: group 27;
    - the workspace list's other updates (`Models.svelte:247`, `:372`, `:392`, without a `catch`, so the error is an unhandled rejection): they reach the 409 only through an employee whose wildcard the filter drops; the file import at `:478` sends the file's grants, so an administrator reaches it too. Groups 15 and 30 remove these calls, group 26 adds the card's switch with the confirmation;
    - the chat selector's delete (`src/lib/components/chat/ModelSelector/Selector.svelte:835`): group 29 shows the message;
    - the administrator's settings (`src/lib/components/admin/Settings/Models.svelte`): the update at `:472` reaches neither refusal (for an LLM row no rule runs; for an agent row the request body lacks `params` and fails validation first). The access switch at `:566` swallows the error (`.catch(() => null)`); it reaches the 409 when an administrator makes an agent public and then private again in one page visit. That is added to (#1098), which already covers the 400 on that switch.
    - The browser checks are not affected: `e2e/ocu-selector-kinds.e2e.ts:93` creates a team that lists an agent the spec deletes, but the create body carries no `access_grants`, so the team is not published, and the pre-clean deletes the team first; `e2e/workspace-tabs.e2e.ts:119` deletes agents no team lists. Re-run `grep -rn "model/delete\|model/access/update\|model/update" e2e smoke scripts` before the pull request.
  - **Cost.** The lookup reads every model row and the grants of each, once, and only for a request that unpublishes or deletes a published agent without the confirmation. An ordinary save pays nothing.
  - **Test files.** The route cases go in a new module, `backend/open_webui/test/routers/test_models_member_dependents.py`, which imports the helpers of `test_models_access_update.py` by name and binds its fixtures (`made = test_models_access_update.made`, and `denied` and `events` the same way; precedent: `test_ocu_skill_display_name.py:24-29`), because importing a fixture by name fails ruff twice (F401, and F811 on every test argument of that name). The `events` recorder reads `kwargs['data']`, and access update publishes its event without `data`: the recorder is changed to `kwargs.get('data')`, one line, so that it can be used on every row of the table. that file is at 651 of the 800 lines `make lint-scoped` allows a file the fork added, and group 9 adds to it too. The import case is a test of its own in the new module, with the published team stored before the import: `test_unpublishing_rows_and_llm_rows_are_not_checked` (`test_models_access_update.py:441-453`) brings the team in the same payload, and import writes only after every row is checked, so that test would stay green even if import ran the check. The module cases go in `test_agent_publish.py` (603 lines).
  - The tests remove every row, grant, user and group they write.
- [ ] 8.3 Add the 409 matrix tests to the evidence of the `utils/agent_publish.py` entry in `AGENTS.md` § Critical Paths. Add a decision record under `docs/decisions/implemented/feature/`: the reverse check covers members only and the interactive paths only, it is advisory, and the alternatives (a hard block, a check for every dependency kind, the bulk paths).
  - The `AGENTS.md` line (`AGENTS.md:214`) gains the 409 matrix next to the 400 matrix, in the same sentence. It is the owner-approved task of this change, as 2.2 was; the pull request says so.
  - The record follows `docs/decisions/implemented/feature/2026-12-10-agent-publish-rules.md` (frontmatter `id`, `title`, `kind`, `status`, `date`; path `<zone>/<kind>/<id>.md`). That record's Consequences name this decision ("The member reverse check is its own decision"); the two link each other.

Estimated diff: about 370 lines of the 400 the gate allows: the module 40, its tests 50, the route tests 195 (with the imports, the fixture bindings, a reader for the row's name and `meta` and the team's members, and the table), the router 20, `AGENTS.md` 2, the decision record 50 with the one-line link in the earlier record. At more than 400 the implementer stops and reports.

Verify with the three pytest modules (`backend/open_webui/test/utils/test_agent_publish.py`, `backend/open_webui/test/routers/test_models_access_update.py`, `backend/open_webui/test/routers/test_models_member_dependents.py`), `make lint-scoped`, `make coverage-gate PART=backend`, `make anti-drift`, `make smoke`, `make doc-gate`, `make decisions-verify`.

Risk packs:

- Public API — selected: three endpoints gain a 409 body and a query parameter. Covered by 8.2.
- Auth / permissions — selected: the permission checks run first and no team is revealed to a caller who may not write; the check reads the filtered grants. Covered by 8.2.
- Error handling / rollback / partial outputs — selected: a refused request changes nothing and fires no event. Covered by 8.2.
- Legacy compatibility — selected: requests without dependents behave as before; the interface sends no confirmation until groups 25 to 27 and 29. Covered by the cases of 8.2 that need no confirmation and the accepted limit. `make smoke` is the run that `AGENTS.md` § Critical Paths asks for; it sends no such request.
- Resource limits / large input / discovery — selected: the lookup reads every agent row. Covered by the recorder evidence that an ordinary save reads nothing, and the cost bullet.
- Concurrency / shared state — selected: the tests write the shared harness database; a team saved between the check and the write is not seen (the check is advisory). Covered by the cleanup of 8.2 and stated here as a non-goal.
- Documentation — selected: the record and the Critical Paths line. Covered by `make doc-gate`, `make decisions-verify`.
- Every other pack — not selected: no setting, file, column or dependency changes.

Suggested fixture level: expanded - a delete path and a new request parameter on public endpoints.
Minimal mergeable slice: atomic - one lookup and three one-line call sites behind one query parameter; the three share the route tests' fixtures, and the record describes them as one decision.

## 9. No hidden agents

Depends on: 2, 6, 7.

- [ ] 9.1 Write tests, then the two changes. The publish module drops `meta.hidden` from every agent `meta` it lets through, shown for create, update, import and sync (the sync case reads what the recorder received), and keeps it on a row without `base_model_id`. The function in `backend/open_webui/utils/models.py` that builds the entries of `GET /api/models` gives an agent's entry no `hidden` key when its row holds `meta.hidden` true, and keeps `hidden` true on an LLM's entry.
  - **Write side, shape of the change.** The drop is inside the publish module, in the two functions the routes call already: `filter_publish_grants` (create, update, both branches of import) and `check_sync_publish` (sync). It removes the key from the `meta` of the form or payload row it was given, in place, when that row has a `base_model_id`, before any rule runs and whether or not the write leaves the agent published. `routers/models.py` does not change (985 lines, limit 988). The routes store the object they passed in: create stores `form_data`, update copies `form_data` into the stored form after the call, import queues `updated_model` / `new_model` after the call, sync hands `form_data.models` to `Models.sync_models`. "Has a `base_model_id`" is judged on the value the write stores: on update that is the value the route has already filled in from the stored row, so an agent an administrator turns into an LLM keeps the key and an LLM row that gains a base loses it. The key is an extra field of `ModelMeta`; it is removed so that `model_dump()` no longer carries it, and a `meta` without the key is left alone (a removal that raises when the key is absent, or one that stores `hidden: null`, is wrong; the cases catch both).
  - **Access update stores no `meta`.** It passes the stored row to `filter_publish_grants`; removing the key from that object changes nothing in the table. Case: an access update on an agent whose stored `meta.hidden` is true leaves the stored `meta` as it was, key included.
  - **Write cases, each asserting the stored `meta`** (for sync: the `meta` of the row the recorder received). An agent sent with `meta.hidden: true` is stored without the key, and its other `meta` keys are stored as sent, on: create; update; import of a new row; import that updates a stored row; sync. Unpublished and published agents alike: the create case and the update case each run for both, and the sync payload holds one published agent and one unpublished agent, each with `meta.hidden: true`; neither row the recorder received has the key. (The sync rules run per row behind `_published`; a drop written inside that branch would miss the unpublished row.) The recorder returns the rows it was given, which the module has changed in place, so the sync case compares against the expected `meta`, not against the rows as sent. An agent whose stored `meta.hidden` is true and that is updated without the key loses it (update replaces `meta`); an import that updates it with a payload `meta` without the key loses it too (import merges the stored `meta` key by key, so the key would otherwise survive). `hidden: false` is dropped as well. A row without `base_model_id` keeps `hidden: true` on create, update, import and sync. The caller of those cases is an administrator: a non-administrator gets 401 on create for a row without a base, and import skips such a row silently. In the sync case the public LLM row the published agent stands on carries `hidden: true` and is that row. A refused write (group 1) stores nothing, as before.
  - **Silent.** The request succeeds with the answer it gave before; the response of create and update carries the stored row, so its `meta` has no `hidden` key. No message says so.
  - **Read side.** In `get_all_models` of `backend/open_webui/utils/models.py`, the branch that builds an agent's entry from its row (`:207-262`, the rows with a `base_model_id`) removes `hidden` from the entry's `info.meta`. The branch for a row without `base_model_id` (`:179-205`) is not touched. No branch is added to the function: `make lint-scoped` holds the file to its per-file count of violations. Cases, through `GET /api/models` with `get_all_base_models` of that module replaced by a list that holds one LLM id: an agent whose stored `meta.hidden` is true (written directly to the table, as a row from before this change) has an entry whose `info.meta` has no `hidden` key and keeps its other keys; an LLM row with `meta.hidden: true` has an entry with `info.meta.hidden` true. The reader is the owner of both rows (the list is filtered by reader after this function), and the replaced base list holds the LLM row's own id (an LLM row becomes an entry only over a base model of its id). The test sits in the new route test module, restores `app.state.MODELS` and `app.state.BASE_MODELS` and clears the model caches it touched (pattern: `backend/open_webui/test/routers/test_messages_model_access.py:96-102`, `:148-163`).
  - **Not changed.** The Workspace list (`GET /api/v1/models/list`), the single-model read and the export return rows as stored; a row not saved since may still carry the key there. Case: the single-model read of the agent written directly to the table still returns `hidden: true`. No migration rewrites stored rows. The frontend filters are not changed.
  - **Accepted limit.** The list page still has controls that set the key for an agent: the hide switch of a row (`src/lib/components/workspace/Models.svelte:243`), show all and hide all (`:361-392`). The switch takes its toast and its local row from the form it sent (`:246-256`), so it still says the model is now hidden; the list is then read again (`:258-259`) and the row shows as visible. The administrator's settings toggle `hidden` on agent entries too (`src/lib/components/admin/Settings/Models.svelte:209-241`, `:525-553`); that update fails validation for an agent row already (group 8, accepted limit). After this change they have no effect on an agent. Group 15 removes show all and hide all, group 16 the Shift-key control, group 30 the hide handler and the menu. `grep -rn "hidden" e2e smoke` finds no check that hides an agent; re-run before the pull request.
  - **Test files.** The route cases go in a new module, `backend/open_webui/test/routers/test_models_agent_hidden.py`, which imports the helpers of `test_models_access_update.py` by name and binds its fixtures, as `test_models_member_dependents.py` does; the sync case posts through `_sync` with the recorder. `test_models_access_update.py` (651 lines) and `test_agent_publish.py` (654) are not grown beyond a module-level case or two.
  - The tests remove every row, grant and user they write.
- [ ] 9.2 Add a decision record under `docs/decisions/implemented/feature/`: agents have no hidden state, the key is dropped silently on save and withheld from the chat model list only, and unpublishing or disabling replaces it.
  - The record follows `2026-12-10-agent-member-dependents.md`. It names the alternatives: refusing a save that carries the key; a migration that rewrites stored rows; changing the frontend filters.

Estimated diff: about 230 lines: the module 10, `utils/models.py` 2, the route tests 150, the model-list test 40, the decision record 35.

Verify with the pytest modules (`backend/open_webui/test/utils/test_agent_publish.py`, `backend/open_webui/test/routers/test_models_access_update.py`, `backend/open_webui/test/routers/test_models_member_dependents.py`, `backend/open_webui/test/routers/test_models_agent_hidden.py`), `make lint-scoped`, `make coverage-gate PART=backend`, `make anti-drift`, `make smoke`, `make decisions-verify`, `make doc-gate`.

Risk packs:

- Public API — selected: the entries of `GET /api/models` lose a key for agents; create and update answer with a `meta` without the key. Covered by 9.1.
- Legacy compatibility — selected: hidden LLMs stay hidden; an agent hidden earlier becomes visible; the list page's hide controls stop working for agents until groups 15, 16 and 30. Covered by 9.1 and the accepted limit.
- Schema / field names — selected: one key of `meta`. Covered by 9.1.
- Error handling / rollback / partial outputs — selected: the drop mutates the object the route stores; a refused write still stores nothing. Covered by the write cases.
- Concurrency / shared state — selected: the tests write the shared harness database and the application's model caches. Covered by the cleanup and the restore of 9.1.
- Documentation — selected: the record. Covered by `make decisions-verify`, `make doc-gate`.
- Every other pack — not selected: no permission, setting, file, column or dependency changes. Auth: the chat model list is filtered by reader after this function, unchanged.

Suggested fixture level: expanded - the model list every client loads is built by the changed function.
Minimal mergeable slice: atomic - the two halves hold one invariant: without the drop on save the key survives in rows that the Workspace list and exports return; without the list change agents hidden earlier stay hidden.

## 10. Smoke check of the publish contract

Depends on: 2, 3, 4, 8.

- [ ] 10.1 Add `smoke/agent-publish.hurl`, runnable twice (generated ids and address, cleanup at the end). As the administrator: create an ordinary user, then make an LLM row public (the ids are built from the user's id). As that user: create a private native Skill; create a published agent that binds it and assert status 400, `detail.code`, one entry of kind `skill` with `owned` true and the Skill's name; publish the Skill; create the agent published and assert success; create a second published agent that lists the first as a member; unpublish the first and assert 409 with the second in `dependents`; repeat with `confirm_dependents=true` and assert success. Delete what was created.
  - **Names used below.** L is the run's LLM row, S the Skill, A the first agent, B the team. The grant literal is `{"principal_type":"user","principal_id":"*","permission":"read"}` ("the wildcard grant").
  - **Ids are generated once and captured.** `{{newUuid}}` yields a new value at each use, so a generated value appears literally once and every later request uses a capture. The user's address is captured from the add response, as `smoke/agent-platform-permissions.hurl` does. The ids of L, S, A and B are built from the captured user id (for example `smoke-llm-{{user_id}}`), which is new in every run. A model id needs only to be non-empty and at most 256 characters (`routers/models.py:95-96`); a Skill id is lowercased and must match `[a-z0-9_-]+` (`routers/skills.py:167-173`), so S is captured from the Skill create response. The Skill's `name` is unique in its table (`models/skills.py:25`), so it carries the user id as well; otherwise a run after a failed one answers 400 on the Skill create.
  - **The LLM row.** The harness has no provider, so L is the run's own row. As the administrator, `POST /api/v1/models/model/access/update` with `{"id": L, "name": …, "access_grants": [the wildcard grant]}`: for an id without a row this inserts a row without `base_model_id` and stores the grant (`routers/models.py:871-894`, `:912-915`), which is the path the admin settings page uses. Assert 200, `base_model_id` null and the wildcard grant.
  - **Request bodies.** `ModelForm` requires `id`, `name`, `meta` and `params` (`models/models.py:175-184`); `SkillForm` requires `id`, `name` and `content` (`models/skills.py:86-93`). Both agents set `base_model_id` to L: a non-administrator who omits it gets 401 (`routers/models.py:286-290`). A carries `meta.skillIds: [S]`; B carries `meta.team.members: [A]`.
  - **The 400.** Assert `detail.code == "agent_publish_blocked"`, that `detail.missing` has exactly one entry, and on that entry `agent_id` A, `kind` `skill`, `id` S, `reason` `unpublished`, `owned` true and `name` equal to the Skill's `name`. Exactly one entry also shows that L is public: otherwise the chain adds an `llm` entry.
  - **The create after the refusal uses the same id A.** A refused create stores nothing, because the module runs before the insert (`routers/models.py:313` before `:315`); a leftover row would answer 401 `MODEL_ID_TAKEN` (`:278-283`). So the 200 of this step shows that the refusal left no row.
  - **Success means published.** After the Skill publish (`POST /api/v1/skills/id/{S}/access/update` with `{"access_grants": [the wildcard grant]}`) and after each agent create, assert that the returned `access_grants` hold the wildcard read grant.
  - **Unpublish and the 409.** Unpublish is `POST /api/v1/models/model/access/update` with `{"id": A, "access_grants": []}` (the field is required, `:856-859`). Assert 409, `detail.code == "agent_has_dependents"` and `detail.dependents` equal to one entry with `id` B and B's `name` (`utils/agent_publish.py:278-302`). Then read A (`GET /api/v1/models/model?id=`) and assert that it still holds the wildcard grant: a refused request changes nothing. `confirm_dependents` is a query parameter: the same body to `…/access/update?confirm_dependents=true` (`:866`) answers 200 with empty `access_grants`.
  - **Cleanup, in this order.** Deleting a user deletes neither that user's models nor Skills nor grants (`routers/users.py:1064-1074`), and the user's token stops working with the account. As the user: delete B, then A (`POST /api/v1/models/model/delete` with `{"id"}`, answer `true`; A is unpublished by then, so its delete cannot answer 409), then S (`DELETE /api/v1/skills/id/{S}/delete`, answer `true`). As the administrator: delete the user, then L.
  - **The file proves its own cleanup.** Two runs cannot, since each run uses new ids. After the deletes the file asserts, as the administrator: `GET /api/v1/models/model?id=` answers 404 for A, B and L (`routers/models.py:632-635`); `GET /api/v1/skills/id/{S}` answers 404 (`routers/skills.py:263-266`); the user lookup answers 400, as in the existing file.
  - **Header of the file.** It states the precondition and the failed-run state, as the existing file does. Precondition: the role-`user` account in no group gets `workspace.models`, `workspace.skills`, `sharing.public_models` and `sharing.public_skills` from the exports of `scripts/dev-env.sh`; a `.run/data` created before them needs `make db-reset` once (CI starts from a fresh database). Failed run: a failed assertion stops the file, and that run's user, Skill, agents and public LLM row stay behind; the next run uses new ids and is unaffected.
  - **Red evidence.** The rules are already merged, so the file is shown able to fail by two local mutations of `utils/agent_publish.py`, each restored, none committed, with the backend restarted on each: the native-Skill check returns no finding, so the first create answers 200 and the `HTTP 400` assertion fails; `check_member_dependents` returns early, so the unpublish answers 200 and the `HTTP 409` assertion fails. The pull request shows the failing assertion of each run and `git status` clean afterwards. Rows a red run leaves behind are deleted by hand or with `make db-reset` before the two green runs.
- [ ] 10.2 Add "Agent publish rules" to the `make smoke` rows of the `AGENTS.md` Verification Matrix and the matching entry to `docs/agents/verification-matrix.md` with what a pass does not prove (knowledge, uploaded Skills, import and sync are covered by pytest only).
  - The `AGENTS.md` row has the surface "Agent publish rules" and the command `make smoke`, and sits next to the other `make smoke` rows. `AGENTS.md` has 28297 bytes and its longest line 303, so the row fits the header rule; the pull request shows both numbers after the change.
  - The detail entry follows the "Employee workspace permissions" row: the surface, what the file does, and the evidence with what a pass does not prove. `make doc-gate` checks only that the command is a Makefile target and that links resolve, so `npx prettier --check` on the two documents is run as well; if the new row makes prettier re-pad the table, the re-padding counts toward the diff gate and the group reports it.
  - Not changed: `AGENTS.md` § Critical Paths already names `make smoke` for `utils/agent_publish.py`, and the decision record's sentence "until the smoke check of the publish contract (#1074)" expires by its own wording.

Estimated diff: about 300 lines (the check file about 300, with 22 requests).

Verify with `make smoke` run twice in a row without a reset (both runs in the pull request), the two red runs above, `make doc-gate`, `npx prettier --check AGENTS.md docs/agents/verification-matrix.md`.

What a pass proves: the two refusal bodies as an HTTP client signed in as an ordinary user receives them, for a native Skill and a member, and that the file removes its rows. What it does not prove: the LLM, uploaded-Skill and knowledge rules, a refused member (the team in the file passes the member rule), import, sync, deleting a member and the interface. Pytest alone covers the rules and paths in that list; the browser groups cover the interface. The matrix entry says "pytest only" for them.

Risk packs:

- Public API — selected: the two refusal bodies as a client receives them. Covered by 10.1.
- Config / project setup — selected: a new smoke file, and a precondition on the harness database. Covered by `make smoke` locally and by the CI job "Runtime smoke" on a fresh database.
- Concurrency / shared state — selected: the check shares the harness database, and `hurl --test` runs the smoke files in parallel. Covered by ids built from the run's user id (the second run shows they do not collide) and by the 404 assertions after the deletes (which show the cleanup). No other smoke file counts models; a browser run that counts models (`e2e/workspace-tabs.e2e.ts`) must not share a stack with a smoke run in progress.
- Documentation — selected: the matrix row. Covered by `make doc-gate` and the prettier check.
- Error handling / partial outputs — not selected: a failed run leaves its rows behind, by design; the header says so.
- Every other pack — not selected: no production code.

Suggested fixture level: compact - one test file and two documentation rows.
Minimal mergeable slice: atomic - the matrix row may not exist without the check it names.

## 11. Access test without the bypass

Depends on: none.

- [ ] 11.1 Add a backend test at `get_filtered_models` and at `check_model_access` of `backend/open_webui/utils/models.py` (the function the chat entry calls) for an owner, a second employee, a third employee, an employee in a group and an administrator against: the owner's agent without grants on a public LLM (usable for the owner only; listed for the owner and for the administrator, absent for the three employees); a published agent on a public LLM; an agent granted to the second employee only (listed and usable for that one, absent for the third); an agent granted to the group; an LLM row with `user:*:read`; an LLM row without grants; an LLM without a row (listed for the administrator only; `check_model_access` refuses it for every caller, and the test asserts that `BYPASS_ADMIN_ACCESS_CONTROL` is on, which is why the chat entry never asks for an administrator); a published agent on a non-public LLM (listed for an employee, chat refused). For the administrator every case expects what the code does while `BYPASS_ADMIN_ACCESS_CONTROL` is on: `get_filtered_models` lists every model, and `check_model_access` applies the owner-or-grant rule as to anyone. The test asserts that `BYPASS_MODEL_ACCESS_CONTROL` is unset in its process, restores or deletes every row it writes, and changes no production code.
  - **File.** One new module, `backend/open_webui/test/utils/test_model_access_without_bypass.py`. It binds the `rows` fixture of `test_agent_publish.py` (users, groups with their members, model rows with grants, cleanup after a failure) as `test_models_member_dependents.py` binds fixtures; it does not copy it (duplicated test code counts toward the `make anti-drift` threshold) and adds no helper module.
  - **Listed.** `get_filtered_models(models, user)` is called with entries shaped as `get_all_models` builds them: `{'id', 'name', 'info': <the row's dump>}` for a model with a row, and an entry without `info` for the LLM without a row. The expected result is the set of ids returned, per caller, for the whole list at once (one call per caller over all the models of the table), so "absent" is asserted as well as "listed".
  - **Usable.** `check_model_access(user, model)` of `open_webui.utils.models` is called per caller and model; "usable" is no exception, "refused" is the `Exception('Model not found')` it raises. The function of the same name in `open_webui.utils.access_control` is a different one and is not pinned here.
  - **The table.** One table of model kind by caller with two expectations each (listed, usable), written out in the test so a reader sees the whole matrix: 10 kinds (the eight of the issue and the two added below), 5 callers (the owner O, the second employee, the third employee, the employee in the group, the administrator). Who owns what decides several cells, so it is fixed:
    - the administrator owns the two LLM rows: `P`, with `user:*:read`, and `Q`, without grants; the third LLM, `N`, has no row;
    - O owns the agents: `A` without grants, `B` published, `C` granted to the second employee, `D` granted to the group (the employee in the group is its only member), all four on `P`; and `F`, published, on `Q`.
    - Listed, for the four employees: `P`, `B` and `F` for everyone; `A` for O only; `C` for O and the second employee; `D` for O and the employee in the group; never `Q` or `N`. For the administrator: every kind.
    - Usable: `P` for everyone; `Q` for the administrator only (its owner); `N` for nobody; `A` for O only; `B` for everyone; `C` for O and the second employee; `D` for O and the employee in the group; `F` for the administrator only: every caller passes the direct check on the published `F`, and the chain check on `Q` refuses everyone but the owner of `Q`, O included. The administrator is refused `A`, `C` and `D`, which it neither owns nor is granted.
    - Two more kinds pin the rest of the chain check (`has_base_model_access`, `utils/access_control/__init__.py:322-342`), added after the code review: `G`, O's published agent on `N` (a base without a row), and `H`, O's published agent on `F` (two hops: `F` is public, `Q` behind it is not). Both are listed for everyone. `G` is usable for the administrator only: a base without a row lets only an administrator through. `H` is usable for the administrator only: the first hop passes for everyone and the second refuses everyone but the owner of `Q`.
  - **Rows.** Every row and grant is written through the model layer (`Models.insert_new_model`, `AccessGrants`), not through a write endpoint: the published agent on a non-public LLM is a state the endpoints refuse since group 2.
  - **The switches.** The test asserts that `BYPASS_MODEL_ACCESS_CONTROL` is not in the process environment, and the values the two functions read: `BYPASS_MODEL_ACCESS_CONTROL` is false and `BYPASS_ADMIN_ACCESS_CONTROL` is true in `open_webui.utils.models`, and the same two in `open_webui.main`, where the chat entry skips the check for an administrator (`main.py:1051`).
  - **Evidence that the pins hold something.** The test never goes red on its own, so the pull request shows five mutations of `backend/open_webui/utils/models.py` and two of `has_base_model_access` (a base without a row lets everyone through; the walk stops after the first hop), each restored: the list filter returns every model to an ordinary user; the list filter offers a model without a row to an ordinary user; `check_model_access` skips the direct owner-or-grant check (so another employee's private agent on a public LLM becomes usable); `check_model_access` skips the base-model chain; `check_model_access` lets an administrator through. Each turns the named cells red.
  - **Cleanup.** The test removes every user, group, model row and grant it writes, also after a failed assertion, and leaves the rows that were in the harness database before it untouched.

Estimated diff: about 200 lines.

Verify with the pytest module, `make lint-scoped`, `make anti-drift`. No production file changes, so `make coverage-gate` has nothing to measure; `make smoke` is not owed (no route, auth, socket or migration change).

Risk packs:

- Auth / permissions — selected: the test is the evidence that removing the bypass leaves private agents private. Covered by 11.1.
- Concurrency / shared state — selected: backend tests share `.run/data` with the development server. Covered by the cleanup of 11.1.
- Every other pack — not selected: no production code.

Suggested fixture level: compact - one test file that pins inherited behaviour.
Minimal mergeable slice: atomic - one test file.

## 12. `[ocu]` Overlay without the bypass

Depends on: none.

- [ ] 12.1 In the OCU repository, remove `BYPASS_MODEL_ACCESS_CONTROL` and its comment from `deploy/production-like-test/compose.webui.override.yml`, and change `tests/deploy/test_overlay_structure.py` to assert that the Open WebUI service's environment has no such entry. Rewrite the three places that describe the variable: `docs/INSTALL.md` (the sentence that says every provider model is visible to every user) and the two passages of `deploy/production-like-test/NETWORK-HARDENING.md`; each now says that an administrator makes each LLM public and points to `docs/agent-platform-permissions.md` of this repository. Delete or rewrite the comment above the removed assertion in the structure test ("Every provider model is visible to ordinary users without per-model rows (#590)"), which the variable search does not find. The upgrade step of `NETWORK-HARDENING.md` that says the variable is now live says instead that after the upgrade employees see no LLM until an administrator has made each one public, and that this admin step is part of the upgrade. Must preserve: every other environment assertion of `test_parsed_overrides_and_local_build_mount_dependencies` in the structure test, and `BYPASS_RETRIEVAL_ACCESS_CONTROL: "false"` of the overlay, which no test asserts. The pull request is in the OCU repository; this repository tracks it (#1059).

Estimated diff: about 40 lines.

Verify with the overlay structure test and `./tests/test-project-structure.sh` of the OCU repository. That repository names no check for these documents; the pull request says so.

Risk packs:

- Config / project setup — selected: a production overlay value. Covered by the structure test.
- Auth / permissions — selected: the variable switches access control off. Covered by the structure test and by group 11.
- Documentation — selected: three passages name the variable. Covered by a search of the OCU repository that finds the variable only in the structure test, shown in the pull request.
- Legacy compatibility — selected: an upgraded deployment shows employees no LLM until an administrator makes each one public. Covered by the rewritten upgrade step of `NETWORK-HARDENING.md`; the operator document is group 13.
- Every other pack — not selected: no file IO, schema, endpoint, concurrency, limit or dependency changes.

Suggested fixture level: expanded - a production configuration value that controls access.
Minimal mergeable slice: atomic - the structure test asserts the overlay, and the documentation would contradict the overlay if it stayed.

## 13. Operator document

Depends on: 1, 11, 12.

- [ ] 13.1 In `docs/agent-platform-permissions.md`, replace the section that says private agents are visible to every employee with what `specs/webui-agent-visibility` requires: no bypass; the manual step in the admin panel's model settings, repeated for every LLM added later; the two consequences of a missed LLM; that an agent published earlier on a non-public LLM is listed but refuses employees until the LLM is made public; that an agent published earlier that breaks another rule keeps working and is refused at its next save; the check with an ordinary user in no group.
  - **What "public" means for an LLM, in the operator's words.** The LLM has a row whose grants hold `user:*:read`. A provider model the administrator has never opened in the model settings has no row: it is offered to administrators only, an agent based on it cannot be published, and an agent granted to an employee on such a base is listed for that employee but refused at chat (pinned by the access test of group 11, kinds `N` and `G`). The document says this in the section on the manual step, with the labels the Chinese interface shows.
  - **The labels are read from the code.** Every button, menu and switch the document names is quoted as `src/lib/i18n/locales/zh-CN/translation.json` renders it for the administrator's model settings (`src/lib/components/admin/Settings/Models.svelte` and its components); the pull request lists each label with the key and the component line it comes from. A label that cannot be found is not invented: the pull request says so.
  - **Known limit of the switch.** The public switch of that page swallows a refusal (#1098). The document tells the operator how to confirm that the switch took effect (the check of item six), not to trust the switch's own state.
  - **Language and form.** The document is Chinese, like the rest of it; the section replaces the last section in place and keeps the document's heading style. The six items of the spec are each findable as a sentence; the pull request quotes each.
- [ ] 13.2 Add a decision record under `docs/decisions/implemented/feature/` for removing the bypass and choosing the manual step over an automatic grant and over a changed default. It partially supersedes `docs/decisions/implemented/architecture/2026-10-22-ocu-harness-computer-use-tool.md` (the visibility half); cross-link the two, and cross-link from `docs/decisions/implemented/feature/2026-12-09-agent-platform-default-permissions.md`, which mentions the bypass. No older record is rewritten.
  - The new record is English, follows `2026-12-10-agent-no-hidden-state.md`, and names in its frontmatter what it partially supersedes. The two older records each gain one line that links the new record next to the sentence it corrects (the title and the body of the older records stay as they are). Alternatives: an automatic grant of `user:*:read` to every LLM row; a changed default that offers a row-less LLM to everyone; keeping the bypass. Each with the reason the design gives (`design.md` § Decisions and § Non-Goals); a reason that is the author's own is marked "Own reasoning".

Estimated diff: about 120 lines.

Verify with `make doc-gate`, `make decisions-verify`.

Risk packs:

- Documentation — selected: the document is the deliverable. Covered by the six items of 13.1, each quoted in the pull request, and `make doc-gate`.
- Legacy compatibility — selected: an older record and an existing spec said the opposite. Covered by the cross-links of 13.2 and the `ocu-harness-computer-use-tool` delta of this change.
- Every other pack — not selected: Markdown only.

Suggested fixture level: none - documentation only.
Minimal mergeable slice: atomic - the decision record explains the step the document describes.

## 14. Browser fixtures and the first agent center spec

Depends on: none.

- [ ] 14.1 Add `e2e/agent-fixtures.ts`: a run prefix; making an LLM row public through access update; creating and deleting an agent with given `meta` and grants; the ordinary-user creation and sign-in, moved out of `e2e/workspace-tabs.e2e.ts`; and the one error collector, the existing `collectErrors`, moved here. The local collector of `e2e/workspace-tabs.e2e.ts` is deleted, and that spec imports both. In `workspace-tabs.e2e.ts`, replace the exact custom-model total by an assertion that its own two rows are listed and a poll until the tab count equals the total the API reports.
  - **The collector moves; it cannot be imported.** `e2e/ocu-skill-fixtures.ts:5` imports `e2e/ocu-fixtures.ts`, which throws at load without `OCU_E2E_CONTEXT` (`ocu-fixtures.ts:31-32`), so that module cannot load in the baseline run. `collectErrors` (`ocu-skill-fixtures.ts:22-42`) moves unchanged in behaviour into `e2e/agent-fixtures.ts` and is deleted from `ocu-skill-fixtures.ts`, with no re-export. Its three importers are repointed: `e2e/ocu-selector-kinds.e2e.ts`, `e2e/ocu-skill-display-name.e2e.ts`, `e2e/ocu-skills.e2e.ts`. `agent-fixtures.ts` loads in both runs: it may import `e2e/ocu-auth.ts` (no top-level side effect), never `ocu-fixtures.ts` or `ocu-skill-fixtures.ts`.
  - **The collector's use.** `collectErrors(page, rejectedPath)` returns a check that takes the number of expected rejections. The second parameter becomes optional: a spec that provokes no refusal passes none and ends with `check(0)`, which fails on any console error or page error. `workspace-tabs` has one collector per page (the administrator's and the member's). For that spec the shared collector is as strict as the local one, which ignored nothing.
  - **The run prefix is a function called per test**, not a module constant: Playwright reuses a worker across files, and a module is evaluated once per worker. Form: `e2e-<spec tag>-<time>-<random hex>`, characters `[a-z0-9-]` only. Every id, name, LLM id and user address of a test is derived from it, and an agent's name starts with it, because the list's search does not match the id. The search is `ilike('%q%')` on the model's name, its `base_model_id` and the author's name, address and username (`models/models.py:362-369`), so `_` and `%` are wildcards and stay out of the prefix; the prefix is also no substring of the seeded administrator's name or address (`scripts/seed.sh:35-37`), or the search would return every row of the administrator.
  - **Routes of the helpers.** The wildcard grant is `{"principal_type":"user","principal_id":"*","permission":"read"}`.
    - Public LLM: as the administrator, `POST /api/v1/models/model/access/update` with `{id, name, access_grants: [the wildcard grant]}`; for an id without a row it inserts a row without `base_model_id` (`routers/models.py:873-893`). That row is not in the workspace list (`models/models.py:357`) and does not change the tab count.
    - Create agent: `POST /api/v1/models/create` with `id`, `name`, `base_model_id`, `meta`, `params` and optional `access_grants`. Without `base_model_id` the row is not listed. With the wildcard grant the publish rules run, so the LLM row is made public before a published agent is created.
    - Delete: `POST /api/v1/models/model/delete` with `{id}`. A missing row answers 401 (`routers/models.py:941-946`), and so do a caller who may not write the row and a failed sign-in. The cleanup helper therefore accepts 401 only for the ids a spec names as already deleted through the page; every other id must answer 200. A spec therefore passes only the rows it has created so far: a row it never created would answer 401 and hide the failure that stopped the spec. The fixture agents are in no team, so the dependents check cannot answer 409.
    - Cleanup order: agents, then the LLM row (the same delete route), then the user (`DELETE /api/v1/users/{id}`); deleting a user deletes none of its rows.
    - Administrator: `test` and `openAuthenticatedPage` of `e2e/ocu-auth.ts` (worker-scoped storage state). Helpers take the token from the page (`ocu-auth.ts:51-53`) and never sign the administrator in again; sign-in is limited to 15 per 180 s per address (`routers/auths.py:91`, `:817`).
    - Ordinary user: the administrator calls `POST /api/v1/auths/add`, the user signs in through `POST /api/v1/auths/signin`, and the token is set with `addInitScript`, as `workspace-tabs.e2e.ts:96-108` does today. The helper closes the context it opened when the sign-in fails.
  - **Every helper has a caller in this pull request.** Knip does not see `e2e/`, so an unused export here is caught by review only. The public-LLM helper is called by 14.2, which creates one of its two agents published.
  - **workspace-tabs: both exact totals go.** The spec holds two today: `expect(await customModelTotal(api, headers)).toBe(before + 2)` (`workspace-tabs.e2e.ts:73`, an exact total at the API that races in the same way) and the tab assertion (`:83`). Both are deleted; `customModelTotal` (`:39-43`) becomes the poll's API read or is deleted.
  - **workspace-tabs: its own rows.** Both models are created through the agent helper as `<prefix>-a` and `<prefix>-b`, unpublished. "Listed" means: on `/workspace/models`, search by the prefix and expect exactly those two rows.
  - **workspace-tabs: the tab count.** "The total the API reports" is `.total` of the administrator's `GET /api/v1/models/list?page=1`, the request the workspace layout itself makes (`src/routes/(app)/workspace/+layout.svelte:66-69`). The tab count is a snapshot: the layout loads it on navigation only (`:39-41`, `:58-86`), and the list page overwrites it with its own, possibly filtered, total (`workspace/Models.svelte:166-169`). So each attempt of the poll navigates to an unfiltered workspace page again (for example `/workspace/skills`), reads the API total, and compares the tab's text with it in the form `formatNumber` gives (`src/lib/utils/index.ts:38-42`). Inside an attempt the comparison is a short web-first `toHaveText`, not one read of the text: the store keeps its previous value until the layout's request resolves (`+layout.svelte:80`), and right after the prefix search that value is the filtered 2. A poll that only reads the API again never converges after a concurrent create. This comparison is the one place where a spec counts without narrowing by its prefix; `design.md` § Agent center allows it.
- [ ] 14.2 Add `e2e/agent-center.e2e.ts` to the baseline walk as a characterisation of what stays: as the administrator, two agents created through the fixtures are found by searching the run prefix on `/workspace/models`, each can be opened for editing, and one can be deleted; the spec ends with no console or page error. Screenshot under `.run/ui-evidence/`.
  - **Rows.** One agent unpublished, one published on the run's public LLM row (the public-LLM helper first). Locale zh-CN, set as `workspace-tabs.e2e.ts:54-57` does. `test.setTimeout(120_000)`, as that spec has: the edit route compiles cold in a CI shard.
  - **Precondition, checked first.** The agents' LLM is served by no provider in the baseline run. If opening the editor for such an agent logs a console error (`ModelEditor.svelte:377-392` fetches on mount), the group stops and reports instead of allowing the error.
  - **Search.** The input has the accessible name 搜索模型 and a 300 ms debounce (`workspace/Models.svelte:519-531`). The spec waits for exactly its two rows, `[id="model-item-<id>"]` (`:698`). The list holds 30 rows a page, newest update first, so the spec searches before it counts.
  - **The search helper waits for the first list before it types.** The page applies list responses in the order they arrive, with no sequence number (`Models.svelte:150-169`), and it requests the unfiltered list as soon as it has loaded (`:120-128`). An unfiltered answer that arrives after the filtered one puts every row back, and nothing corrects it. So the helper waits until the unfiltered list has landed (the `#model-list` element is visible, `:655`; the spec's own rows exist, so the list is not empty), and only then fills the search box.
  - **The search is shown to narrow.** On a fresh database the two fixture agents can be the only rows, so "exactly two rows under the prefix" also holds for a list that ignores the query. The spec therefore searches once more by the full name of one agent, still under the prefix, and expects exactly that row. `workspace-tabs` needs no such step: its search only shows that its rows exist.
  - **Edit.** The menu trigger is the first `button` of the row and has no accessible name (`Models/ModelMenu.svelte:55-63`); the menu is rendered apart from the row as `role="menu"` with the items 编辑 and 删除 (`:71-74`, `:199-202`). The name is a link to a chat and is not clicked (`Models.svelte:736-741`). "Opened for editing" asserts the address `/workspace/models/edit?id=<encoded id>` and that the name input (placeholder 模型名称, `ModelEditor.svelte:679-684`) holds the agent's name: the address alone proves nothing, because the edit page sends a missing or unwritable row back to the list (`edit/+page.svelte:18-35`).
  - **Delete.** The menu item 删除, then the dialog (`role="dialog"`, accessible name 确认要继续吗？) and its button 确认 (`common/ConfirmDialog.svelte:20`, `:123-125`). Then: the row is gone, `GET /api/v1/models/model?id=` answers 404 (`routers/models.py:632-635`), and the other agent is still listed. The Shift quick delete is not used: it asks nothing, and group 16 removes it.
  - **Who keeps this spec green.** A later group that renames or moves one of these controls updates `agent-center.e2e.ts` in its own pull request: group 18 (the search wording), 21 (rows become cards), 22 (the controls move into the card), 28 (the editor's name placeholder; an OCU-run group whose change also needs `make verify-ui` for this spec) and 30 (the menu is removed). Groups 15, 16 and 17 touch none of these selectors.
- [ ] 14.3 Add "Agent center" to the `make verify-ui` row of the `AGENTS.md` Verification Matrix and the matching entry to `docs/agents/verification-matrix.md`, and correct that file's "Workspace tabs" entry, which still describes the exact total that 14.1 replaces.
  - The `AGENTS.md` row grows from 101 to 115 bytes and the file from 28336 to 28350 bytes; the longest line stays 303 bytes. The limits are 32768 and 307; the pull request shows both numbers.
  - In the "Workspace tabs" entry the phrase "智能体 = before + 2" is what changes: the entry says that the spec's two rows are listed and that the tab equals the API total. The new and the changed cells fit the table's column widths (164 and 183 display columns; a CJK character counts as two), or prettier re-pads every row; a re-padding counts toward the diff gate and is reported.

Estimated diff: about 300 lines.

Verify with:

- `make verify-ui` twice in a row on the same `.run/data`, with no reset in between. Both runs are in the pull request. The run includes the OCU run (`Makefile:192`), which covers the three OCU specs whose import changes. CI's three shards start from fresh databases and split the spec files, so they may never run the two specs at the same time; the local runs, with Playwright's default workers, do.
- Four red runs, local and uncommitted, each with its failing assertion in the pull request: a search by a prefix that matches nothing fails the two-row expectation; the delete assertion aimed at the surviving agent fails; the tab poll against the API total plus one times out; the one-agent search with the prefix as its query (a list that does not narrow) fails the one-row expectation.
- `make lint-scoped` (it applies to `e2e/`), `make fmt-check`, `make anti-drift` (jscpd scans `e2e/*.ts`), `make doc-gate`. `make typecheck` does not cover `e2e/` (its configuration does not include `e2e/`), and `make coverage-gate` covers `src/` only; neither is evidence here, and the pull request says so.

Risk packs:

- Concurrency / shared state — selected: baseline specs run in parallel on one database. Covered by the per-test run prefix, the changed assertion of 14.1 and the second local run.
- Legacy compatibility — selected: `workspace-tabs.e2e.ts` keeps proving the tab count, and three OCU specs keep their collector under a new import. Covered by 14.1, the third red run and the OCU run inside `make verify-ui`.
- Config / project setup — selected: a spec joins the baseline walk, and a module must load in both runs. Covered by `make verify-ui`.
- Documentation — selected: the matrix row. Covered by `make doc-gate` and `make fmt-check`.
- Every other pack — not selected: no production code.

Suggested fixture level: compact - test files and two documentation rows.
Minimal mergeable slice: atomic - the fixtures need a spec that uses them, and the matrix row needs the spec it names.

## 15. Agent center: remove the toolbar functions

Depends on: 14.

- [ ] 15.1 Extend the spec: none of these is present on the page: the import control, the export control, the actions menu with enable all, disable all, show all and hide all, the tag filter, the sortable column headers, the community discovery link.
  - **What can be asserted.** A menu's items are not in the document while the menu is closed (`common/Dropdown.svelte:343`), so the spec asserts the triggers and elements that are always rendered. Each is an `expect.soft`, placed after the first `expectListed` and before the editor is opened, so that one run shows every failure:
    - no button named 操作 (exact): the actions menu;
    - no button named 打开创建菜单, and the button 创建 is visible: import and export are entries of the layout's split create button (`common/SplitCreateButton.svelte:51-77`), which becomes a single button when one action is left;
    - no `#models-import-input`: the hidden file input of the import;
    - inside `#model-list`, no button named 标题 and none named 更新于 (exact): the sortable headers;
    - no `a[href="https://openwebui.com/models"]`: the community link;
    - no button named 标签 (exact), and the list page sends no request to `/api/v1/models/tags`: the tag filter. The filter renders only when a tag exists (`workspace/Models.svelte:574`), after a second request that follows the list (`:172`), so one of the two existing fixture agents is created with `meta: { tags: [{ name: '<prefix>-tag' }] }` (no third agent: it would change every id list of `expectListed` and the final count). The requests whose path is `/api/v1/models/tags` are collected with `page.on('request')`, registered before `page.goto('/workspace/models')`, and the collection is asserted empty before the first row menu is opened: the editor requests tags too (`Models/ModelEditor.svelte:198`).
  - **Red first.** The extended spec is run once against the unchanged page, and the pull request shows that every one of these soft assertions failed in that run.
  - **Order, a characterisation.** The spec also asserts that the list request carries `order_by=updated_at` and `direction=desc`. It registers `page.waitForRequest` for a `/api/v1/models/list` request whose `query` is the run prefix, immediately before the first `expectListed`, and asserts the two parameters on it. The layout's count request (`workspace/+layout.svelte:68`) carries no order and is not matched. This is green before and after.
  - **Size.** The spec changes by at most 40 lines, added plus removed; see the diff budget below. The absence checks fit as one array of locators and one loop of `expect.soft(…).toHaveCount(0)`.
- [ ] 15.2 Remove those controls, their handlers and state from `workspace/Models.svelte`. The list keeps its current default order. Delete every client in `src/lib/apis/models/index.ts` that loses its last caller, and run `npm run i18n:parse`.
  - **The order stays in the request.** `getModelList` (`Models.svelte:153-160`) passes `null` for the tag and the literals `'updated_at'` and `'desc'`. They are not dropped: the server sorts only when `order_by` is given (`backend/open_webui/models/models.py:397-414`) and falls back to `created_at desc` only for an empty filter (`:416-417`), which a query or a non-administrator never has (`routers/models.py:171-175`). The signature of `getModelItems` is unchanged; the workspace layout calls it by position (`src/routes/(app)/workspace/+layout.svelte:68`).
  - **What goes, beyond the controls 15.1 names.** The hidden `#models-import-input` with its `FileReader` handler (`:454-511`) and `importFiles`/`modelsImportInputElement` (`:69-70`); the `models-import` and `models-export` entries of `workspaceActions` (`:102-115`; `models-new` stays); the tags request (`:171-175`) with `tags` and `selectedTag` (`:81-82`); `sortKey`, `sortDirection`, `setSortKey` (`:86-87`, `:130-137`) and their conditions in the reactive block (`:122`, `:124-125`); `fetchAllWorkspaceModels` and the four bulk handlers (`:307-397`); `downloadModels` (`:281-287`); the whole header row (`:656-690`), labels included, since cards replace the rows later; `tagsContainerElement` (`:71`, `:553`); the community block (`:929-935`).
  - **No client and no file is deleted.** Every client the removed code called keeps a caller: `getModelTags` (`Models/ModelEditor.svelte`), `createNewModel` (the create page and the administrator's settings), `updateModelById` and `toggleModelById` (this page and others). The page only loses its imports of `createNewModel` and `getModelTags`. `TagSelector`, `CommunityDiscover`, `Dropdown`, `DropdownMenu` and the icons keep other importers. `src/lib/apis/models/index.ts` is not touched.
  - **Names shared with groups 16 and 17 stay until their last use goes** (the Last-caller rule: whichever group merges second removes the import): `fileSaver`/`saveAs` (`:7-8`; group 17 removes `exportModelHandler`), `Eye`/`EyeSlash` (`:54-55`; group 16 removes the quick hide), `getModelById` (`:30`, with `getFullModel`).
  - **Kept.** `hideModelHandler` and `updateModelById` (until group 30); `toggleModelById` and the row's enable switch; `tick`; the wrapper with `ViewSelector`, `viewOption` and `localStorage.workspaceViewOption` (`:551-563`, group 18 owns them); the `#model-list` element (`:655`), which the browser fixtures wait for. Unused names that were unused before and are not part of the toolbar stay as they are: `Sortable`, `mobile`, `groupIds`/`getGroups`.
  - **i18n.** `npm run i18n:parse` is run on the untouched branch first; its diff must be empty, otherwise the group stops and reports the drift. After the removal the expected locale diff is two keys deleted from every `translation.json`: `Discover a model` and `Discover, download, and explore model presets`. Every other key of the removed controls keeps a use elsewhere (the prompts and Skills pages, the archived chats, the administrator's settings). The pull request shows `git diff --stat src/lib/i18n/`.
  - **Type-check ceiling.** When `make typecheck` reports a lower count, `baseline.counts.typecheck_errors` in `constraints.yaml` is lowered to it in this pull request, as (#1039) did.

Estimated diff: about 385 lines: the page about 340 (331 removed), the spec at most 40, `constraints.yaml` 2. The gate is 400; a group that finds itself above it stops and reports. The "Agent center" row of the Verification Matrix is not changed by this group: it stays true, and its cell is at the column width.

Verify with:

- the red run of 15.1 against the unchanged page;
- `make verify-ui` (the whole run, exit code and the lines of `agent-center` and `workspace-tabs`), with a screenshot of the page after the change under `.run/ui-evidence/`;
- `wc -l src/lib/components/workspace/Models.svelte` before and after (940, then about 612), and the page's finding count of `make lint-scoped` before and after;
- `make typecheck`, `make lint-scoped`, `make anti-drift`, `make fmt-check`;
- `make test-frontend` as a regression run only: no Vitest file covers this page or `apis/models`. `make coverage-gate` does not apply to an inherited page.

Not proven by this group: pagination, and that the single 创建 button still opens the create page (the spec asserts only that it is visible).

Risk packs:

- Legacy compatibility — selected: the list, search, pagination, the order and the entry menu must still work. Covered by the characterisation of group 14, the order assertion of 15.1 and the rest of the baseline walk.
- Config / project setup — selected: `npm run i18n:parse` rewrites the locales, and the type-check ceiling moves. Covered by the expected two-key locale diff and `make typecheck`.
- Public API, Auth, File IO, Schema, Concurrency, Error handling, Release — not selected: controls are removed; no endpoint, permission or data changes. Import and export stay reachable through the API (`routers/models.py:337`, `:369`).

Suggested fixture level: compact - controls removed from one page.
Minimal mergeable slice: atomic - deletion only; each control's removal is proven by the same absence assertion and gives the user nothing on its own, and the page is not deployed between work packages.

## 16. Agent center: remove the Shift-key quick mode

Depends on: 14.

- [ ] 16.1 Extend the spec: with the Shift key held, an entry shows no hide control and no quick delete. Then remove the Shift-key listeners, the `shiftKey` state, and the quick hide and quick delete buttons from `workspace/Models.svelte`, and run `npm run i18n:parse`. The hide handler stays: the entry menu still calls it until group 30.
  - **What goes** (`workspace/Models.svelte`, 605 lines before this group). `let shiftKey = false;` (`:57`). The listener block at the end of `onMount` (`:253-278`): `onKeyDown`, `onKeyUp`, `onBlur`, the three `window.addEventListener` calls and the returned cleanup. The callback is `async`, so Svelte never called that cleanup and the three listeners leaked on every visit; the removal ends that. The file has no `onDestroy`; `onMount` then ends with `await tick(); loaded = true;`. In the markup, `{#if shiftKey && model.write_access}` with its whole branch (`:472-506`): the quick hide button (accessible name 显示 or 隐藏, calls `hideModelHandler` directly) and the quick delete button (accessible name 删除, calls `deleteModelHandler` directly, with no confirmation), and the matching `{/if}` (`:575`). The `{:else}` content (`:507-574`) becomes unconditional and is kept as it is, only dedented: the wrapper, `ModelMenu` with its trigger, and the enable switch under its own `{#if model.write_access}`.
  - **Imports and handlers.** `Eye`, `EyeSlash` and `GarbageBin` lose their last use and are removed here (`Models/ModelMenu.svelte` has its own imports). `Tooltip` stays. `hideModelHandler` and `updateModelById` stay, because the menu calls the handler until group 30. `deleteModelHandler` stays, because the confirmation dialog calls it. No API client loses a caller. The names group 17 owns are untouched: `fileSaver`/`saveAs`, `getModelById`/`getFullModel`, and the clone, share, export, pin and copy-link handlers.
  - **The spec.** In `e2e/agent-center.e2e.ts`, after the toolbar absence loop and before the one-agent search, while both rows are listed: `page.keyboard.down('Shift')` inside `try { … } finally { await page.keyboard.up('Shift'); }`. Nothing is clicked while Shift is held: on the unchanged page the row's first button is then the quick hide, and the quick delete skips the dialog.
    - Positive check first, for each of the two rows: the menu trigger is still there, `row.locator('[aria-haspopup="true"] button')` has count 1 (`common/Dropdown.svelte:333-337` wraps the trigger of `Models/ModelMenu.svelte:55-62`). On the unchanged page this waits its 5 s and fails, which also gives the re-render time to land; an immediate absence check could otherwise pass before the re-render.
    - Then, for each row, absent: `row.locator('button[aria-label="隐藏"]')` and `row.locator('button[aria-label="删除"]')`. Every locator is scoped to the row: the row itself has the role of a button (`:372`), and other parts of the layout have Shift modes of their own.
    - Each is an `expect.soft` with a 5 s bound, as in group 15. The 显示 variant is not exercised: no fixture row is hidden.
    - The listener is on `window` and is registered right after the page has loaded, so it is live once `#model-list` is visible; a Shift keydown in the focused search box reaches it and changes no input.
  - **Red first.** The extended spec is run once against the unchanged page. The pull request shows the three soft failures of each row: the trigger, 隐藏 and 删除.
  - **i18n.** No key loses its last use (`Show`, `Hide` and `Delete` are used elsewhere). `npm run i18n:parse` is run on the untouched branch first and after the removal; both diffs are expected to be empty, and the pull request carries no locale change. A non-empty diff stops the group.
  - **Type-check ceiling.** When `make typecheck` reports a count below 7712, `baseline.counts.typecheck_errors` in `constraints.yaml` is lowered to it in this pull request.
  - **Only the agent list loses its quick mode.** The prompts, Skills and tools pages and the administrator's pages keep theirs.

Estimated diff: about 90 lines as CI counts them (`git diff --ignore-all-space`): about 67 removed from the page, 15 to 20 added to the spec, 2 in `constraints.yaml`. The dedented block of about 68 lines shows in a plain `git diff --numstat` and is not counted by the gate.

Verify with:

- the red run against the unchanged page;
- `make verify-ui` (exit code, the lines of `agent-center` and `workspace-tabs`);
- `wc -l src/lib/components/workspace/Models.svelte` before and after (605, then about 538), and the page's finding count of `make lint-scoped` before and after (4, expected to stay 4);
- `make typecheck`, `make lint-scoped`, `make anti-drift`, `make fmt-check`.

Risk packs:

- Legacy compatibility — selected: delete through the entry's menu and the dialog still works, and the menu trigger and the enable switch are still there for a row the caller may write. The menu trigger is covered by the positive check above and delete by the characterisation of group 14; the enable switch is covered only by the kept block being equal byte for byte, not by a browser assertion.
- Config / project setup — selected when the type-check ceiling moves. Covered by `make typecheck`.
- Every other pack — not selected.

Suggested fixture level: compact - controls removed from one page.
Minimal mergeable slice: atomic - the quick buttons exist only under the Shift state; removing one without the other leaves dead state. The hide handler is not part of this group.

## 17. Agent center: trim the entry menu

Depends on: 14.

- [ ] 17.1 Extend the spec: the entry menu offers none of clone, export, share, pin and copy link; edit and delete still work from it.
  - **Where the checks run.** Inside the menu that the first edit step opens, before 编辑 is clicked: `chooseFromMenu` of `e2e/agent-center.e2e.ts` is split into opening the menu and choosing an item. The menu is not opened separately first, because a second click on the trigger closes it (`Models/ModelMenu.svelte:57-60`).
  - **Anchor first.** `page.getByRole('menu').getByRole('button', { name: '编辑', exact: true })` has count 1; on a menu that never opened, the absence checks would pass for nothing.
  - **Absence checks**, each `expect.soft(…).toHaveCount(0, { timeout: 5_000 })` on `page.getByRole('menu').getByRole('button', { name, exact: true })`: 复制 (clone), 导出 (export), 分享 (share), 保留在侧边栏 (pin) and 复制链接 (copy link). `exact` keeps 复制 and 复制链接 apart.
  - **Red first.** On the unchanged page all five render for the seeded administrator on his own agent: pin and copy link have no condition, clone needs write access, export the administrator role, share `enable_community_sharing` (on by default, `config.py:2110`). The red run shows five soft failures from the one opened menu. Four failures with share missing mean the local `.run/data` has community sharing off: stop and report.
  - **A row the caller may not write has no menu.** One more case, as an ordinary user created with the helpers of group 14: the published fixture agent is listed for that user under the run prefix, and its row has no menu trigger (`[aria-haspopup="true"] button`, count 0). Red on the unchanged page, where a reader's menu offers pin and copy link. The case runs inside the same test (its signature gains `browser`) while the published agent still exists: `addMember(api, prefix)`, with the id put into the rows that `cleanUp` deletes; `openMemberContext(browser, member)`, and before the member's first page `context.addInitScript(() => localStorage.setItem('locale', 'zh-CN'))`, because `expectListed` uses the Chinese name of the search box and the helper sets only the token; `collectErrors(memberPage)`; `memberPage.goto('/workspace/models')`; `expectListed(memberPage, prefix, [published.id])` as the anchor (the draft is not listed for the member); the trigger at count 0; the member's `check(0)`; the context closed in a `finally`, as `workspace-tabs.e2e.ts:100-112` does.
  - **Proven by reading only.** The pinned variant 从侧边栏隐藏 (no fixture row is pinned). The hide item is not asserted: the end state forbids it and group 30 removes it.
- [ ] 17.2 Remove those five items from `workspace/Models/ModelMenu.svelte` and their handlers and props from `workspace/Models.svelte`, delete the clients that lose their last caller, and run `npm run i18n:parse`. The menu keeps edit, hide or show, and delete.
  - **`ModelMenu.svelte`** (207 lines, then about 132). Go: the imports `Share`, `DocumentDuplicate`, `Download`, `Pin`, `PinSlash`, `Link` (`:10-19`) and the whole store import (`:18`: `config` is used only by share, `currentUser` only by export, `pinnedModels` only by pin, `settings` by nothing); the props `shareHandler`, `cloneHandler`, `exportHandler`, `copyLinkHandler` (`:27-30`) and `pinModelHandler` (`:33`); the markup `:130-193` (pin, clone, the first divider, copy link, export, share). The first divider (`:160-162`) goes with them: it would otherwise sit directly above the divider before delete. Result for a writer: 编辑, 隐藏模型 or 显示模型, one divider, 删除. Kept as they are: the unused `Tags`, `ArchiveBox`, `ArrowUpCircle` and the prop `user`.
  - **`Models.svelte`** (538 lines, then about 453). Go: the imports `fileSaver`/`saveAs`, `pinnedModels`, `getModelById`, `updateUserSettings`, and `copyToClipboard` out of its import line (`capitalizeFirstLetter` stays); the handlers `getFullModel`, `cloneModelHandler`, `shareModelHandler`, `copyLinkHandler`, `exportModelHandler`, `pinModelHandler` (`:143-237`, apart from `hideModelHandler` between them); the props `shareHandler`, `cloneHandler`, `exportHandler`, `pinModelHandler`, `copyLinkHandler` of `<ModelMenu>` (`:449-466`, apart from `hideHandler`). `getFullModel` is deleted here: group 15 merged first. Kept: `toast`, `goto`, `config`, `settings`, `user`, `hideModelHandler` and `updateModelById` (until group 30), `deleteModelHandler`, `toggleModelById`, the switch, the row click and the name link. Unused before and kept: `Sortable`, `mobile`, `groupIds`/`getGroups`.
  - **The menu is rendered only for a row the caller may write.** After the removal every item left is under `writeAccess`, so a reader's trigger would open an empty menu. The existing `{#if model.write_access}` around the enable switch moves up to wrap `<ModelMenu>` and the switch together. This matches the requirement that edit, delete and enable are for callers who may write.
  - **No client, store, utility or component loses its last user.** `getModelById`, `updateUserSettings`, `copyToClipboard`, `file-saver`, `pinnedModels` and the six icons all keep other importers. `src/lib/apis/models/index.ts` is not touched. The administrator's `getFullModel` is a separate function and stays.
  - **The licence marker goes with the share handler.** `shareModelHandler` holds the upstream comment "LICENSE covers this Open WebUI Community wordmark…" (`:157-159`). The owner decided on 2026-12-11 that the share item and the discovery block removed by group 15 both go; `docs/decisions/implemented/process/2026-12-11-agent-list-community-surfaces-removed.md` records the decision and its basis. The pull request names the marker.
  - **i18n.** Every key of the removed code keeps another use (`Clone`, `Export`, `Share`, `Keep in Sidebar`, `Hide from Sidebar`, `Copy Link`, `Redirecting you to Open WebUI Community`, `Copied link to clipboard`, `Failed to copy link`). `npm run i18n:parse` is run on the untouched branch first and after the removal; both diffs are expected to be empty. A non-empty diff stops the group.
  - **Type-check ceiling.** When `make typecheck` reports a count below 7703, `baseline.counts.typecheck_errors` in `constraints.yaml` is lowered to it in this pull request.
  - **What the removal means for a user, named in the pull request.** Clone: the create page's prefill keeps a writer, the administrator's clone. Pin: unpinning stays possible from the sidebar and the chat selector. Copy link: stays in the chat selector. Export and share: no replacement in the interface. `workspace.models_export` loses its last reader in the interface and then gates only `GET /api/v1/models/export`.

Estimated diff: about 215 lines as CI counts them (`git diff --ignore-all-space`): about 77 in `ModelMenu.svelte`, about 89 in `Models.svelte`, about 35 in the spec, 2 in `constraints.yaml`; the decision record is a new file of about 35 lines on top.

Verify with:

- the red run against the unchanged page and menu (five soft failures in the menu, one for the reader's row);
- `make verify-ui` (exit code, the lines of `agent-center` and `workspace-tabs`);
- `wc -l` of both files before and after, and each file's finding count of the lint before and after (`Models.svelte` 4, expected 4 or fewer; `ModelMenu.svelte` enters the change scope with its own count as the baseline and may only fall);
- `make typecheck`, `make lint-scoped`, `make anti-drift`, `make fmt-check`, `make decisions-verify`, `make doc-gate`;
- `make test-frontend` as a regression run only: no Vitest file covers these files.

Risk packs:

- Legacy compatibility — selected: edit and delete must still work, and a reader's row must not offer an empty menu. Covered by 17.1 and the characterisation of group 14.
- Config / project setup — selected: `npm run i18n:parse` and the type-check ceiling. Covered by the expected empty locale diff and `make typecheck`.
- Documentation — selected: the decision record on the community surfaces. Covered by `make decisions-verify`.
- Auth / permissions — not selected: no endpoint and no permission check changes; one permission toggle loses its last effect in the interface, which the pull request names.
- Every other pack — not selected.

Suggested fixture level: compact - items removed from one menu component and their handlers from one page.
Minimal mergeable slice: atomic - the five items are removed under one absence assertion, and each gives the user nothing on its own.

## 18. Agent center: tabs, title and wording

Depends on: 14, 15, 30.

- [ ] 18.1 Extend the spec with an ordinary user and a pagination case. Two new tests in `e2e/agent-center.e2e.ts`, each with its own run prefix and its own cleanup; the first test of the file stays.
  - **Fixtures first** (`e2e/agent-fixtures.ts`): `createAgent` gains an optional list of grants beside the wildcard (the granted agent carries `{ principal_type: 'user', principal_id: <member id>, permission: 'read' }`; an administrator's grants are stored as sent, and a grant to one user does not run the publish rules); `addMember` gains an optional name; the search box gets one exported locator, used by `expectListed` and by the specs. In 18.1 that locator still names 搜索模型, so that the red run reaches the page; 18.2 changes it to 搜索智能体.
  - **Rows of the member test**, under the run prefix: a public LLM row; the administrator's published agent, unpublished agent and an agent granted to the member; the member's own agent, created through the member's API before the arrival (role `user` may create because the harness sets `USER_PERMISSIONS_WORKSPACE_MODELS_ACCESS=true`). The order is fixed, because `admin(page)` reads the token from a page loaded at the app's origin: `memberPage.goto('/workspace/skills')`; `createAgent(await admin(memberPage), own)`; register the request listener; `memberPage.goto('/workspace/models')`, which is the arrival. The member is named `<prefix>-author`, which no agent name or id contains. The administrator's cleanup deletes all four agents, the LLM row and the member.
  - **The member's context** sets, before its first page, the zh-CN locale and `localStorage.workspaceViewOption = 'created'`, the value the old selector stored. The request listener records the page's own list requests, those with `order_by=updated_at`; the Workspace layout also requests the list for its tab count, first and without `view_option`, and is left out.
  - **Arrival, soft checks with a 5 s bound, in this order:** the title matches `^智能体中心 / `; the search box named 搜索智能体 exists; `getByRole('tab', { name: '全部', exact: true })` has `aria-selected="true"`; `getByRole('tab', { name: '我的', exact: true })` exists; the page's first list request carries no `view_option`.
  - **The text scan**, soft: the `innerText` of `#workspace-container`, the `placeholder`, `aria-label` and `title` attributes inside it, and `document.title`, joined, with 大模型 removed, hold no 模型. It runs three times: on arrival without `#model-list` (unfiltered, the list holds rows of other specs, whose names this spec does not own), in the empty state, and whole after the list of three. Tooltips render only on hover; their keys are covered by the key table of 18.2, not by the scan.
  - **The empty state:** once the page's first list response has landed (a late unfiltered answer would replace a search result, #1122), a search for `<prefix>-none` through the exported locator, waited for by its response, shows 未找到智能体 (soft) and no row; then the scan again. The search is then cleared with the button 清空搜索内容, because the empty state has no `#model-list` and `expectListed` waits for it.
  - **全部 lists three** (hard, through `expectListed` by the prefix): the published agent, the granted agent and the member's own; the administrator's unpublished agent is not listed. Then the whole scan.
  - **Author search:** the query `<prefix>-author` lists the member's own agent only (the list endpoint matches the owner's name).
  - **我的:** a click selects it (`aria-selected="true"`, and 全部 `"false"`); the list request that follows carries `view_option=created`; searched by the prefix, the list holds the member's own agent only. A click on 全部 sends a request without `view_option` again.
  - **The delete dialog:** the member opens 删除 on the own agent; the `innerText` of `getByRole('dialog')` holds no 模型; the member cancels and the row stays.
  - **Arrival through the Workspace tab:** from `/workspace/skills` a click on `a[data-workspace-tab="models"]` lands on `/workspace/models` with 全部 selected.
  - **The member's page ends with no console or page error.**
  - **Pagination test** (the administrator; a characterisation, green on the unchanged page): 31 unpublished agents on the base id `<prefix>-base`, created concurrently, no LLM row needed. Once `#model-list` is visible, searched by the prefix, `[id^="model-item-"]` has count 30; a click on `getByRole('button', { name: 'Page 2' })` (the pagination component's own English label) is followed by a request with `page=2` and one row, whose id is one of the 31 and was not on page 1. Which id lands where is not asserted: `updated_at` has a resolution of one second and the sort has no tiebreak.
  - **Red first.** One run of the two new tests against the unchanged page, with the fixtures of 18.1. The pagination test passes. The member test shows eight soft failures and then one hard failure: the title (received 模型 / …), the search box 搜索智能体 (0 for 1), the 全部 tab selected (0), the 我的 tab (0), the page's first list request (`view_option` received `created`), the scan on arrival (模型 in the placeholder, the label and the title), 未找到智能体 (the page says 未找到任何模型), the scan in the empty state; then the hard failure of the list of three (expected 3, received 1), which holds only the member's own agent because the unchanged page sends `created`. The cleanup in `finally` runs; the log shows through the API that nothing of the run is left. The steps after the hard failure (author search, 我的, the dialog, the Workspace tab) are not reached in the red run; of them, the 我的 steps cannot pass on the unchanged page by reading (it has no tab), and the author search, the dialog text and the tab's address are characterisations.
- [ ] 18.2 Replace the view selector with the two tabs (全部 sends no `view_option`, 我的 sends `created`), and change the title, the search placeholder and the empty text of the page to agent wording. Run `npm run i18n:parse` and set the zh-CN values. This task owns the keys `Agent Center` 智能体中心, `Mine` 我的, `Search Agents` 搜索智能体 and `No agents found` 未找到智能体.
  - **The tabs.** The `ViewSelector` block (`Models.svelte:214-222`) becomes two `<button type="button" role="tab" aria-selected=…>` inside the existing inner wrapper (`:211-213`, the one without handlers), which gains `role="tablist"`: `$i18n.t('All')` with the value `''` and `$i18n.t('Mine')` with `'created'`. A click sets `viewOption` and `page = 1`; the page's existing reactive block sends the list request. The selected tab reads `rounded-full px-2.5 py-1 bg-gray-100 text-gray-900 dark:bg-gray-850 dark:text-gray-100`, the other `rounded-full px-2.5 py-1 text-gray-500 hover:text-gray-900 dark:hover:text-gray-100`; no new component and no new style file. `All` exists (全部). The client leaves out `view_option` for a falsy value (`src/lib/apis/models/index.ts:18-20`); the backend turns `created` into a filter on the owner (`models/models.py:371-373`). The page adds no filter of its own.
  - **全部 on every arrival.** The page no longer reads `localStorage.workspaceViewOption` (`:136`; the line is deleted, since `viewOption` starts as `''` at `:55`) and no longer writes it (`:218`). The key stays for the pages that share it (Skills, Knowledge, Tools, Prompts, the administrator's Functions). The `ViewSelector` import goes; the component keeps five other importers, so nothing is deleted. `tick` stays.
  - **The title, a marked line.** `Models.svelte:152` reads `{$i18n.t('Models')} / {$WEBUI_NAME}` under the comment "LICENSE covers this Open WebUI browser-title identifier" (`:148-150`). Only the page-name expression changes, to `{$i18n.t('Agent Center')}`; ` / {$WEBUI_NAME}` and the comment stay byte for byte. This alters a marked line; the owner confirmed it on 2026-12-11 and ruled that such a change, with the identifier and the comment unchanged, needs no confirmation each time. The pull request names the marker and shows the changed line, and the record of 18.3 holds the confirmation and the rule. The other marked line of the page (the fallback logo) is not touched.
  - **The search box and the empty text.** `aria-label` and `placeholder` (`:173-174`) take `Search Agents`; the empty text (`:410`) takes `No agents found`. The old keys `Models`, `Search Models` and `No models found` keep other users and stay in the locale files.
  - **Nothing else of the page says 模型.** In zh-CN only those three keys of the page hold it; no toast and no message does, so no message is reworded. The delete confirmation is the shared dialog with its general text.
  - **Locale files.** `npm run i18n:parse` adds the four keys with an empty value to each of the 64 locale files, four added lines each and none removed; then the four zh-CN values are written into `src/lib/i18n/locales/zh-CN/translation.json` only, the fork's way of setting a value (#1041). The parse is run on the untouched branch first (empty diff expected); any other change stops the group.
  - **Callers of the old texts outside the page.** `e2e/agent-fixtures.ts`: the exported locator takes 搜索智能体. `e2e/skins.e2e.ts:38,40`: the English placeholder `Search Models` it waits for on `/workspace` becomes `Search Agents`. `docs/agent-platform-permissions.md:89` and the row "Agent center" of `docs/agents/verification-matrix.md` are corrected by the orchestrator in the same pull request.
  - **Type-check ceiling and the typed context.** The two tab labels add two errors of the kind "Cannot use 'i18n' as a store" (7682 against the ceiling 7680), because the page takes its i18n context untyped. The context is therefore typed as the Workspace layout types it (`getContext<Writable<i18nType>>('i18n')`, with the two type imports of `+layout.svelte:3-4`), which clears every error of that kind in the page: the count falls to 7660, and `baseline.counts.typecheck_errors` in `constraints.yaml` is lowered to it in this pull request.
- [ ] 18.3 Add a decision record under `docs/decisions/implemented/architecture/`: the list page becomes the agent center in place and is renamed `AgentCenter.svelte` at the end; the alternative of a new page swapped in is rejected for the reasons in `design.md`, and the record states what the rename costs. It also records the owner's confirmation for the marked title line and the owner's rule for such lines.

Estimated diff: about 290 lines as CI counts them: about 35 in `Models.svelte`, about 185 in the spec, about 25 in the fixtures, 4 in `e2e/skins.e2e.ts`, about 40 for the record, 4 in the two documents, 2 in `constraints.yaml`; locale files do not count. If the spec alone passes 250 lines, the pagination test moves to a pull request of its own.

Verify with:

- the red run against the unchanged page, as described in 18.1;
- `make verify-ui` (exit code, the lines of the three `agent-center` tests, `workspace-tabs` and `skins`);
- `wc -l` of the page before and after (427 before, 430 after: the two tabs with their classes take one line more than the selector and the stored-choice line they replace, once prettier has formatted them, and the typed context takes two import lines; the page stays far below 800), and its lint finding count (3, expected 3 or fewer);
- the locale diff (64 files, four added lines each, values in zh-CN only);
- the statement that the diff of the marked title line is the page-name expression only (`git diff -U0` of the page around the title);
- `make typecheck`, `make lint-scoped`, `make anti-drift`, `make fmt-check`, `make decisions-verify`, `make doc-gate`;
- `make test-frontend` as a regression run only.

Risk packs:

- Auth / permissions — selected: 全部 must not show an agent the caller cannot read. Covered by 18.1 (the list endpoint decides; the page adds no filter). A grant to one of the caller's groups is not exercised; the endpoint's filter treats it like a grant to the user.
- Resource limits — selected: pagination at 30. Covered by the pagination test of 18.1.
- Concurrency / shared state — selected: counts on a shared database, and a browser key shared with five other pages. Covered by the run prefixes, and by the arrival check with the stored value `created`.
- Config / project setup — selected: new keys. Covered by the zh-CN assertions of 18.1 and the locale diff.
- Documentation — selected: the record and two corrected documents. Covered by `make decisions-verify` and `make doc-gate`.
- Every other pack — not selected.

Suggested fixture level: compact - markup, texts and two request parameters on one page.
Minimal mergeable slice: atomic - the tabs replace one control, and the texts are single lines of the same page proven by the same text scan.

## 19. Editor: move the bindings block

Depends on: 14 (merged; the error collector and the agent fixtures).

Two pull requests, because the group is about 430 lines as CI counts it. 19A (tasks 19.1 and 19.3) adds the characterisation spec, its registrations and the matrix entries, changes no production code and is green on unchanged `main`; once merged it is the commit before the move. 19B (task 19.2) moves the block.

- [ ] 19.1 Add `e2e/ocu-agent-editor-bindings.e2e.ts` and register it, as a characterisation that is green before the move.
  - **Registrations.** `agent-editor-bindings` in the brace list of `playwright.ocu.config.ts:9`; `'ocu-agent-editor-bindings.e2e.ts'` in `REQUIRED_SPECS` of `scripts/verify-ui-ocu.py` (`:86-99`); a case in `scripts/test_verify_ui_ocu_repeat.py` after `:80-82`, as commit 062838a did for an earlier spec.
  - **Rows.** `e2e/agent-fixtures.ts` has no helper for tools, Skills or functions, so these three kinds are posted directly, as `ocu-skills.e2e.ts` and `ocu-video-switch.e2e.ts` do; only the agent goes through `createAgent` and `cleanUp`. This is the group's stated exception to the header rule on rows. They are made in the spec with `post` of `e2e/ocu-auth.ts`, under ids from `runPrefix` (tool and function ids with `_` for `-`: both routes require a Python identifier):
    - a tool: `POST /api/v1/tools/create {id, name, content, meta: {}}`, the content a class `Tools` with one typed method with a docstring;
    - two native Skills: `POST /api/v1/skills/create {id, name, content}`, active by default;
    - a filter: `POST /api/v1/functions/create {id, name, content, meta: {}}`, the content a class `Filter` with `inlet`; neither toggled active nor global;
    - the agent, unpublished, through `createAgent` of `e2e/agent-fixtures.ts`, with `meta.knowledge: [{ id, name, type: 'collection' }]` (exactly the keys the editor keeps, `ModelEditor.svelte:209-228`), `toolIds: [tool]`, `skillIds: [skill1]` and `filterIds: [filter]`.
  - **The knowledge binding is a reference, not a stored knowledge base.** Creating one calls the embedding function, which the harness points at an outside address without a timeout; the editor shows and stores the reference from `meta` and never fetches the row. The spec says so in a comment, and the matrix entry names it as a limit.
  - **Every row exists before the editor's page loads, and every navigation is `page.goto`:** the editor fetches the function list only when the store is empty (`ModelEditor.svelte:380-382`).
  - **Agent editor, unchanged save.** `/workspace/models/edit?id=<agent>` in zh-CN; the four selections are shown (a checked `role=checkbox` named after the tool, the Skill and the filter, each locator with `exact: true`; the knowledge item by its text only: its button opens a dialog that fetches the stored row, which a reference does not have); 保存并更新; after the 200 of `POST /api/v1/models/model/update`, `GET /api/v1/models/model?id=` holds deep-equal values for `knowledge`, `toolIds`, `skillIds` and `filterIds`, and no `defaultFilterIds` and no `actionIds`. The whole `meta` is not compared: a save adds `capabilities` and defaults.
  - **Agent editor, changed save.** Uncheck the tool's checkbox; open `getByRole('button', { name: '选择技能' })`, fill `#model-skills-selector-input`, click the button named after the second Skill; save. The stored `toolIds` is absent (an emptied list is deleted, and the update replaces `meta` whole), `skillIds` equals `[skill1, skill2]`, knowledge and filter are unchanged.
  - **LLM settings page.** The stub provider is switched on with `enableStubProvider` of `e2e/ocu-skill-fixtures.ts`; `GET /api/v1/models/model?id=ocu-stub-model` answers 404 first; a fresh load of `/?settings=admin%3Amodels`; the stub LLM is opened with `getByRole('button', { name: '编辑', exact: true })` inside `#model-item-ocu-stub-model` (the row has up to five buttons); the first Skill is added and saved with 保存并更新 (for an LLM without a row the save is `POST /api/v1/models/create` with `base_model_id: null`); reopened, the Skill's checkbox is checked and the stored `meta.skillIds` is `[skill1]`.
  - **Cleanup in `finally`, and a failed cleanup fails the test:** the LLM row (401 accepted only if it was never created), the agent, the function, the tool, both Skills, then the provider configuration restored as `ocu-selector-kinds.e2e.ts:192-202` does. A leftover agent would break `ocu-selector-kinds`, which counts agents unfiltered. The test ends with `collectErrors(page)(0)`; `test.setTimeout(150_000)`.
  - **Evidence for 19A:** `make verify-ui-ocu-repeat SPEC=ocu-agent-editor-bindings.e2e.ts REPEAT=1`, then one full `make verify-ui-ocu` with the spec among the passed lines, `make test-verify-ui-ocu-repeat`, `make lint-scoped` (the spec is a file the fork adds: no finding, at most 800 lines; the two scripts may not gain findings), `make anti-drift` (the duplicate scan reads `e2e/*.e2e.ts`: a cleanup block copied from another spec can trip it), `make fmt-check`, `make doc-gate`, and `git diff --stat` showing no file under `src/`.
- [ ] 19.2 Move the bindings block of `ModelEditor.svelte` (knowledge, tools, native Skills, filters, default filters, actions) into `workspace/Models/AgentBindings.svelte` with its Vitest file.
  - **What moves.** Only the markup `ModelEditor.svelte:916-964` (49 lines) and its six imports (`:18-22` and `:28`: `Knowledge`, `ToolsSelector`, `SkillsSelector`, `FiltersSelector`, `ActionsSelector`, `DefaultFiltersSelector`), byte for byte apart from indentation and one attribute: `skills={skillsList}` becomes `{skills}`, because the component's prop is named `skills`; the `{@const toggleableFilters}` stays a direct child of its `{#if}`. The block has no condition on `preset`, role, configuration or kind of row, and no `$i18n.t(`.
  - **What stays in the editor.** The six state variables, their loading (`:439-462`) and saving (`:257`, `:275-321`), `skillsList` and its fetch (`:104`, `:379`), the store imports `tools` and `functions` (still used in `onMount`), and the `<hr>` and `Capabilities` after the block.
  - **The component's props.** Six bound values under the editor's names (`knowledge`, `toolIds`, `skillIds`, `filterIds`, `defaultFilterIds`, `actionIds`) and `skills`. It reads `$tools` and `$functions` from `$lib/stores` as the block does. No `preset` or flag prop, and no i18n context: the block uses none, and an unused name fails the zero-findings rule. Props are typed without `any`; the five id lists are `string[]`.
  - **The editor after the move:** one import and `<AgentBindings bind:knowledge bind:toolIds bind:skillIds bind:filterIds bind:defaultFilterIds bind:actionIds skills={skillsList} />`, nine lines as prettier breaks it: 1074 − 49 − 6 + 1 + 9 = 1029 lines, within this change's budget of 1032.
  - **The Vitest file first**, `src/lib/components/workspace/Models/AgentBindings.test.ts`, shown red by the unresolved import before the component exists. Shape: the jsdom docblock; `mount` from `svelte` with getter and setter props (`chat/WorkspaceTreeSplitter.test.ts:13-24`); the five selectors real, since they are driven by props; `Knowledge` replaced by a double `test/KnowledgeDouble.svelte` through `vi.mock`, as `chat/WorkspaceArtifact.file-preview.test.ts:18-21` does with its PDF viewer, because the real one imports file viewers and fetches on mount; `tools.set` and `functions.set` supply the lists, with one filter whose `meta.toggle` is true and one action, so that every line renders. Cases: each given selection is shown; unchecking each reports the list without it through the setter (six cases, the knowledge one through the double); the default-filter selector appears only for a toggle filter that is selected or global; with no filter and no action, neither selector nor the divider renders.
  - **Gates, as the scripts have them.** For the editor, an inherited file: `scripts/lint-scoped.sh` allows no rise of its lint findings (`:100`) and fails on length only above 800 lines and above its length at the fork's base, 1074 (`:103`); 1032 is this change's own budget. For the new file: no lint finding and at most 800 lines (`:89-91`), and 80% line coverage measured by `scripts/coverage-gate.sh` (`:73-75`). `make typecheck` may not exceed 7660; if the count falls, the ceiling is lowered in the pull request (it falls by one, to 7659: the block read `filterIds` twice, the tag reads it once).
  - **Licence markers.** The editor's two marked places (`:84-86`, `:607-609`) are neither in nor next to the block or the imports; the pull request states that its diff contains no marked line.
  - **What no test holds, and the review of 19B therefore reads.** The browser spec changes only the tool and the Skill, and the Vitest file mounts the component alone, so neither catches the editor leaving out or crossing a `bind:` of `knowledge`, `filterIds`, `defaultFilterIds` or `actionIds`. The six shorthand `bind:` props rule a crossing out by construction; the review confirms all six are shorthand. The order of the six items and the divider when it does show are kept by the block moving verbatim, and are read, not asserted.
  - **Evidence for 19B:** the Vitest file red, then green; `make coverage-gate PART=frontend`; `make verify-ui-ocu` with the spec of 19.1 green, unchanged since 19A; `wc -l` of the editor before and after; its lint finding count before and after.
- [ ] 19.3 Add "Agent editor bindings" to the `make verify-ui-ocu` row of the Verification Matrix that begins "Video switch" (`AGENTS.md:114`, 108 bytes, 131 after; the file goes from 28350 to 28373 bytes) and its entry in `docs/agents/verification-matrix.md`, within the table's column widths of 56, 164 and 183 display columns; the entry names the reference-only knowledge binding and the two bindings the browser does not exercise (default filters, actions). With 19A.

Estimated diff: 19A about 195 lines (the spec about 185, the registrations 6, the documents 3); 19B about 315 lines (the editor 56, `constraints.yaml` 2, the component 63, the Vitest file 182 with its fourteen cases, the double 12).

Verify with `make verify-ui-ocu`, `make test-verify-ui-ocu-repeat`, `make lint-scoped`, `make anti-drift`, `make fmt-check`, `make doc-gate` (19A); `make test-frontend`, `make coverage-gate PART=frontend`, `make typecheck`, `make lint-scoped`, `make anti-drift`, `make fmt-check`, `make verify-ui-ocu` (19B).

Risk packs:

- Legacy compatibility — selected: three pages use the editor. Covered by 19.1, written and merged before the move, for the agent editor and the LLM settings page; the create page renders the same block and is covered by reading.
- Concurrency / shared state — selected: the bindings are two-way bound state that moves across a component boundary; the spec changes the run's provider and rows. Covered by the change case and the `finally` of 19.1.
- Config / project setup — selected: a spec registered in three places. Covered by `make verify-ui-ocu` running it and `make test-verify-ui-ocu-repeat`.
- Documentation — selected: the matrix row. Covered by `make doc-gate`.
- Every other pack — not selected: a behaviour-preserving move.

Must preserve: what each page stores in `meta` for the six bindings; an emptied list is absent, not empty; the default-filter selector's condition; the order of the six items and the divider between Skills and filters.

Suggested fixture level: expanded - a component shared by the agent editor and the administrator's LLM settings.
Minimal mergeable slice: 19A alone is mergeable (a test of what exists); 19B is atomic - one block moves; half a move leaves the bindings split across two files.

## 20. Editor: publish switch

Depends on: 14, 19.

Two pull requests, because a realistic count of the group is 450 to 520 lines as CI counts it (`.github/workflows/ci.yml:289-291`: changed lines of `git diff --ignore-all-space`, blank lines and added lines that begin `- ` not counted). 20A adds the helper, the switch, its use in the editor and the member's publish scenario; it is the smallest unit the rules allow (a helper, its caller, the caller's caller, the browser evidence), and above 400 it stops and reports. 20B completes the spec, the guide and the decision record. The owner decided on 2026-12-11, asked before 20B, that every caller keeps the access button: without the dialog an employee could not revoke or narrow the named shares of their own agents. So the editor changes in 20A only.

- [ ] 20.1 (20A) Add `src/lib/utils/agent-publish.ts` with its Vitest file first.
  - **A grant** as the server sends it carries `id`, `resource_type`, `resource_id`, `principal_type` (`user`, `group` or `anyone`), `principal_id` (`*` is the wildcard), `permission` (`read` or `write`) and `created_at`. The module exports the type `AccessGrant` with the three fields it reads; other fields of a row are kept untouched.
  - **`isPublished(grants)`** is true if and only if some grant is `user`, `*`, `read`: the backend's test (`models/access_grants.py:191-202`). `user:*:write` alone, `anyone:*:read`, group grants and named grants give false.
  - **`setPublished(grants, on)`** returns a new array and never changes its input. On: unchanged content if already published, otherwise `user:*:read` appended at the end; everything else is kept, also `user:*:write` and `anyone:*`. Off: every grant whose `principal_id` is `*` and whose `principal_type` is `user` or `anyone` is dropped, read and write, as the dialog's Private does (`common/AccessControl.svelte:224-230`); named user grants and group grants are kept in order.
  - **`mayPublish(user, kind)`**: `kind` is typed `'model'` and read through a table `{ model: ['models', 'public_models'] }`, which group 24 extends; true if the user's role is `admin`, or if both `user.permissions.sharing.models` and `.public_models` are true; false for an undefined user. This is the rule under which the access dialog offers Public (`common/AccessControl.svelte:532`), and it is stricter than the server.
  - **`keepsPublished(user, kind)`**: the server's rule, read through the same table: true for an administrator or with `sharing.public_models` alone. The grant filter removes the wildcard grant at save only from a caller without that permission (`utils/access_control/__init__.py:250-271`, called with `sharing.public_models` at `utils/agent_publish.py:246-252`); `sharing.models` is not checked by any model route. So a caller with `sharing.public_models` and without `sharing.models` may not publish here, and a published agent of theirs stays published on save.
  - **Known debt, stated.** No exported client helper for this exists; three components hold local copies of the public test (`common/AccessControl.svelte:160-164`, `admin/Settings/Models.svelte:114-118`, `admin/Settings/Models/ModelMenu.svelte:51`). This group may not edit them, so the new module repeats that logic.
  - **Cases:** each sentence above, red first through the unresolved import.
- [ ] 20.2 Add `workspace/Models/PublishSwitch.svelte` with its Vitest file first, and use it in `ModelEditor.svelte`.
  - **(20A) The component.** Props `grants` (bound) and `user`. It renders `common/Switch` with `ariaLabel` and a visible label, both `$i18n.t('Publish')`. Wiring: `state={on}` one way into the switch and `on:change={(e) => (grants = setPublished(grants, e.detail))}`; no `bind:state` and no local state. `common/Switch.svelte:35,43-46` holds its own state and reports the new value after a tick; the parent then sets `grants`, and `on` comes back with the value the switch already holds, so nothing is written twice. Its i18n context is typed, as `src/lib/components/common/AccessButton.svelte:3-4,8` types it. States, one Vitest case each, with `may = mayPublish(user, 'model')` and `on = isPublished(grants)`:
    - may and off: shown, off, no note;
    - may and on: shown, on, no note;
    - may not and on: shown and on. The note that saving unpublishes the agent is shown only when `keepsPublished` is false, where it is true; a caller with `sharing.public_models` alone sees the on switch without the note. One case each. The note is visible text under the switch, and the component does not take width from the name input (`shrink-0`, the note with a maximum width);
    - may not and off: not rendered. This is how a caller who may not publish cannot turn it on, also not after turning it off: once off, the switch is gone. Hiding needs no change to `common/Switch.svelte`, which has no `disabled` prop;
    - a toggle from off reports the grants with `user:*:read` added and a group grant kept;
    - a toggle from on reports the grants without wildcards and with named grants kept, for a caller who may publish and for one who may not;
    - an administrator without the two permissions may publish.
    - The cases click `[role="switch"][aria-label="Publish"]` (the test's i18n returns the key) and wait for the setter prop with `vi.waitFor`, as `OcuSkillPreferences.test.ts:84-93` does. The toggle of a caller who may not publish also waits for no `[role="switch"]` to be left.
  - **(20A) The editor** (`ModelEditor.svelte`, 1029 lines). `accessGrants` (`:109`) is `[]` on create and the model's grants on edit (`:466`), written once at save (`:261`), and bound to the access dialog (`:490-497`). Agent mode is the prop `preset` (`:41`, true by default; the LLM settings page passes false). The name row is `:673-686`: the name input `:674-679`, then the access button `:681-685`. The change: one import, and between the input and the button `{#if preset}<PublishSwitch bind:grants={accessGrants} user={$user} />{/if}`, three lines: 1033 lines. The editor's own i18n context is untyped (`:33`), so the editor gains no `$i18n.t(`: every new text lives in the component. If the bound, untyped `accessGrants` adds a type error, `:109` is typed `AccessGrant[]` with one import line more.
  - **The access button is not changed** (owner decision above): every caller keeps it, in both modes; the dialog and its component are unchanged. As built in 20A the editor has 1034 lines: the import, the three lines of the tag, and one import more for the type `AccessGrant`, with which `accessGrants` (`:110`) is typed; untyped, the binding added a type error, and typed with plain strings it clashed with the dialog's own type, which is why `AccessGrant` names the server's values.
  - **Keys**, through `npm run i18n:parse`, values in `zh-CN/translation.json` only: `Publish` 发布 (new; `Published` exists for another component and is not reused) and the note `You may not publish agents. Saving will unpublish this agent.` 你没有发布智能体的权限，保存后此智能体将取消发布。 64 locale files, two added lines each.
  - **Gates, as the scripts have them.** The editor, an inherited file: no rise of its lint findings (`scripts/lint-scoped.sh:100`); on length it fails only above 800 lines and above its base length of 1074 (`:103-104`). Each added file: no finding and at most 800 lines (`:89-91`), and 80% line coverage (`scripts/coverage-gate.sh:75`). The duplicate scan reads the whole fork scope with `e2e/` (`scripts/anti-drift.sh`), so the spec does not copy the member block of `agent-center.e2e.ts`. `make typecheck` may not exceed 7659 (20A lowers the ceiling to 7656: typing `accessGrants` removes three errors).
  - **Licence markers.** The editor's two marked places (`:79-81`, `:602-604`) are not in or next to the name row; each pull request states that its diff contains no marked line.
- [ ] 20.3 Add `e2e/agent-publish.e2e.ts` to the baseline walk, on the fixtures of group 14, in zh-CN.
  - **Selectors.** The switch `getByRole('switch', { name: '发布', exact: true })`; the access button `getByRole('button', { name: '访问', exact: true })`; the editor has loaded when `getByPlaceholder('模型名称')` holds the agent's name; save with 保存并更新, then the 200 of `POST /api/v1/models/model/update` and the address `/workspace/models`; grants read back with `GET /api/v1/models/model?id=` as the owner and compared as sorted `type:id:permission` triples, since rows carry more fields.
  - **(20A) The member publishes.** A public LLM row (`publishLlm`), a member, and the member's own agent on that row, made through the member's API. Order, as in 18.1: the member's context sets zh-CN with an init script, the page goes to `/workspace/models`, then `createAgent(await admin(memberPage), …)`, because `admin()` reads the token from a loaded page (`e2e/ocu-auth.ts:51-54`). In the editor the switch is there and off; turned on (screenshot `.run/ui-evidence/agent-publish.png`) and saved, the stored grants are exactly `user:*:read`; opened again the switch is on; turned off and saved, the stored grants are empty. The publish rule is satisfied by the public LLM row alone. Red on the unchanged editor at the first switch assertion; before it, the spec asserts hard that the editor has loaded, so that the red run fails on the switch and cleans up. The wait for the update response is registered before the click on save and raced against the toast 基础模型为必填项。 (`ModelEditor.svelte:245-250`), failing with a message that the editor dropped the base model: by reading, the editor keeps `base_model_id` for an LLM row that is not in its list, and no spec has saved from the editor yet. No spec has opened the editor as an ordinary user either: a console or page error on the member's editor stops the work and is reported, not filtered.
  - **(20B) The member, completed**, in the existing test, with a second agent `grouped` on the same LLM row, member and context: a second test would copy the setup, and the duplicate scan reads `e2e/`. All of it is characterisation, green on the code of 20A.
    - Rows: the administrator calls `addGroup` before the member's context opens; the member creates `grouped` with `grants: [{ principal_type: 'group', principal_id: <group id>, permission: 'read' }]`. `createAgent` with `published` false sends exactly that grant. The member need not belong to the group: the grant filter checks only `access_grants.allow_groups`, true by default (`utils/access_control/__init__.py:282-297`).
    - On the first agent, after the editor has loaded: the 访问 button is visible beside the switch.
    - On `grouped`: (1) the editor opens, 访问 is visible, the switch is off; (2) a click on 访问, then `getByRole('dialog').locator('select#models').selectOption('public')`, screenshot `agent-publish-dialog.png`; (3) Escape, the dialog is hidden, the switch is on; (4) the switch clicked off, 访问 clicked, the select has the value `private`, Escape; (5) the switch clicked on and saved: the stored triples are `group:<id>:read` and `user:*:read`; (6) the editor opened again, the switch on, clicked off and saved: the stored triples are `group:<id>:read` alone.
    - Facts the steps rest on: the dialog has no save button, a choice is written to the editor's grants at once (`common/AccessControl.svelte:212-215,223-245`, bound at `ModelEditor.svelte:494`); Public removes only wildcard grants, so the group grant stays; the dialog closes on Escape (`common/Modal.svelte:41-46`) and renders its content only while open, so reopening proves the switch wrote the editor's grants; as the member the dialog's own requests (the group list, the group's info) answer without refusal.
    - Mutations in the working tree, each restored, as they turned out: the tag's `bind:grants` made one-way fails earlier than step 4, at the first agent's stored grants after its save (the assertion of 20A); the dialog's `bind:accessGrants` made one-way fails step 3 (the switch stays off); `setPublished(…, false)` returning an empty list fails step 5 (the group grant is already gone after the off of step 4). Steps 4 and 6 were never the first to fail: what step 6 asserts is caught at step 5, and no mutation was found that only step 4 catches.
    - `test.setTimeout` rises to `180_000` only if the first run shows the need, with a comment naming the cause. No spec has opened the access dialog as an ordinary user: a console or page error there stops the work and is reported, not filtered.
  - **(20B) The LLM settings page shows no switch.** `e2e/ocu-agent-editor-bindings.e2e.ts` (the OCU run; the baseline stack serves no LLM to open there) already opens the agent editor and the administrator's LLM settings for the stub model. It gains two checks: on the agent editor the switch `getByRole('switch', { name: '发布', exact: true })` is there, which proves the selector; on the LLM settings editor, after the hard check that it has loaded, the same selector has count 0 while the 访问 button is there. Places: in `agentEditor` after the first `openAgentEditor`, in `llmSettings` after the first `openStubLlm`. `scripts/test_verify_ui_ocu_repeat.py` pins only the file's name. The second is a characterisation; shown to bite by a run with `{#if preset}` removed from the editor's tag in the working tree, restored afterwards.
  - **(20B) Fixtures.** `e2e/agent-fixtures.ts` gains `addGroup(api, prefix)` (`POST /api/v1/groups/create`, administrator only) (body `{ name, description: '' }`, the response's `id`) and a `groups` list in `cleanUp`: agents, LLM rows, groups (`DELETE /api/v1/groups/id/{id}/delete`), then the user. Deleting a group leaves a model's grant to it behind; deleting the model removes its grants, so the agents go first.
  - **No browser case for a caller who may not publish:** every harness user holds the nine permissions (`scripts/dev-env.sh:79-87`); the Vitest cases of 20.2 are the proof.
  - **The spec does not provoke a refused publish.** Today a refusal leaves the editor's save button spinning without a message on the edit page and shows `[object Object]` on the create page; group 23 replaces both.
  - **Documents.** 20A: "Agent publish" in the `make verify-ui` row of `AGENTS.md` (`:107`, 115 bytes, 130 after; the file 28373 to 28388) and its entry in `docs/agents/verification-matrix.md` within the widths 56, 164 and 183: verified with "Playwright `agent-publish.e2e.ts`, zh-CN, public LLM row. Member: 发布 off, on and save, reopen on, off and save"; evidence "Screenshot in `.run/ui-evidence/`, zero console/page errors, stored grants exactly `user:*:read`, then none; not a caller who may not publish, no refusal". 20B: the entry completed; `docs/agent-platform-permissions.md` (an agent is published with the 发布 switch of its editor or with 公共 in the 访问 dialog, which write the same grants; sharing with named people or groups and revoking it stays in the dialog, for every caller); a decision record under `docs/decisions/implemented/feature/` for the owner's decision, with the rejected alternative (the dialog for administrators only), cross-linked from `2026-12-09-agent-platform-default-permissions`, whose sentence "until later work packages replace their dialogs" no longer holds for agents; `docs/plans/2026-12-08-agent-platform.md` at `:26`, `:99`, `:100`, `:462` and `:470`, which say an employee sees only the switch: corrected for the agent editor, with a correction on the plan's ledger entries 7 and 24 (`:407`, `:427`); the plan's rule for the Skill center of WP3 stays as it is, and plan and record state that the same question is put to the owner when WP3 is specified. The record is `2026-12-11-agent-editor-keeps-access-dialog.md`. In the matrix, the entries "Agent publish" (both cells) and "Agent editor bindings" (the evidence cell, already at 181 of 183 columns: reworded, not appended to) name the new checks.

Estimated diff: 20A about 370 lines (the helper 30, its test 70, the component 35, its test 120, the editor 4, the spec 110, the documents 3); 20B about 125, as built 122 (the spec 62, the fixtures 36, the bindings spec 3, the matrix 4, the guide 2, the record 15; lines that begin `- ` are not counted, which covers the plan and most of the guide). As built, 20A counts 371 lines.

Verify with `make test-frontend`, `make coverage-gate PART=frontend`, `make typecheck`, `make lint-scoped`, `make anti-drift`, `make fmt-check`, `make verify-ui` (the baseline run picks the spec up by the pattern `**/*.e2e.ts` of `playwright.config.ts:9-10`, no list to extend; it goes from 48 tests to 49 in 20A), `make doc-gate` (both parts), and `make decisions-verify` and `make verify-ui-ocu` (20B; `make verify-ui` runs both walks).

Risk packs:

- Auth / permissions — selected: the switch writes the wildcard grant beside a dialog that writes the same grants, and a caller who may not publish must be told what saving does. Covered by 20.1 (the permission rule as a pure function), the cases of 20.2 for a caller who may not publish, which no browser check covers, and 20.3.
- Legacy compatibility — selected: named grants survive; the LLM settings page is unchanged. Named grants are covered by 20.1 and 20.3. That the LLM settings page shows no switch is read in 20A (`{#if preset}` and that page's `preset={false}`); 20B adds the browser check.
- Config / project setup — selected: two new keys. Covered by the locale diff and the switch's zh-CN name in 20.3.
- Documentation — selected: the matrix row, the guide, the record. Covered by `make doc-gate` and `make decisions-verify`.
- Every other pack — not selected.

Must preserve: the LLM settings page shows no switch and keeps the access button; the access dialog and its component are unchanged; named user grants and group grants, read and write, survive both directions of the switch; grants the user did not touch are saved as loaded; a new agent starts without grants.

Review focus: `bind:grants` is the switch's only way to write; the switch is rendered only under `preset`.

Every caller of the agent editor has the switch and the access button, bound to the same grants. Neither control lets a user store what the other excludes: `anyone:*` grants never survive a model write (`utils/access_control/__init__.py:236-248`), `user:*:write` exists only beside `user:*:read`, and both the switch's off and the dialog's Private remove both.

Suggested fixture level: expanded - a new control that writes access grants.
Minimal mergeable slice: 20A is atomic - `AGENTS.md` § Code Canonicality forbids the helper without a caller; the switch component is its first caller and the editor is the component's. 20B is mergeable alone on top of it.

## 21. Agent center: card identity

Depends on: 15, 18, 20, 30.

Two pull requests: counted as CI counts it (`.github/workflows/ci.yml:289-291`), the group comes to 430 to 480 lines. 21A moves the content of a list entry into the card and renders the page with it; 21B adds the kind badge, the member avatars and the two marks. Each part ships its Vitest cases and its browser cases.

**The page today** (`workspace/Models.svelte`, 430 lines; line numbers as on `main` before 21A).

- The list: `#model-list` (`:232`), the `{#each}` `:234-403`. The entry element is `:235-253`: `id="model-item-{model.id}"`, `role="button"`, `tabindex` 0 for a writer and -1 otherwise, a click handler that ignores clicks on `button, a, input, [role="menu"]` (`shouldIgnoreRowClick`, `:84-86`) and otherwise opens the editor for a writer (`openModel`, `:78-82`), and a keydown handler for Enter and Space.
- Its content, `:254-338`: the avatar (`:254-270`; the wrapper dims an inactive agent; the image comes from `/models/model/profile/image?id=…&lang=…`; `on:error` sets the fallback logo, `:262-266`, with the marker comment `:263-265`); the name as a link to `/?model=<id>` inside a tooltip (`:276-283`); the id (`:285-289`, hidden below `sm`); the time of the last update (`:291-297`); the badge `Read Only` for a reader (`:299-301`); the description (`:305-319`: description, else `base_model_id`, else `No description`; every listed row has a `base_model_id`, so the last is never shown today); the author (`:323-337`, hidden below `md`: name, else email, else `Deleted User`, capitalised, with the email as tooltip).
- Its controls, `:339-401`, under `{#if model.write_access}`: 编辑, 删除, the enable switch.
- Imports only the content uses: `dayjs` with `relativeTime` and `dayjs.extend`, `WEBUI_API_BASE_URL`, `capitalizeFirstLetter`, `Badge`. `Tooltip` is also used by the controls. The page's lint findings are 3 (unused `Sortable`, `mobile`, `groupIds`) and stay 3.
- The list response carries what a card needs, for readers too: `access_grants` in full, `user` (`id`, `name`, `role`, `email`; null for a deleted owner), `is_active`, `write_access`, `meta.description`, `meta.team.members` as stored (`routers/models.py:135-210`, `models/models.py:347-449`). No backend change.

- [ ] 21.1 (21A) Add `workspace/Models/AgentCard.svelte` with its Vitest file first, and render the page with it.
  - **Who keeps what.** The page keeps the entry element `:235-253` with its id, role, tabindex and both handlers, and keeps `openModel` and `shouldIgnoreRowClick`; group 22 removes the click there. Inside it the page renders `<AgentCard {model}>` with the controls block `:339-401` as the card's default slot. The card renders no `<button>`, no `<a>` and no `id`, so every existing selector holds: one `[id="model-item-<id>"]` per entry, four buttons in a writer's entry. **The card has no root element:** the entry is a flex row whose four children are the avatar block (`:254-270`), the text block (`:272-321`), the author block (`:323-337`) and the controls (`:339-401`), and a wrapper would make them one child. The card's top-level nodes are the first three blocks in that order, then `<slot />`, so the controls stay the entry's fourth flex child.
  - **The card** takes one prop `model` with a declared type (`id`, `name`, `is_active`, `write_access`, `updated_at`, `base_model_id`, `user` as `{ name, email }` or null, `access_grants: AccessGrant[]`, `meta` with `description` and `team`); no `any`; its i18n context typed as `PublishSwitch.svelte:16` types it. It renders the content `:254-338` as it is, with two differences the spec decides:
    - the name is `<div class="block truncate text-[0.8125rem] leading-5 text-gray-800 dark:text-gray-200">{model.name}</div>` in the same tooltip: the link to a chat is not carried over. The entry's click handler skipped clicks on the link; now a writer's click on the name opens the editor, and a reader's does nothing;
    - the description is the description, else `No description` 无描述, in the tooltip (`:306-308`) and in the text (`:315-317`): an agent without a description no longer shows its LLM's id.
    - Everything else moves as it is: the dimmed avatar of an inactive agent, the id, the time, `Read Only`, the author with its tooltip, the breakpoints.
  - **Layout.** Unchanged: one column, the entry's classes as they are. Neither `design.md` nor the plan specifies another.
  - **The licence marker.** The `<img>` `:256-268` moves into the card unchanged apart from leading whitespace, with the `on:error` lines `:262-266` and the comment `:263-265` byte for byte. Checks: each trimmed line of `:262-266` is found in the card with `grep -F`; `grep -rn "LICENSE covers" src | wc -l` is 109 before and after; the page goes from two markers to one. `e.target.src` stays as written (two type errors move with it; the ceiling stays 7656). The pull request names the marker and shows the moved lines. This is the owner's rule of 2026-12-11 for a change that leaves identifier and comment byte for byte; the owner was told of the move before the work started.
  - **Vitest** (`AgentCard.test.ts`), red first through the unresolved import, mounted through the host `test/AgentCardHost.svelte` (`<AgentCard {model}><button type="button">slot control</button></AgentCard>`), since no test of the repository fills a slot otherwise; `i18n` from `test/ocu-workspace-fixtures.ts`. Cases, about nine `it` blocks, those that share a render grouped (the name, no link and the id together; reader and writer for `Read Only`): the avatar's source with the id and the language (the shared test i18n has no `language`: the case passes a store with `language: 'zh-CN'`); an error event on the image sets the fallback, read with `getAttribute('src')`; the name as text, no `a` in the card, the id; the description, and `No description` for an agent without one although it has a `base_model_id`; the author's name capitalised, and `Deleted User` for a null user (a listed user always has a name: `models/users.py:240-243`); `Read Only` for a reader and not for a writer; `meta.hidden` changes nothing (the `innerHTML` of two mounts with a fixed `updated_at` of 0 is equal; the tooltip adds no per-mount ids); the slot's control is rendered. The host types its prop as `ComponentProps<typeof AgentCard>['model']`. Mutations that must each fail a case, restored afterwards: the name rendered as a link; `base_model_id` put back into the description; a `{#if !model.meta?.hidden}` around the content; the `<slot />` removed.
  - **The page after.** About 341 lines; the six imports above removed, `Tooltip` kept; lint findings 3; nothing imported and unused that was used before.
  - **Browser** (`e2e/agent-center.e2e.ts`, the member test, after the list of three): `#model-list a` has count 0 (red on the unchanged page, one link per entry); the published agent's entry (`row(memberPage, published.id)`) contains the administrator's name, read with `GET /api/v1/auths/` under the administrator's headers and capitalised (a characterisation). Soft checks with a 5 s bound. Screenshot `.run/ui-evidence/agent-center-cards.png`. The census of four buttons, the Shift block, the reader's checks and the counts by `[id^="model-item-"]` stay as they are and must pass unchanged. Added after the first review: a reader's click on the name of someone else's agent leaves the address alone for three seconds (a visit to the editor that bounces back would fail it too); a writer's click on the name of their own agent opens its editor. Shown red by two mutations: the name as a link again; `openModel` without its writer guard.
- [ ] 21.2 (21B) The kind badge, the members and the marks, in the card, with Vitest cases first.
  - **Kind badge** beside the name: 智能体 (`Agent`) or 团队 (`Team`), by `modelKind({ preset: true, info: model })` of `$lib/utils/agent-kind`; the look of the chat selector's badge (`data-cy="model-kind-badge"`, the classes of `chat/ModelSelector/ModelItem.svelte:56-57`).
  - **Members**, for a team only: `model.meta.team.members` as stored, in order; the first five as avatars (`data-cy="agent-card-member"`, source `/models/model/profile/image?id=<encoded member>&lang=…`), the rest as `+N` (`data-cy="agent-card-members-rest"`), absent when there are five or fewer. The avatars sit in one container (`data-cy="agent-card-members"`), rendered for a team only; the Vitest case for an agent asserts its absence, since without it dropping the team condition would render nothing different. The each block has no key: stored ids may repeat. **No `on:error` on a member avatar:** the image route answers an unknown id, and an image of a type it does not allow, with the marked fallback logo (`routers/models.py:686-691,715-721`), so no marker line is copied and the count stays 109. The route makes no read check: any signed-in user gets any agent's image. Two cases get no fallback and show a broken image: a member whose image is an external address that fails while address forwarding is on, and one whose image is a `/static` path that does not exist.
  - **Marks:** 未发布 (`Unpublished`, the key this task owns, through `npm run i18n:parse`, value in zh-CN only; `Published` exists with another use and is not reused) when `isPublished(model.access_grants)` is false, `data-cy="agent-card-unpublished"`, for every caller who sees the card (`design.md`: unpublished ones are marked); 已禁用 (`Disabled`, existing) when `is_active` is false, `data-cy="agent-card-disabled"`.
  - **Vitest cases:** the badge for an agent and for a team; seven members give five avatars and `+2`; five give five and no rest; an agent gives none; 未发布 present without `user:*:read` and absent with it; 已禁用 present when inactive and absent when active. Mutations: `slice(0, 6)`; the 未发布 condition inverted; the kind taken from a constant.
  - **Browser** (soft checks, 5 s): in the member test, the badge 智能体 on the published agent's card and no 未发布 there; 未发布 on the member's own agent and on the granted one. In the pagination test, `ids[0]` is created with `meta: { team: { members: ids.slice(1, 8) } }` and stays unpublished, so its members are not validated (`utils/agent_publish.py:253-255`) and the total stays 31; after the page-2 checks its card shows 团队, five member avatars and `+2`. Screenshot `agent-center-team.png`. A hidden agent cannot be made through the API (the key is dropped on save), so that case is Vitest's alone.
  - **Matrix.** The "Agent center" entry of `docs/agents/verification-matrix.md` is at the full width of its second column: reworded to name the cards, not appended to.
- [ ] 21.3 The browser cases and screenshots, as each part above names them.

Estimated diff: 21A about 350 lines, as built 340 (the page 87, the card 95, its test 119, the host 7, the spec 32), within a tenth of the gate: above 400, the screenshot and the author characterisation move to 21B and the red no-link check stays; still above, the work stops and reports. 21B about 150, as built 115 (the card 37, its test 52, the spec 24, the matrix 2). In 21B the badge and the marks sit in the text block after the name, the members after them.

Gates, as the scripts have them: an added file has no lint finding and at most 800 lines (`scripts/lint-scoped.sh:89-91`); the page is compared with the fork's base, so an import left unused is this group's rule to catch, not the gate's (`:93-100`); 80% line coverage for the card, not measured for the host under `test/` (`scripts/coverage-gate.sh:34,75`); `make typecheck` may not exceed 7656; the duplicate scan reads the changed files at 50 tokens and more, and `ModelItem.svelte:102-113` holds a similar image block.

Verify with `make test-frontend`, `make coverage-gate PART=frontend`, `make typecheck`, `make lint-scoped`, `make anti-drift`, `make fmt-check`, `make verify-ui`, and `make doc-gate` (21B).

Risk packs:

- Schema / field names — selected: `meta.team.members`, `access_grants`, `is_active`, `user`. Covered by the Vitest cases.
- Legacy compatibility — selected: edit, delete and enable keep working from the slot; the entry's id, role and handlers stay in the page. The id and the controls are covered by the characterisation of group 14, unchanged. No test has ever clicked the entry's body away from the name, pressed Enter or Space on it, or checked which entries take focus; the handlers are untouched by this group and group 22 removes the click.
- Config / project setup — selected: the licence marker moves to another file. Covered by the marker checks of 21.1.
- Every other pack — not selected.

Must preserve: a writer's 编辑 opens the editor, 删除 confirms and deletes, the switch enables and disables; a click on the entry's body, or Enter or Space on it, opens the editor for a writer; only a writer's entry takes focus; a reader's entry has no controls and its body does nothing; every entry shows its avatar with the fallback. Removed on purpose: the link from the name to a chat; a click on the name now behaves as a click on the entry's body.

Review focus: one `model-item-` id per entry and none inside the card; no `<button>` in the card; the marker lines identical after trimming; no import left unused in the page.

Suggested fixture level: expanded - a new component on the feature's main page, with a licence-marked line moving.
Minimal mergeable slice: 21A is atomic - `AGENTS.md` § Code Canonicality forbids the component without its caller, and the page may not change without its browser evidence. 21B is mergeable alone on top of it.

## 22. Agent center: card actions

Depends on: 21.

- [ ] 22.1 Extend `AgentCard.svelte`, test first: 召唤 is a link to `/?models=` plus the URL-encoded id and is absent when the agent is inactive; a reader gets none of edit, delete or the enable switch; a writer gets all three and each calls its callback once; a click on the card body calls nothing. Move the three controls from the slot into the card and remove the slot.
- [ ] 22.2 Wire the callbacks in `workspace/Models.svelte` and remove the click on the body that opens the editor. Run `npm run i18n:parse`. This task owns the key `Summon` 召唤.
- [ ] 22.3 Extend the spec: a reader's card offers 召唤 only; 召唤 on an agent whose id holds a slash and a space arrives at `/?models=` with the id encoded; disabling shows 已禁用 and removes 召唤; delete removes the card and the agent.

Estimated diff: about 280 lines.

Verify with `make test-frontend`, `make coverage-gate PART=frontend`, `make typecheck`, `make lint-scoped`, `make verify-ui`.

Risk packs:

- Auth / permissions — selected: write controls only for writers. Covered by the reader and writer cases of 22.1 and 22.3.
- Legacy compatibility — selected: edit, delete and enable keep working after they move. Covered by 22.3.
- Every other pack — not selected.

Suggested fixture level: compact - controls of one component and their wiring on one page.
Minimal mergeable slice: atomic - the controls move from the slot in one step; a card with some controls inside and some in the slot would need the slot and the callbacks at once.

## 23. Publish flow: refusal dialog

Depends on: 2, 20.

- [ ] 23.1 Add to `agent-publish.ts`, test first, a reader that turns a thrown error into the `missing` entries or nothing. It accepts both shapes the model clients throw: the body with `detail`, and `detail` itself; an error that is not this refusal gives nothing. The message text is not this reader's business: callers show it with the existing `getErrorMessage` of `src/lib/apis/openai/index.ts`, which reads both shapes.
- [ ] 23.2 Add `workspace/Models/PublishBlockedDialog.svelte` with its Vitest file first: it lists every entry with its kind and reason; the shown name is the refusal's `name`, else the name supplied for that id, else the id; it reports closing.
- [ ] 23.3 Add `workspace/Models/AgentPublishFlow.svelte` with its Vitest file first: it runs a request given as a function; on this refusal it opens the dialog and resolves without a result when the dialog is closed; any other error is thrown on. Use it in `ModelEditor.svelte` (at most 10 more lines) and pass the flow the names that the items of `meta.knowledge` carry, by id, so that an entry without `name` shows one (a Vitest case of the flow), and let the two route pages under `src/routes/(app)/workspace/models/` hand the refusal to the editor: today the create page shows it as a toast and the edit page does not catch it. Run `npm run i18n:parse`. This task owns the keys of the dialog's title and of the kind and reason labels it adds (`LLM` and `Agent` exist).
- [ ] 23.4 Add to `e2e/agent-fixtures.ts` a way for a spec to declare the refusals it expects (status and address); the error collector then leaves out the browser's failed-request line and the client's logged error for exactly those requests. This extends the one collector, which today allows a 400 from one address; its existing callers keep passing. Extend `e2e/agent-publish.e2e.ts`: a user creates an agent with the switch on whose LLM row is not public, and the dialog names the LLM on the create page while no agent exists; the same on the edit page, where the agent stays unpublished.

Estimated diff: about 390 lines; if the estimate is exceeded, 23.2 with its test is the part that can merge first as its own pull request only together with a caller, so stop and report.

Verify with `make test-frontend`, `make coverage-gate PART=frontend`, `make typecheck`, `make lint-scoped`, `make anti-drift`, `make verify-ui`.

Risk packs:

- Error handling — selected: a refusal must reach the dialog from both client shapes and never a raw toast; other errors must show as before. Covered by 23.1, 23.3 and 23.4.
- Public API — selected: the dialog reads the 400 body of group 1. Covered by 23.1.
- Config / project setup — selected: the console check learns an allowance; new keys. Covered by `make verify-ui`.
- Legacy compatibility — selected: a save without a refusal behaves as before. Covered by the existing cases of `e2e/agent-publish.e2e.ts`.
- Every other pack — not selected.

Suggested fixture level: expanded - the error path of the create and edit flows changes for a public contract.
Minimal mergeable slice: atomic - the reader, the dialog, the flow and the editor's call each need the next as their caller.

## 24. Publish flow: publish dependencies together

Depends on: 4, 5, 23.

- [ ] 24.1 Extend `mayPublish` for knowledge bases and Skills, and the dialog, test first: an entry of kind `knowledge` or `skill` with `owned` true and reason `unpublished`, of a kind the caller may publish, has a selection control and every other entry has none, the caller's own private knowledge base included when the caller lacks `sharing.public_knowledge`; 一并发布 is disabled with nothing selected; it calls the publish callback for each selected entry in order and then the retry callback; when a callback fails it stops, shows the error and does not retry.
- [ ] 24.2 In `AgentPublishFlow.svelte`, test first with the clients replaced: the publish callback reads the knowledge base's or the native Skill's grants, stores `setPublished(grants, true)` through the existing access-update client, and counts the step as failed when the answer lacks `user:*:read`; the retry repeats the request. Run `npm run i18n:parse`. This task owns the key `Publish together` 一并发布.
- [ ] 24.3 Extend the spec: a user binds their own private knowledge base and their own private native Skill and publishes; the dialog lists both with selection controls; 一并发布 publishes both and the agent, and the knowledge base keeps a group grant it had; with a private Skill of another user bound as well, the repeated request is refused and the dialog shows only that Skill, without a selection control. The spec declares the refusals it expects.

Estimated diff: about 300 lines.

Verify with `make test-frontend`, `make coverage-gate PART=frontend`, `make typecheck`, `make lint-scoped`, `make verify-ui`.

Risk packs:

- Auth / permissions — selected: the action writes grants on other resources; it may only offer the caller's own, and only of a kind the caller may publish. Covered by 24.1 and 24.3.
- Error handling / partial outputs — selected: a failure half way, or a grant the server removed silently, stops the action. Covered by the failure cases of 24.1 and 24.2.
- Legacy compatibility — selected: named grants on the dependency are kept. Covered by 24.3.
- Every other pack — not selected.

Suggested fixture level: expanded - the interface changes access grants of knowledge bases and Skills.
Minimal mergeable slice: atomic - the selection control has no purpose without the action, and the action none without the callbacks.

## 25. Publish flow: dependents confirmation

Depends on: 8, 23.

- [ ] 25.1 Add to `agent-publish.ts`, test first, a reader that turns a thrown error into the `dependents` entries (the teams' ids and names) or nothing, for both thrown shapes. Give `updateModelById` an optional confirmation argument that adds `confirm_dependents=true`, test first.
- [ ] 25.2 Extend `AgentPublishFlow.svelte`, test first: the request is a function of the confirmation flag; on this refusal the existing confirmation dialog shows the team names; agreeing repeats the request with the flag; declining resolves without a result, and the editor's switch returns to on. Let the edit page pass this refusal to the editor (at most 3 more lines in `ModelEditor.svelte`). Run `npm run i18n:parse`. This task owns the key of the confirmation text.
- [ ] 25.3 Extend `e2e/agent-publish.e2e.ts`: a published team created through the API lists the user's published agent; turning the switch off and saving shows the confirmation with the team's name; declining leaves the agent published and the switch on; agreeing unpublishes it. The spec declares the refusal it expects.

Estimated diff: about 250 lines.

Verify with `make test-frontend`, `make coverage-gate PART=frontend`, `make typecheck`, `make lint-scoped`, `make verify-ui`.

Risk packs:

- Error handling — selected: the 409 must reach the confirmation. Covered by 25.1, 25.2 and 25.3.
- Public API — selected: the client sends the new parameter. Covered by 25.1.
- Every other pack — not selected.

Suggested fixture level: compact - one error path in one flow, using an existing dialog.
Minimal mergeable slice: atomic - the reader and the client argument need the flow as their caller, and the flow needs the editor.

## 26. Cards: publish switch

Depends on: 22, 24, 25.

- [ ] 26.1 Extend `AgentCard.svelte`, test first: a writable card renders `PublishSwitch` with the card's grants and passes its report on through the card's callback once; a reader's card has no switch. Give `updateModelAccessGrants` the optional confirmation argument that adds `confirm_dependents=true`, test first.
- [ ] 26.2 In `workspace/Models.svelte`, a toggle runs, through `AgentPublishFlow`, an access update with `setPublished` of the card's grants and the flow's confirmation flag, passes the flow the names of the row's `meta.knowledge` items, and then updates the card; when the flow resolves without a result the switch returns to its stored state.
- [ ] 26.3 Extend `e2e/agent-center.e2e.ts`: publishing from a card removes 未发布; publishing an agent that binds the user's own private knowledge base opens the dialog and 一并发布 publishes both; closing the dialog instead leaves the switch off and 未发布 in place; publishing an agent that binds a private knowledge base of the administrator shows that knowledge base in the dialog by the name the agent's own data carries, without a selection control; with a published team listing the user's published agent, turning the card's switch off shows the confirmation, declining keeps it published with the switch on, and agreeing unpublishes it; a card of someone else's agent has no switch. The spec declares the refusals it expects.

Estimated diff: about 290 lines.

Verify with `make test-frontend`, `make coverage-gate PART=frontend`, `make typecheck`, `make lint-scoped`, `make verify-ui`.

Risk packs:

- Auth / permissions — selected: a second place that writes the wildcard grant. Covered by 26.1 and 26.3.
- Error handling — selected: a 400 leaves the card unpublished and the switch off; a 409 asks first. Covered by 26.3.
- Public API — selected: one client sends the new parameter. Covered by 26.1.
- Every other pack — not selected.

Suggested fixture level: expanded - a new control that writes access grants from the list page.
Minimal mergeable slice: atomic - the switch without both refusal paths of the flow would show a raw error, or ask for a confirmation it cannot act on.

## 27. Cards: confirmation before deleting a member

Depends on: 25, 26.

- [ ] 27.1 Give `deleteModelById` the optional confirmation argument, test first. In `workspace/Models.svelte`, run delete through `AgentPublishFlow` with its confirmation flag.
- [ ] 27.2 Extend `e2e/agent-center.e2e.ts`: with a published team listing the user's published agent, deleting that agent shows the confirmation with the team's name; declining keeps the agent; agreeing deletes it. The spec declares the refusal it expects.

Estimated diff: about 110 lines.

Verify with `make test-frontend`, `make typecheck`, `make lint-scoped`, `make verify-ui`.

Risk packs:

- Error handling — selected: the 409 on delete, whose client throws the second shape. Covered by 27.2.
- Public API — selected: one client sends the new parameter. Covered by 27.1.
- Every other pack — not selected.

Suggested fixture level: compact - one error path on one action of one page.
Minimal mergeable slice: atomic - the client argument without the page using it is an export without a caller.

## 28. Editor wording

Depends on: 19.

- [ ] 28.1 Add `e2e/ocu-agent-editor-wording.e2e.ts` and register it in the spec list of `playwright.ocu.config.ts` and in `REQUIRED_SPECS` of `scripts/verify-ui-ocu.py`. In the zh-CN locale, with a global filter that can be toggled created first: `/workspace/models/create` shows 智能体名称, 智能体 ID and 大模型; the rendered text and placeholders of the editor, the hint under the default filters included and tooltips excluded, contain no 模型 outside 大模型; saving without an LLM gives a message that names the 大模型 and no other 模型; saving a new agent gives a message with 智能体 and without 模型; the editor opened for the stub LLM in the administrator's model settings reads 模型名称, shows the access control it showed before, and has no 发布 switch. Clean up in `finally`. Screenshot.
- [ ] 28.2 Change every string the agent editor and its two route pages render in agent mode to new keys, leaving the `preset={false}` rendering on today's keys; give the hint of `DefaultFiltersSelector.svelte` an agent variant chosen by a flag passed through `AgentBindings`. `AdvancedParams.svelte`, `Capabilities.svelte` and tooltips are not changed. Run `npm run i18n:parse` and set the zh-CN values. This task owns those keys. `ModelEditor.svelte` grows by at most 9 lines.
- [ ] 28.3 Add "Agent editor wording" to the `make verify-ui-ocu` row of the Verification Matrix that begins "Video switch" and its entry in `docs/agents/verification-matrix.md`.

Estimated diff: about 220 lines.

Verify with `make verify-ui-ocu`, `make test-frontend`, `make typecheck`, `make lint-scoped`, `make doc-gate`.

Risk packs:

- Legacy compatibility — selected: the administrator's LLM settings page shares the component and must not change. Covered by the last assertion of 28.1.
- Config / project setup — selected: new keys, a spec registered in two places. Covered by `make verify-ui-ocu` running the new spec.
- Concurrency / shared state — selected: the spec creates a global filter in the run's stack. Covered by the `finally` of 28.1.
- Documentation — selected: the matrix row. Covered by `make doc-gate`.
- Every other pack — not selected: text only.

Suggested fixture level: compact - text of two components and two pages.
Minimal mergeable slice: atomic - a half-renamed editor is the state this group removes; the strings are proven by one text scan.

## 29. Other callers show the refusal message

Depends on: 6, 8.

- [ ] 29.1 In the delete handler of `src/lib/components/chat/ModelSelector/Selector.svelte`, pass the thrown value through `getErrorMessage`, which the file already imports, before it goes into the toast. In the import handler of `src/lib/components/admin/Settings/Models.svelte`, which does not import it and may not grow, read `detail.message` before `detail` in the expression that builds the toast. Each is an edit of one existing line: no import, no new function, no added line, and no confirmation flow. The pull request shows the two lines before and after and both files' line counts. It states what is not tested: no spec scenario drives either refusal through these two pages, so the text of the toast on a refusal is checked by review only. The chat selector is loaded by `make verify-ui`; no browser spec opens the models tab of the administrator's settings, so the import page is review-only as a whole.

Estimated diff: about 10 lines.

Verify with `make verify-ui`, `make typecheck`, `make lint-scoped`, `make test-frontend`.

Risk packs:

- Error handling — selected: two callers print what the clients throw, and a refusal is an object. Covered by review of the two lines, which the pull request quotes; no automated check of the refusal text.
- Legacy compatibility — selected: other errors show as before. Covered by the fallback in the same expression; `make verify-ui` loads the chat selector, and the administrator's import page has no browser check.
- Every other pack — not selected.

Suggested fixture level: compact - two one-line edits in place.
Minimal mergeable slice: atomic - two one-line edits with one purpose, a refusal shows its message: the selector's delete meets the 409 and the import the 400.

## 30. Agent center: remove the entry menu

Depends on: 16, 17.

- [ ] 30.1 Extend the spec: an entry offers edit and delete directly to a caller who may write, has no menu, and offers no hide or show.
  - **A writer's row** (the administrator on both fixture agents), each as `expect.soft(…).toHaveCount(n, { timeout: 5_000 })`: `row.getByRole('button', { name: '编辑', exact: true })` 1; `row.getByRole('button', { name: '删除', exact: true })` 1; the menu trigger `row.locator('[aria-haspopup="true"] button')` 0; and a census, `row.locator('button')` 4: 编辑, 删除, the button that wraps the switch and the switch itself. A third direct control such as hide would make it 5. The four checks sit after the screenshot and before the narrowing to one agent, while both rows are listed.
  - **The Shift block of group 16 is adapted, not dropped.** With Shift held, each row still shows 编辑 once (the anchor, in place of the trigger) and no `button[aria-label="隐藏"]`. Its check that no button named 删除 exists is removed: a direct delete now exists by design and opens the dialog.
  - **Edit and delete go through the row.** `openMenu` and `menuItem` leave the spec, and its header comments stop describing a menu. Edit: a hard `await expect(row.getByRole('button', { name: '编辑', exact: true })).toBeVisible()` first, then the click; the address is the editor's for that agent. The hard check matters for the red run: the configuration sets no action timeout, so a click on a missing control would wait out the test's 120 s and end as a test timeout, after which the cleanup would run on a closed page. Delete: click the row's 删除, confirm in the dialog 确认要继续吗？, the row is gone and the API answers 404, as before.
  - **The menu checks of group 17 leave the spec with the menu** (the anchor and the five absences inside the opened menu). What they guarded is now guarded by the trigger count 0 and the census.
  - **Red first.** On the unchanged page there are 10 soft failures and then one hard failure. Per row: 编辑 expected 1 received 0; 删除 1, 0; trigger 0, 1; census 4, 3 (trigger, wrapper, switch); and the Shift block's anchor 编辑 1, 0. Then the hard visibility check of the published row's 编辑 fails as an assertion error, and the test's `finally` runs on a live page. The member case is not reached, so no user is created. The cleanup prints nothing on success: the log shows, as the administrator with the run prefix of the failure output, that `GET /api/v1/models/list?query=<prefix>` has total 0 and that the LLM row of the run answers 404.
  - **A reader's row** (the member case of group 17): besides no trigger, no 编辑 and no 删除 (`getByRole('button', { name, exact: true })` count 0, soft, 5 s). Not reached in the red run, and green on the unchanged page by reading: a reader's row renders nothing inside the write-access block (`Models.svelte:372-422`). It guards that the two controls sit inside that block.
  - **Hide or show is proven by construction.** The item lived only inside the menu, so the unchanged page cannot show it without the menu open. The proof is the trigger count 0, the census, the deleted component and the static check that the page holds no `hideModelHandler`.
- [ ] 30.2 Put edit and delete directly on the entry in `workspace/Models.svelte`, remove the hide handler, which loses its last caller here, delete `workspace/Models/ModelMenu.svelte`, and run `npm run i18n:parse`.
  - **The two controls.** In place of `<ModelMenu>…</ModelMenu>` (`Models.svelte:373-394`), inside the existing `{#if model.write_access}` and before the enable switch: two icon buttons after the pattern of `workspace/Prompts.svelte:637-650`. Each is a `Tooltip` around `<button type="button" aria-label=… class="flex size-6 items-center justify-center rounded-lg text-gray-400 transition dark:text-gray-500">` with an icon at `size-4`; the click handler calls `preventDefault` and `stopPropagation`. Edit: `$i18n.t('Edit')`, the icon `Pencil`, calls the page's existing `openModel(model)` (`:79-83`), which goes to the editor address the menu's `editHandler` went to; no third copy of that address. Delete: `$i18n.t('Delete')`, the icon `GarbageBin`, sets `selectedModel` and `showModelDeleteConfirm`, as the menu's `deleteHandler` did. Both keys exist with many other users; no new key.
  - **Go from the page:** the imports `EllipsisHorizontal`, `ModelMenu` and `updateModelById`; the store import `user` (`:18`), whose last reader is `user={$user}` on `<ModelMenu>` (`:374`; `model?.user` elsewhere is not the store); `hideModelHandler` (`:137-167`). `updateModelById` keeps other callers (`admin/Settings/Models.svelte`, `routes/(app)/workspace/models/edit/+page.svelte`), so `src/lib/apis/models/index.ts` is not touched. Come: the imports `Pencil` and `GarbageBin` from `../icons/`.
  - **The dimming of a hidden row goes too.** The row's class holds `model?.meta?.hidden ? 'opacity-50 dark:opacity-50' : ''` (`:269`), the page's last reader of `meta.hidden`. `design.md` § Decisions → No hidden agents says the agent center does not read the key, and the spec's scenario "A hidden flag is ignored" requires that such a row looks like any other; the list returns rows as stored, so a row hidden before and not saved since would otherwise stay dimmed until its next save. The expression is removed; the pull request names it. Proven by the static check only: the fixtures cannot store the key, because create drops it.
  - **Stay:** `toast`, `goto`, `_models`, `getModels`, `config`, `settings`, `Tooltip`, the enable switch, `deleteModelHandler`, the dialog, the row click and `shouldIgnoreRowClick` (its `[role="menu"]` entry is harmless and stays). Unused before and kept: `Sortable`, `mobile`, `groupIds`/`getGroups`.
  - **`ModelMenu.svelte` (130 lines) is deleted.** Its only importer is `workspace/Models.svelte`. The administrator's `admin/Settings/Models/ModelMenu.svelte` is another file and stays.
  - **i18n.** `Model {{name}} is now {{status}}` is used only by `hideModelHandler` and loses its last use: `npm run i18n:parse` removes it from each of the 64 locale files, one line each, and nothing else changes. `Hide Model`, `Show Model`, `More`, `Edit` and `Delete` keep other users. The parse is run on the untouched branch first (empty diff expected); any other change after the removal stops the group.
  - **Licence markers.** The page's two marked lines (the browser title and the fallback logo) are not touched; the pull request states that the diff contains no marked line.
  - **Type-check ceiling.** When `make typecheck` reports a count below 7686, `baseline.counts.typecheck_errors` in `constraints.yaml` is lowered to it in this pull request.

Estimated diff: about 260 lines as CI counts them (`git diff --ignore-all-space`): 130 for the deleted component, about 90 in `Models.svelte`, about 35 in the spec, 2 in `constraints.yaml`, 1 in `docs/agents/enforcement-notes.md`; locale files do not count.

Verify with:

- the red run against the unchanged page;
- `make verify-ui` (exit code, the lines of `agent-center` and `workspace-tabs`);
- `wc -l` of the page before and after (453 before), and its lint finding count before and after (3, expected 3 or fewer);
- the static check: no file imports `Models/ModelMenu.svelte`, the page holds no `hideModelHandler`, `updateModelById`, `EllipsisHorizontal`, `$user` or `meta?.hidden`;
- the locale diff (one key, one line per locale file);
- `make typecheck`, `make lint-scoped`, `make anti-drift`, `make fmt-check`, `make doc-gate`;
- `make test-frontend` as a regression run only.

Risk packs:

- Legacy compatibility — selected: edit and delete must still work from the entry, for a writer only. Covered by 30.1 and the characterisation of group 14.
- Config / project setup — selected: `npm run i18n:parse` and the type-check ceiling. Covered by the expected locale diff and `make typecheck`.
- Auth / permissions — selected, interface only: the controls stay inside the existing write-access block and no endpoint changes. Covered by the reader's-row check.
- Every other pack — not selected.

Suggested fixture level: compact - one deleted component and the controls of one page.
Minimal mergeable slice: atomic - the menu component can be deleted only when edit and delete have moved to the entry and hide is gone; the three happen in the same markup.

## 31. Agent center: page test for the list

Depends on: 27.

- [ ] 31.1 Add a Vitest file for `workspace/Models.svelte` with the API clients replaced: the list renders one card per returned agent; 全部 requests without `view_option` and 我的 with `created`; typing in the search box requests with the query; the pagination control requests the next page; an empty result shows the empty text. No production code changes. The pull request shows the page's line coverage from the Vitest invocation that `scripts/coverage-gate.sh` uses, restricted to the page; the number is information here and is gated in group 33.

Estimated diff: about 220 lines.

Verify with `make test-frontend`, `make typecheck`, `make lint-scoped`.

Risk packs:

- Legacy compatibility — selected: the test pins the page as groups 15 to 27 and 30 left it. Covered by 31.1 being green without a production change.
- Every other pack — not selected: a test file.

Suggested fixture level: compact - one test file.
Minimal mergeable slice: atomic - one test file for the list half of one page; the actions are group 32.

## 32. Agent center: page test for the actions

Depends on: 31.

- [ ] 32.1 Extend the Vitest file of group 31: delete asks for confirmation and then calls the client and removes the card; a refused delete with dependents shows the confirmation and the confirmed request carries the confirmation; the enable switch calls the toggle client; the publish switch runs the access update through the flow; summon and edit navigate. No production code changes. The pull request shows the page's line coverage as in group 31, and it is 80% or more.

Estimated diff: about 250 lines.

Verify with `make test-frontend`, `make typecheck`, `make lint-scoped`.

Risk packs:

- Legacy compatibility — selected: the test pins the actions of the page. Covered by 32.1 being green without a production change.
- Every other pack — not selected: a test file.

Suggested fixture level: compact - one test file.
Minimal mergeable slice: atomic - the cases of the actions in one file; the list cases merged with group 31.

## 33. Agent center: rename the page file

Depends on: 32.

- [ ] 33.1 Move `workspace/Models.svelte` to `workspace/AgentCenter.svelte` and its test with it, and change the import in `src/routes/(app)/workspace/models/+page.svelte`. From here the gates treat the page as a file the fork added (`scripts/change-scope.sh` reports a renamed path as added): 80% line coverage, no lint finding, at most 800 lines. If the page is above 800 lines when this group starts, stop and report.
- [ ] 33.2 `make coverage-gate PART=frontend` passes for the new path. If it does not, add the missing cases to the test file in this pull request.
- [ ] 33.3 Clear the lint findings that `make lint-scoped` reports for the new path. The page has seven today (four unused variables, one constant condition, one `any`, and the line ceiling); the groups before this one remove most of them with the code they delete. Fix what is left in place; if a finding needs more than a local edit, stop and report it.
- [ ] 33.4 Correct the paths where documents name the old file: `docs/plans/2026-12-08-agent-platform.md`, the decision records `2026-12-11-agent-list-community-surfaces-removed` and `2026-12-11-agent-center-in-place` (group 18), and any other place a search for `workspace/Models.svelte` under `AGENTS.md` and `docs/` finds then.

Estimated diff: about 60 lines once git pairs the old and the new path (20 for the move, 40 for lint and documents); show `git diff --stat -M` in the pull request.

Verify with `make test-frontend`, `make coverage-gate PART=frontend`, `make typecheck`, `make lint-scoped`, `make anti-drift`, `make verify-ui`, `make doc-gate`, `make decisions-verify`.

Risk packs:

- Config / project setup — selected: the coverage and lint scope of a renamed file. Covered by `bash scripts/change-scope.sh --status` for the new path, `make coverage-gate PART=frontend` and `make lint-scoped`, all shown in the pull request.
- Legacy compatibility — selected: the page behaves as before. Covered by the moved test and `make verify-ui`.
- Documentation — selected: paths in documents and in a decision record. Covered by `make doc-gate` and `make decisions-verify`.
- Every other pack — not selected.

Suggested fixture level: compact - a file move and local lint fixes.
Minimal mergeable slice: atomic - a move cannot be split, and the lint findings have to be gone in the pull request that makes the gate count them.

## 34. Run-time reader of `meta.skillIds` (follow-up #1103)

Depends on: 4.

- [ ] 34.1 The server reads the model's stored `meta.skillIds` with the publish rule's own reading (`specs/webui-agent-publish-rules`, "The server reads an agent's native Skills as the publish rule does").
  - **One reading, not two.** `backend/open_webui/utils/agent_publish.py` already holds it: `_distinct_ids` (a non-list names nothing; only non-empty strings count; distinct, in order). It becomes a public name of that module (`distinct_ids`; the definition and its three uses in the module follow the rename, no test or document names it) and the middleware calls it. No second copy, no new module.
  - **The one production change in the middleware.** `backend/open_webui/utils/middleware.py:2733-2737` builds `skill_ids` from three sets; the middle one becomes the set of `distinct_ids(<the model's meta.skillIds>)`; the statement may be reshaped (for example the agent's ids in a local, then a one-line union) as long as the three sources and the sorted, distinct result stay. The request's own `skill_ids` and the ids mentioned in messages are read as before. A model entry without `info` or without `meta` behaves as before, and the entry is not written to.
  - **The file may not grow.** `middleware.py` has 6400 lines and is over the ceiling: the change, its import included (isort puts it on its own line), is net zero lines or fewer (`git diff --numstat`), and `make lint-scoped` reports no new violation for it. `agent_publish.py` keeps 100% line coverage.
  - **The test reaches the middleware, not only the helper.** New module `backend/open_webui/test/utils/test_middleware_skill_ids.py`. It calls `process_chat_payload` of `open_webui.utils.middleware` far enough to reach the Skill load and records the `ids` argument of `Skills.get_skills` (`open_webui.models.skills.Skills.get_skills`, replaced by a recorder; the recorder may end the call with its own sentinel exception, and the request names a known id `K` in `skill_ids` unless the case says otherwise, so the load runs in every case). Whatever stands between the entry of the function and the Skill load is satisfied with the smallest fakes that work; nothing of the function under test is replaced. Cases, one parametrized test: `skillIds` as a dict whose key is a Skill id; as a string; `None` as the whole value (today `set(None)` raises); as a list holding an id with `None`, a number, an empty string and a nested list; as a list of two ids with one named twice; an empty list; the key absent; a model entry without `info` (the shape of an LLM without a row), which is also asserted unchanged after the call. Expected, the exact list the run time asks for: `[K]` for the dict, the string, `None`, the empty list, the absent key and the entry without `info`; `sorted([K, S])` for the entries case with the one id `S`; `sorted([K, A, B])` for the list `[B, A, B]` (two ids, one named twice, stored out of order, so a result that keeps the stored order fails). `K` differs from the dict's key and from every character of the string, and sorts before the agent's ids. The recorder keeps what it is given and the test asserts it is a list, so a set passed without sorting fails; a case with eight ids in reverse order makes a list in hash order fail in all but a negligible share of runs. A case with one id in two sources (`skillIds` is `[K, A]`, expected `sorted([K, A])`) holds the distinct result: concatenating the sources instead of uniting them fails it. Cases added in the second fix pass, each for a weakened form of the statement that still passed: a message mentions `K` while the request names it too (a mentioned id named by another source appears once, in sorted position); the request names an id that sorts after the agent's (a result that keeps the request's ids first fails); the request has no `skill_ids` key, and has `skill_ids: null` (the agent's ids are still asked for); and after every call the request no longer holds `skill_ids`. One more case, added after the code review: a message mentions a Skill `M` (`<$M|label>`) while `skillIds` is a list of `A`; expected `sorted([K, A, M])`, so dropping the mentioned ids fails.
  - **Evidence that the test holds the middleware line.** With `middleware.py` restored to `set(model…get('skillIds', []))` the dict case and the string case fail and the `None` case and the nested-list case raise `TypeError`; shown in the pull request, then restored. A test that passes under that mutation is not accepted: if `process_chat_payload` cannot be reached with reasonable fakes, the implementer stops and reports instead of testing the helper alone.
  - **Not changed, reported only.** The request's own `skill_ids` goes through `set(...)` as before: no rule depends on it, and a malformed value there is an error of that request. The merged list is stored in `metadata['skill_ids']` (`middleware.py:2834`) and replayed as a request's `skill_ids` by timers (`utils/timers.py:109`) and subagents (`utils/subagents.py:321`); a timer saved before this change may still carry an id that came from a dict key, which loads only what the reader may read. The pull request says so. How the run time iterates `meta.knowledge` when it is not a list (`middleware.py:2580` and what follows; the two comments on #1103 already describe it) is reported in the pull request; no change.
  - **Decision record.** `docs/decisions/implemented/feature/2026-12-10-agent-publish-rules.md` gains one line where it states that malformed values name nothing: the run-time reader of `skillIds` uses the same reading (#1103).

Estimated diff: about 90 lines (test 70, production 6, record 1, renames 10).

Verify with the new pytest module, `open_webui/test/utils/test_agent_publish.py`, `make lint-scoped`, `make coverage-gate PART=backend`, `make anti-drift`, `make decisions-verify`, `make smoke` (the CI job "Runtime smoke" on the pull request's head). No smoke file calls the chat completion route, so smoke never runs `process_chat_payload`: it shows that the backend starts with the new import in `middleware.py` (no import cycle, no import-time error) and that the existing routes still answer. The new pytest module is the only test of the Skill load, and the pull request says so.

Risk packs:

- Auth / permissions — selected: a published agent may not carry a private Skill; the rule and the reader must agree on what a value names. Covered by the dict and string cases and the mutation above.
- Error handling / rollback / partial outputs — selected: a nested list or `null` among the entries raised `TypeError` for every chat with that agent. Covered by the entries case.
- Legacy compatibility — selected: a list of ids loads the same Skills as before; the request's `skill_ids` and mentioned ids are untouched. Covered by the list case and the known id of the request in every case.
- Resource limits / large input / discovery — not selected: no new query; the id list can only shrink.
- Concurrency / shared state — not selected: no state.
- Every other pack — not selected.

Review focus: the readers of the merged ids after the changed line (`metadata['skill_ids']`, timers, subagents). No other backend code reads `meta.skillIds` at run time. The chat page does (`Chat.svelte:1076-1083`) and sends what it reads as the request's own `skill_ids`; that reader and the `models.default_metadata` merge are not changed here and go to a follow-up issue.

Suggested fixture level: expanded - `process_chat_payload` handles every chat request, and the change is on the Auth and Legacy packs.
Minimal mergeable slice: atomic - the rename, the call and the test that holds the call.

## 35. File items on a published agent: the accepted risk (follow-up #1104)

Depends on: 5.

- [ ] 35.1 Record the owner's decision of 2026-12-10 (#1104, option A): a `file` item of `meta.knowledge` stays unchecked by the publish rules, and what follows is an accepted risk. No code changes.
  - **`design.md` § Risks / Trade-offs** gains the entry. It names the download through `GET /api/v1/files/{id}/content` and not only chat retrieval, the case of a file the saver reads through someone else's knowledge base, and the limit of the decision (a file item filled in by `models.default_metadata` is not covered, #1116).
  - **`docs/agent-platform-permissions.md`** gains a subsection in the operator's words, placed before the check: which editor controls attach a file to an agent, who can then read it and how, whose files can be attached, and that nothing in the system stops or warns.
  - **`docs/decisions/implemented/feature/2026-12-10-agent-publish-rules.md`** gains the decision, the two options not taken and the consequence.
  - **Labels read from the code.** The editor's 「知识库」, 「选择知识」 and 「上传」, and the groups 「文件」 and 「文件集」 of the selector, are quoted as `src/lib/i18n/locales/zh-CN/translation.json` renders the visible keys of `src/lib/components/workspace/Models/Knowledge.svelte` and `Knowledge/KnowledgeSelector.svelte`. An `aria-label` is not a visible label.
  - **Not changed.** The spec scenario "A file item is not checked" already states the behaviour.

Estimated diff: about 15 lines outside this change.

Verify with `make doc-gate`, `make decisions-verify`.

Risk packs:

- Documentation — selected: the three texts are the deliverable. Covered by the claims quoted in the pull request, each with the code line it rests on, and `make doc-gate`.
- Auth / permissions — not selected: no behaviour changes; the texts describe the inherited access check.
- Every other pack — not selected: Markdown only.

Suggested fixture level: none - documentation only.
Minimal mergeable slice: atomic - one decision, recorded in the three places that state the publish rules.
