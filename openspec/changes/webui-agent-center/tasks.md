# Tasks

Every task group is one module and one pull request. A group that changes what the user sees carries its browser check, because `AGENTS.md` requires `make verify-ui` evidence in the same change as a UI change. Groups name the task groups they depend on. Tests are written first and shown red before the change; a characterisation is shown green before a move.

Rules that hold for every group:

- **Files that may not grow.** `backend/open_webui/routers/models.py` (988 lines), `src/lib/components/workspace/Models.svelte` (940), `src/lib/components/workspace/Models/ModelEditor.svelte` (1074), `src/lib/components/admin/Settings/Models.svelte` (1261) and `src/lib/components/chat/ModelSelector/Selector.svelte` (1302). A group that edits one shows its line count before and after. `scripts/lint-scoped.sh` fails a modified inherited file only when it is above the 800-line limit and longer than it was at the fork's base (940 lines for `workspace/Models.svelte`). That page has been below 800 since group 15 (427 lines after group 30), so the gate no longer refuses lines added to it and would only fail above 940. Until group 33, when the renamed file falls under the 800-line gate, staying within 800 is this rule's to keep: a group that adds lines to the page states how many and why.
- **Diff gate.** Added plus removed lines stay within 400, tests and documents included; `src/lib/i18n/` and `openspec/changes/` do not count. Each group states its estimate; a group that finds itself above the gate stops and reports instead of asking for a label.
- **Same files.** Groups 1 to 9 edit `utils/agent_publish.py` or `routers/models.py`; groups 15 to 18, 21, 22, 26, 27, 30 and 33 touch `workspace/Models.svelte`, and groups 31 and 32 test it; groups 19, 20, 23, 25 and 28 edit `ModelEditor.svelte`. On a conflict, rebase; regenerate `src/lib/i18n/` with `npm run i18n:parse`, never merge locale files by hand.
- **Browser specs share one stack and run in parallel.** A spec creates rows only through `e2e/agent-fixtures.ts` (group 14), under its run prefix, and narrows the page by that prefix before it counts anything, apart from the tab-count poll of `workspace-tabs.e2e.ts` (group 14), which `design.md` § Agent center allows. It collects console and page errors through the same fixtures and ends with none, apart from the refusals it declares (group 23). The specs of the OCU run that groups 19, 28 and 36 add create no row that another spec counts; they use the fixtures of that run, and the same collector, which group 14 moves into `e2e/agent-fixtures.ts`.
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

One pull request: a trial count by CI's formula (`.github/workflows/ci.yml:289-291`) gives about 293 lines. Above 400 the work stops and reports; the fallback cut is at the end of the group.

**The page today** (`workspace/Models.svelte`, 341 lines).

- The entry element `:229-247`: its class adds `cursor-pointer` for a writer (`:230-232`); `id="model-item-{model.id}"` (`:233`), `role="button"` (`:234`), `tabindex` 0 for a writer and -1 otherwise (`:235`); a click handler that goes through `shouldIgnoreRowClick` (`:78-80`) to `openModel` (`:72-76`, writers only) (`:236-239`); a keydown handler for Enter and Space (`:240-246`).
- The card's slot content `:249-311`: two wrapper divs and, under `{#if model.write_access}` (`:251-309`), 编辑 (`:252-265`: a tooltip, a button with `aria-label` `Edit`, `openModel(model)`), 删除 (`:267-281`: sets `selectedModel` and `showModelDeleteConfirm`), and the enable switch (`:283-308`): a wrapper `<button>` whose only job is to stop the click from reaching the entry, a tooltip reading `Enabled` or `Disabled`, and `Switch` with `bind:state={model.is_active}`, whose change calls `toggleModelById` without awaiting or catching and then refreshes the `_models` store.
- The delete dialog `:151-156` and `deleteModelHandler` `:109-128` (delete, the toast, page 1, the list read again).
- `Tooltip`, `Switch`, `Pencil` and `GarbageBin` are imported for the slot content only (`:29,30,32,34`).

- [ ] 22.1 Move the three controls into `AgentCard.svelte` and add 召唤, test first.
  - **The card's props:** `onEdit: () => void`, `onDelete: () => void`, `onActiveChange: (isActive: boolean) => void`, required, callback props as the workspace components use them (`common/TagSelector.svelte:14`); not `onToggle`, since group 26 adds the card's publish switch.
  - **The controls block** replaces `<slot />` (`AgentCard.svelte:143`) as the card's fourth top-level node; the card still has no root element, and the comment at `:38` says so. One `div.ml-2.flex.shrink-0.items-center.gap-1.5.self-center` holding, in order:
    - 召唤, for every caller, only while the agent is active: `{#if model.is_active}<a href={`/?models=${encodeURIComponent(model.id)}`}>{$i18n.t('Summon')}</a>{/if}`, a text link with the classes `shrink-0 text-[0.6875rem] leading-5 text-gray-500 hover:underline`;
    - under `{#if model.write_access}`: 编辑 (`on:click={onEdit}`), 删除 (`on:click={onDelete}`), and the tooltip with `<Switch state={model.is_active} on:change={(e) => onActiveChange(e.detail)} />`.
    - No `bind:` on the card's prop: the card writes nothing into `model`. No wrapper button around the switch and no `preventDefault` or `stopPropagation`: nothing above the controls handles clicks any more.
  - **Vitest**, the card mounted directly as `PublishSwitch.test.ts:42-46` mounts its component; `test/AgentCardHost.svelte` is deleted with its last user (header rule "last caller").
    - Red on the unchanged card: 召唤 is `/?models=team%2Fa%20b` for the id `team/a b` and absent for an inactive agent; a reader gets 召唤 and no button; a writer's 编辑, 删除 and switch each call their callback once (the switch reports after a tick: `vi.waitFor`, `onActiveChange` called with `false`); no root: four top-level children, the fourth holding the link and three buttons, and no element with an id beginning `model-item-`.
    - A characterisation, green on the unchanged card: a click on the name, the description, the author or the avatar calls none of the callbacks. Shown to bite by a mutation that puts `on:click={onEdit}` on the text block.
    - Further mutations, each restored: the `is_active` condition of 召唤 dropped; the `write_access` condition dropped; the address not encoded.
    - Added after the first code review, a characterisation of the moved switch: on an inactive writer's card the switch's tooltip reads `Disabled` and a click reports `true` once and nothing else; on an active card the tooltip reads `Enabled`. Shown to bite by mutations: the reported state fixed to `false`; the two tooltip texts swapped; the tooltip removed; the reported state inverted.
    - Existing cases to change: the host import (`AgentCard.test.ts:7-8`); "no `a` in the card" (`:81`) becomes "the name is not inside an `a`"; the no-root case (`:129-135`) as above. The hidden-agent equality case (`:119-127`) stays, comparing with the switch's ids made equal: the switch's thumb gets an id per mount from bits-ui, the only difference between two mounts.
- [ ] 22.2 Wire the callbacks in `workspace/Models.svelte` and remove the click on the body.
  - **The entry** becomes `<div class="group flex min-h-8 w-full items-center gap-2 overflow-hidden rounded-xl px-2 py-1 text-left" id="model-item-{model.id}">`: no role, no tabindex, no handlers, no `cursor-pointer`. Inside it `<AgentCard {model} onEdit={() => openModel(model)} onDelete={…} onActiveChange={(isActive) => toggleAgent(model, isActive)} />`, the delete callback setting `selectedModel` and `showModelDeleteConfirm` as today.
  - **`toggleAgent(model: { id: string }, isActive: boolean)`** replaces the list item (`models = models.map((m) => (m.id === model.id ? { ...m, is_active: isActive } : m))`, with the page's `models` (`:53`) typed as a list of the card's `model` type or null: typing `m` alone leaves an implicit-any error on `models` inside the function; with the type, five errors of the page go and the type-check count falls from 7656 to 7652), so the card shows 已禁用 and drops 召唤 without the list being read again, then keeps today's request and `_models` refresh as they are.
  - **A failed toggle keeps today's behaviour, and that is not this group's to change:** the request is neither awaited nor caught (`:296-305`), so after a failure the switch and the marks show the requested state until the next read of the list; the endpoint flips the state rather than setting it (`routers/models.py:730-776`). Recorded as a follow-up issue.
  - Deleted: `shouldIgnoreRowClick` and the four imports. Kept: `openModel`, the dialog, `deleteModelHandler`. The page's lint findings stay 3; the gate compares the page with the fork's base and would not catch an import left unused (`scripts/lint-scoped.sh:93-100`), so the review does. About 275 lines after.
  - Run `npm run i18n:parse`: first on the untouched branch (an empty diff expected), then after the change (one line in each of the 64 locale files). This task owns the key `Summon` 召唤, value in zh-CN only.
- [ ] 22.3 Change and extend `e2e/agent-center.e2e.ts`; no new test and no new row.
  - **Assertions this group makes false, and their new form:** the census of a writer's entry, four buttons (`:127-135`), becomes three (编辑, 删除, the switch; the wrapper button is gone) and one 召唤 link; `#model-list a` count 0 (`:290-291`) becomes three, each entry's only link having the address `/?models=` plus its encoded id; the reader's entry (`:189-195`) gains: no button, and 召唤 with its address; "a writer's click on the name opens the editor" (`:353-358`) becomes "does nothing", with the three-second observation (`:341-350`) in one local helper used for each click, since the duplicate scan reads `e2e/`. The member test keeps its timeout of 120 s (`:210`): the observations add about six seconds and the editor is no longer loaded there; it is raised only if a run shows the need, with a comment naming the cause, and the pull request reports the test's duration.
  - **The id with a slash and a space:** in the member test the published agent's tag becomes `team/a b`. The create route checks only the id's length (`routers/models.py:95-96,270-274`); the entry's selector quotes the id; cleanup sends the id in JSON; the search matches the name, which keeps the prefix.
  - **Order at the end of the member test:** (1) the reader's click on a name, the writer's click on their own agent's name, and the writer's click on its 无描述 each leave the address alone for three seconds; (2) on the member's own agent: 召唤 is there; the switch is clicked, the toggle request answers 200 (the wait registered before the click); then, soft: the mark 已禁用 and no link in the entry; the stored `is_active` is false; screenshot `agent-center-actions.png`, taken with transitions ended, since the switch's 150 ms transition would still show it on; (3) last, after a hard visibility check: 召唤 on the published agent arrives at `/?models=` plus `encodeURIComponent` of its id. The address is asserted, then the chat input `#chat-input` is awaited (the readiness the spec already uses at `:67`), and only then the member's errors are checked: the jump is client-side, so the address changes at once and the chat page's start-up runs after it. The chat page reads `models` or `model` from the address (`chat/Chat.svelte:2087-2106`) and does not rewrite it; by reading, an active agent is in the member's model list whether or not its LLM is served (`utils/models.py:208-240`). A console or page error on the chat page is that page's defect, outside this issue: the work stops and reports it, and it is not filtered.
  - **Delete** is already held by the administrator's test (`:166-176`); it is not written a second time. Unchanged: the Shift block, the edit and delete cases, the pagination test.
  - **Red and green.** On the unchanged page the soft checks for the census, 召唤 and the links fail, and the first hard failure is the writer's click on the name (it opens the editor today); the disable and summon steps are not reached then. What is green before the change is shown to bite by mutations, each restored: the card without the `is_active` condition (the entry keeps its link after disabling); `toggleAgent` without replacing the item (report whether 已禁用 still appears); the address not encoded.
  - **Matrix.** The "Agent center" row of `docs/agents/verification-matrix.md` names "name click" and "cards: no link", which become false: reworded in place within the widths 164 and 183.

Estimated diff: about 293 lines by a trial count (the page 100, the card 44, its test 58, the host 7, the spec 82, the matrix 2), about 340 with a margin; as built 339 (the page 101, the card 44, its test 86, the host 7, the spec 97, the matrix 2, the ceiling 2). **Fallback cut above 400:** first the code, the Vitest cases, the host's deletion and the browser assertions that must change to stay green or that prove 召唤; second the disable case, the click on 召唤 with the slash id, the description click, the screenshot and the matrix. 召唤 lands in the first.

Gates, as the scripts have them: the card, an added file, has no lint finding, at most 800 lines (`scripts/lint-scoped.sh:89-91`) and 80% line coverage (`scripts/coverage-gate.sh:34,75`); the page, inherited, fails on a rise of its findings (`:100`); `make typecheck` may not exceed 7656, and the ceiling is lowered if the count falls.

Licence markers: the card's avatar block and the page's title are not touched; the count stays 109; the pull request states that its diff contains no marked line.

Verify with `make test-frontend`, `make coverage-gate PART=frontend`, `make typecheck`, `make lint-scoped`, `make anti-drift`, `make fmt-check`, `make verify-ui`, `make doc-gate`.

Risk packs:

- Auth / permissions — selected: write controls only for writers, in the interface. The server refuses a caller who may not write on toggle and delete (401) and on update (400) (`routers/models.py:730-776,934-965,796-810`). Covered by the reader and writer cases of 22.1 and 22.3.
- Legacy compatibility — selected: edit, delete and enable keep working after they move; one way of opening the editor is removed. Covered by 22.3.
- Every other pack — not selected.

Must preserve: 编辑 opens the editor of that agent; 删除 asks, deletes on confirmation with the toast and leaves the agent on cancel; the switch enables and disables and refreshes the model store, with its tooltip; a reader gets no write control; exactly one `[id="model-item-<id>"]` per entry, outside the card; the card has no root element; a keyboard user reaches the editor through 编辑, a native button.

Removed on purpose: click, Enter and Space on the entry and the entry as a focus stop; `role="button"` and `cursor-pointer` on it; the wrapper button around the switch, a tab stop that did nothing.

Review focus: 召唤 is encoded, depends on `is_active` and not on `write_access`; the card writes nothing into `model`; the page keeps no handler on the entry and the card no `<slot`; the marker lines are unchanged.

Suggested fixture level: expanded - three working controls cross a component boundary and one click path is removed.
Minimal mergeable slice: atomic - the controls move from the slot in one step; a card with some controls inside and some in the slot would need the slot and the callbacks at once.

## 23. Publish flow: refusal dialog

Depends on: 2, 20.

Three pull requests: a trial count by CI's formula (`.github/workflows/ci.yml:289-291`) gives about 507 lines for the group. 23A is test infrastructure and a characterisation; 23B is the reader, the dialog, the flow and their use; 23C is the names an agent's own data carries, the edit page's browser case and the checks after closing. Each part states its estimate; above 400 the work stops and reports.

**The refusal on the wire.** `AgentPublishBlocked` (`backend/open_webui/utils/agent_publish.py:55-60`): status 400, body `{ detail: { code: 'agent_publish_blocked', message, missing } }`. Each entry is built by `_finding` (`:63-67`): `agent_id`, `kind`, `id`, `reason`, `owned`, and `name` only when `owned` is true. The kinds are `llm`, `agent`, `skill`, `uploaded_skill`, `knowledge`; the reasons `unpublished`, `not_found` (every kind) and `self` (kind `agent` only). `name`, when present, is a string. `missing` is ordered chain, members, Skills, uploaded Skills, knowledge (`:223-229`); a sample body: `backend/open_webui/test/routers/test_models_access_update.py:102-108`. Not this group's refusal: status 409 with `detail.code == 'agent_has_dependents'` (`:296-302`; group 25).

**What the clients throw** (`src/lib/apis/models/index.ts`): `createNewModel` throws `err.detail` (`:208`); `updateModelById` throws the parsed body (`:313`), as does `updateModelAccessGrants` (`:348`); `deleteModelById` throws `err.detail` (`:380`). All four log the whole parsed body with `console.error`. The dialog does not show the server's `message`: the spec asks for the list by kind and reason. The callers of group 29 show the message through `getErrorMessage` (`src/lib/apis/openai/index.ts:3-14`), which reads both shapes.

**The pages today.** The create page (`src/routes/(app)/workspace/models/create/+page.svelte`) catches the error and toasts `${error}` (`:46-49`), which reads `[object Object]` for the refusal. The edit page does not catch: `updateModelById` throws (`edit/+page.svelte:39`), the throw reaches `await onSubmit(info)` in the editor (`ModelEditor.svelte:368`), escapes `submitHandler`, and the save button keeps spinning. The edit page's handling of every other error, the 409 among them, is not this group's to change: a follow-up issue records it, and group 25 takes the 409.

**The baseline stack serves no model** (`backend/open_webui/utils/models.py:178-206`): an LLM row without a provider entry never reaches `/api/models`, so the create page's base-model selector is empty, and create clears a base model that is not listed (`ModelEditor.svelte:411-424`) and stops at `:247-251` before any request. The create case therefore adds the LLM to the page's answer of `/api/models` (a stub of a dependency, not of the 400 under test), as `e2e/ocu-controls.e2e.ts:66-75` shapes an entry. Create checks neither the existence nor the readability of the base model (`routers/models.py:261-313`).

**Who can be refused, and what the entry shows.** A member made by `addMember` holds `sharing.public_models` (`scripts/dev-env.sh:79-87`), so the wildcard survives the grant filter (`agent_publish.py:246-252`) and the rule runs. An LLM row can only be made by an administrator, through access update (`routers/models.py:874-889`; a member's create without `base_model_id` answers 401, `:286-291`), so the member never owns it: the entry has `owned` false and no `name`, and the dialog shows the LLM's **id**.

- [ ] 23.1 (23A) Declared refusals in the fixtures, the rows and the model list, and the create case as a characterisation.
  - **Probes first, before any other work; each stops the work and is reported if it fails.** (1) With the LLM added to `/api/models` for the page, the create page's selector offers it as `[role="option"][data-value="<id>"]`, and a `POST /api/v1/models/create` is sent (found: yes; the clearing at `ModelEditor.svelte:411-424` sits under `if (model)` and does not run on the create page). (2) On a refused create today: the count and the exact text of the console lines (by reading, the browser's `Failed to load resource: the server responded with a status of 400` at the create address, and the client's log of the body, whose text Playwright builds from the argument previews: `{detail: Object}` is the guess, the run decides), and that no page error is logged. (3) On a refused save on the edit page today: whether the escaped rejection is logged as a page error, and its text. The observed texts are written into the fixtures as constants and reported. **Found:** a refused create logs two console errors and no page error: the resource line at `/api/v1/models/create` and the client's `{detail: Object}` from `src/lib/apis/models/index.ts`; the toast reads `[object Object]`, the button is enabled again, nothing is stored. A refused save on the edit page logs the resource line at `/api/v1/models/model/update`, the client's `{detail: Object}`, and a page error `Object`; no toast, the button stays disabled, the stored grants stay `[]`. The page error has no user in 23A; 23C adds no constant for it either: on 23B's code a refused update logs no page error (the flow catches the rejection), and the list form of the collector already fails every page error.
  - **The collector.** `collectErrors(page, rejectedPath?)` (`e2e/agent-fixtures.ts:14-30`) allows the 400 resource line at one pathname, counted by the returned check; it is called 20 times in 7 files (`ocu-skill-display-name.e2e.ts` 4, `ocu-skills.e2e.ts` 5, `agent-center.e2e.ts` 5, `workspace-tabs.e2e.ts` 2, `agent-publish.e2e.ts` 2, `ocu-selector-kinds.e2e.ts` 1, `ocu-agent-editor-bindings.e2e.ts` 1). Its second parameter becomes `rejected?: string | DeclaredRefusal[]`, with `type DeclaredRefusal = { status: number; path: string; times: number }`, local to the fixtures file until a spec imports it (`Refusal` is taken: `e2e/ocu-wire-rows.ts:185`). The string form behaves exactly as today. With a list, the check asserts: for each declaration exactly `times` resource lines of that status whose `location().url` has that pathname; exactly the sum of `times` client lines of the pinned text; no other console error and no page error. The list form's check takes no count. The check stays synchronous. The client line found by the probe becomes a constant `MODEL_CLIENT_LOG` in the fixtures file.
  - **The rows.** `addLlm(api, id, grants)` makes an LLM row through access update; `publishLlm` calls it with the wildcard grant, and its callers do not change. `offerLlms(page, ids)` routes `/api/models` (a predicate on the pathname), fetches the real answer and fulfils it with the entries appended to `data` (`getModels` reads `res.data`, `src/lib/apis/index.ts:59`); an entry is `{ id, name: id, info: { meta: { capabilities: {} } } }`, the shape of `e2e/ocu-controls.e2e.ts:70-72`.
  - **The create case**, added to the existing test of `e2e/agent-publish.e2e.ts` (`:59-179`; no second `test()`: the duplicate scan reads `e2e/`): the member's collector, built at `:98` and checked at `:171`, becomes `collectErrors(memberPage, [{ status: 400, path: '/api/v1/models/create', times: 1 }])` with `memberCheck()`; the private row is a new id `${prefix}-private`, made with `addLlm(api, privateLlm, [])` and added to the rows to clean up, while `llm` (`:70`) stays the public row of the existing steps; `offerLlms(memberPage, [privateLlm])` before the `goto` at `:100`. The case runs after the existing steps (`:170`). Then: the create page; the name `${prefix} new` filled, which gives the id `${prefix}-new` (`ModelEditor.svelte:66-73`: whitespace to `-`, lower case, other characters dropped); the base model chosen through `#model-selector-workspace-base-model-button` and its option, after a hard visibility check of the option (without the stub the click would wait out the test's timeout and the cleanup with it); the switch on; the wait for `POST /api/v1/models/create` and a wait for the client's console line both registered before the click on 保存并创建 (the response wait settles at the headers, the client logs after reading the body, and the check is synchronous); the answer is 400; the address is still the create page; `GET /api/v1/models/model?id=` for the would-be id answers 404 as the administrator; the would-be id goes to the agents to clean up and to a new list `deleted` of `rows`, since `cleanUp` accepts the answer for a missing row only for ids in `deleted` (`e2e/agent-fixtures.ts:127-145`). **Green on today's code**: it characterises the refusal and that nothing is stored; the toast `[object Object]` is today's defect and is not asserted either way.
  - **The allowance swallows nothing**, shown by mutations in the working tree, each restored: `times: 2` for the one refusal fails; the refusal left undeclared fails; an extra `console.error('x')` in the create page's catch fails.
  - **Matrix.** The "Agent publish" row of `docs/agents/verification-matrix.md` says "no refusal", which becomes false: reworded in place within the widths 164 and 183.
  - Estimate: about 90 to 115 lines (the fixtures 55, the spec 30 to 55, the matrix 2); as built 123 (the fixtures 71, the spec 50, the matrix 2). A tests-only part with nothing red: the three mutations are its proof, as in group 19. Gates: `make lint-scoped`, `make anti-drift` (jscpd reads `e2e/`; knip does not: `knip.json` has `project` `src/**`, so an unused fixture export is the review's to catch), `make fmt-check`, `make doc-gate`, `make verify-ui` (every caller of the collector, in the baseline and the OCU run, still passes).
- [ ] 23.2 (23B) The reader, the dialog and the flow, each with its Vitest file first, and their use in the editor and the create page.
  - **Probes first:** whether a function exported by a legacy-mode component is reachable on the result of `mount()` in Vitest (else a host under `test/`); whether `common/Modal.svelte` needs the `focus-trap` mock of `layout/Sidebar/UserMenu.test.ts:15-26` and the `animate` stub of `:96-111` under jsdom.
  - **The reader**, in `src/lib/utils/agent-publish.ts`: `export type MissingEntry = { agent_id: string; kind: 'llm' | 'agent' | 'skill' | 'uploaded_skill' | 'knowledge'; id: string; reason: 'unpublished' | 'not_found' | 'self'; owned: boolean; name?: string }` and `export function missingOf(error: unknown): MissingEntry[] | null`. It reads `error.detail` when that is an object, else `error` itself, and returns `missing` if and only if `code === 'agent_publish_blocked'` and `missing` is an array. Cases: the body shape and the detail shape give the entries; another code with an array `missing` gives null; a string, `{ detail: 'text' }`, the 409 body in both shapes, the code without `missing`, the code with a `missing` that is not an array, a `TypeError`, `null` and `undefined` give null. Red comes from the missing export.
  - **The dialog**, `workspace/Models/PublishBlockedDialog.svelte`, wraps `common/Modal.svelte` (`size="sm"`, `bind:show`), which reports closing only by setting the bound `show` to false (Escape `:42-46`, a mousedown on the backdrop `:127-129`). Props: `missing: MissingEntry[]` and `onClose: () => void`. Local `let show = true` with `$: if (!show) onClose();`; a button `$i18n.t('Close')` sets `show = false`. Markup: `data-cy="publish-blocked-list"` (`ul`); one `data-cy="publish-blocked-entry"` (`li`) per entry, in order, holding `publish-blocked-kind`, `publish-blocked-name` (`entry.name ?? entry.id` in 23B) and `publish-blocked-reason`; the button `publish-blocked-close`. The labels are literal `$i18n.t('…')` calls in the component (the parser reads literal arguments of `src/**/*.{js,svelte}` only). The entries keep `owned` and `kind` for group 24's selection.
  - **Keys.** Reused: `LLM` 大模型, `Agent` 智能体, `Knowledge` 知识库, `Unpublished` 未发布, `Close` 关闭. New, values in zh-CN only, as the owner decided them on 2026-12-11: the kinds `Skill` 技能 and `Uploaded Skill` 上传的技能; the reasons `Not found` 不存在 and `Lists itself as a member` 成员中包含自身; the title `These must be public before this agent can be published` 以下内容公开后，才能发布此智能体. The owner also decided that the server's message is not shown.
  - **Dialog cases:** every entry lists its kind and reason, over the five kinds and three reasons; the name is the refusal's `name`, else the id; the close button, Escape and a mousedown on the backdrop each call `onClose` once.
  - **The flow**, `workspace/Models/AgentPublishFlow.svelte`, legacy mode, exports `export async function run<T>(request: () => Promise<T>): Promise<T | undefined>`, reached through `bind:this` (precedent: `OfficeOpenPreflight.svelte:143,156`, bound at `WorkspaceArtifact.svelte:599`, called at `:87,91`). On an error with `missingOf(error)` it renders the dialog and awaits its close, then resolves `undefined`; any other error is rethrown unchanged. It is its own component because groups 24 to 27 call it from the card and the list page.
  - **Flow cases:** a resolved request returns its result and no dialog shows; the refusal opens the dialog, the promise stays pending until the close button, then resolves `undefined` and the dialog is gone; the 409 body is rethrown as the same object and no dialog opens (one shape: the rethrow does not depend on the shape, and the reader's cases hold both). The refusal case runs twice on one flow: a dialog left mounted after its close would never show a second refusal, and the save would never settle. Mutations: the rethrow dropped; resolving before the close; the dialog left mounted after the close.
  - **The editor** (`ModelEditor.svelte`, 1034 lines; base 1074; budget `design.md:138`): the import; `let publishFlow: AgentPublishFlow;` beside `loading` (`:45`); `await onSubmit(info);` (`:368`) becomes `await publishFlow.run(() => onSubmit(info));`; `<AgentPublishFlow bind:this={publishFlow} />` on a new line before `{#if loaded}` (`:491`), outside every block and not under `{#if preset}`, because the administrator's LLM settings page saves through the same `submitHandler`. Three lines more, 1037. `loading = false` (`:370`) runs after a closed dialog as after a success. The two licence markers (`:81-83`, `:604-606`) are not touched.
  - **The create page**: the import of `missingOf`, and `if (missingOf(error)) throw error;` before the toast in the catch (`:46-49`). The catch sits below the licence marker at `:36-38`: no marked line changes, the call above it is not re-indented or wrapped, and the pull request says so. The edit page does not change.
  - **After the change:** a success shows the toast and navigates, as today; a refusal opens the dialog, and after closing the user is on the same page with the input intact and the save button enabled; another error on the create page gives the same toast as today; on the edit page and on the LLM settings page nothing else changes.
  - **Browser**, the create case of 23.1 extended: after the 400, one `publish-blocked-entry` with kind 大模型, the LLM's id as its name and reason 未发布; the title; no toast reading `[object Object]`; screenshot `agent-publish-refused.png` (a visible change ships its screenshot); the close button; the dialog gone. Red on 23A's code (the toast, no dialog).
  - **Stated limit of 23B:** the edit page's refusal reaches the same `publishFlow.run` call; it is proven in the browser on the create page only, and for the flow by Vitest; its own browser case comes in 23C. The pull request says so.
  - Estimate: about 341 lines with the `animate` stub in both test files, about 315 without (the reader 49, the dialog 54 and 109, the flow 29 and 79, the editor 5, the create page 2, the spec about 14); as built 346 (the reader 22 and 36, the dialog 62 and 95, the flow 27 and 79, the editor 5, the create page 2, the spec 18). Found by the probes: an exported function is callable on the result of `mount()`; `Modal` needs the `focus-trap` mock and not the `animate` stub. The Vitest expectations are English keys: the test i18n returns keys. Gates: added files have no lint finding, at most 800 lines (`scripts/lint-scoped.sh:89-91`) and 80% line coverage (`scripts/coverage-gate.sh:34,75`); the editor and the create page may not gain findings (`:100`); the type-check ceiling is lowered if the count falls.
- [ ] 23.3 (23C) The names the agent's own data carries, the edit page, and the checks after closing.
  - **Names, the server rule.** A refusal entry carries `name` only when `owned` is true (`utils/agent_publish.py:63-67`); every `not_found` entry has `owned` false and no `name`. For kind `knowledge` the entry's `id` is the `id` of a `type == 'collection'` item of `meta.knowledge` (`:159-166`, `:228`). The middle fallback of the spec (`specs/webui-agent-publish-controls/spec.md:70`: the refusal's name, else the name the agent's own data carries, else the id) therefore fires for a knowledge base another user owns that the caller can read but that is not public, and for one that no longer exists. The other kinds carry no name in the agent's data and fall back to the id.
  - **Names, the code.** `run` gains a second parameter: `run<T>(request: () => Promise<T>, knowledge: Array<Record<string, unknown>> = [])`. A parameter and not a prop, because group 26 calls one flow from many cards, each with its own row's `meta.knowledge`. On a refusal the flow builds `names` (id to name) from the items with `type === 'collection'` whose `id` and `name` are both strings, as `_knowledge_ids` selects them, and passes it to the dialog, which gains the prop `names: Record<string, string> = {}` and shows `entry.name ?? names[entry.id] ?? entry.id`. `names` is component state, set beside `missing` in the catch and reset with it after the close. `type Flow` in `AgentPublishFlow.test.ts:19` gains the second parameter (`knowledge?: Array<Record<string, unknown>>`): svelte-check reads `src/**/*.ts`, and a call with two arguments against the one-parameter type is a TS2554. The editor's call (`ModelEditor.svelte:370`) becomes `await publishFlow.run(() => onSubmit(info), knowledge);`: one-way, the save payload unchanged, the tag at `:493` untouched and still outside `{#if loaded}`. The editor stays at 1037 lines; the pull request shows the count before and after (an acceptance criterion of #1086). Budget: `design.md:139`.
  - **Type-check.** `let knowledge = [];` (`ModelEditor.svelte:100`) is an implicit evolving `any[]` under `strict`, and the count sits at the ceiling 7652. Run `make typecheck` before and after the new reference. It is expected to rise by one: TS7005 is reported per reference, so `:370` adds one although `:256` and `:274` already reference the list. If it rises, annotate the declaration with the type `AgentBindings.svelte:11` uses for the same list, `let knowledge: Array<Record<string, unknown>> = [];` (one line, not a marked line), and lower the ceiling if the count falls.
  - **Licence markers** in `ModelEditor.svelte` are at `:83-85` and `:607-609`; the changed lines are `:370` and, if the annotation is needed, `:100`. `grep -rn "LICENSE covers" src | wc -l` stays 109.
  - **Vitest**, in the two existing test files (no new copy of the `focus-trap` mock, #1142).
    - Dialog: an entry without `name` whose id is in `names` shows that name; the refusal's own `name` wins over a different value in `names` for the same id (`name: 'GPT'` with `names: { 'gpt-id': 'Other' }` shows `GPT`); an id absent from both shows the id.
    - Flow: the item `{ id: 'k1', name: 'Handbook', type: 'collection' }` makes an entry `k1` without `name` show `Handbook`; `{ id: 'k2', name: 7, type: 'collection' }` shows `k2`, not `7`; `{ name: 'Legacy', type: 'collection', collection_names: ['c'] }` (the shape of `ModelEditor.svelte:446-451`, no id) and a file item `{ id: 'k3', name: 'File', type: 'file' }` raise no error. The refusal of this case carries the entries `k1`, `k2` and `k3` (kind `knowledge`, no `name`), shown as `Handbook`, `k2` and `k3`. Without the type filter `k3` shows `File`: that is the mutation's failure.
    - The server's message: the dialog receives only `missing` and `names`, so only the flow could show it. The flow's refusal case throws a body whose `message` is a distinctive string and asserts that `document.body.textContent` does not contain it.
    - Mutations: `names` ignored by the dialog; the order swapped (`names[id] ?? entry.name`); the flow not passing `names`; the type filter dropped (the file item then names `k3`); the flow rendering the message; and, owed from 23B's review, "the dialog kept but the promise resolved before the close" against the flow's pending assertion (`AgentPublishFlow.test.ts:66-67` should already kill it: run it, add a case only if it survives).
  - **The edit case**, in the same `test()` of `e2e/agent-publish.e2e.ts`, after the create case.
    - The agent: a member's agent created unpublished through the API on the same private LLM, with `meta: { knowledge: [{ id: `${prefix}-kb`, name: `${prefix} handbook`, type: 'collection' }] }`: a reference without a row (precedent `e2e/ocu-agent-editor-bindings.e2e.ts:40-43`; a real knowledge base would call the embedding function; `_verify_knowledge_file_access` checks only `type == 'file'`, `routers/models.py:107-109`; an unpublished create runs no publish rule). Its id goes to `rows.agents`.
    - The declared list becomes `[{ status: 400, path: '/api/v1/models/create', times: 1 }, { status: 400, path: '/api/v1/models/model/update', times: 1 }]` (`:106-108`): the update client posts to that pathname with the id in the body (`src/lib/apis/models/index.ts:285-313`) and logs the same client line, so exactly two `MODEL_CLIENT_LOG` lines are expected.
    - Steps: the editor through `openEditor` (`:41-45`); the switch `getByRole('switch', { name: '发布' })` on. The refused save does not use `save()` (`:48-61` expects 200): it registers `waitForResponse` on the pathname before the click on 保存并更新 and expects 400. The dialog then holds two entries in this order: 大模型, the private LLM's id, 未发布; and 知识库, `${prefix} handbook`, 不存在. The second is red on 23B's code, which shows `${prefix}-kb`. The order follows `_missing` (`utils/agent_publish.py:225` the LLM chain, `:228` knowledge); `not_found` comes from `:183-184`; 不存在 is `Not found`. Escape closes the dialog. The address is `toHaveURL(`${BASE_URL}/workspace/models/edit?id=${encodeURIComponent(id)}`)`; `storedGrants(own, id)` is `[]` (`routers/models.py:834-836` raises before `:839`). A hard `await expect(saveButton).toBeEnabled()` precedes the next save, because a click on a disabled button waits out the test's 120 s and the cleanup with it. Then the switch off, and a save answers 200 and navigates to `/workspace/models`. The list page then requests `/api/models`, which the `offerLlms` route serves: before the member's context closes, `await memberPage.unrouteAll({ behavior: 'wait' })` lets that handler finish, or the close disposes its response and the handler's rejection fails the test (seen in the first full run; reproduced with a delayed handler).
    - The kind, name and reason assertions of `:207-212` move into one local helper that the create case and the edit case call.
    - Mutations, each restored: `knowledge` not passed at `ModelEditor.svelte:370` (the second entry shows the id); an edit-only revert, `edit ? await onSubmit(info) : await publishFlow.run(() => onSubmit(info), knowledge)`, which leaves the create case green and fails the edit case at the entry count (a plain revert would fail at the create case first and prove nothing about the edit case).
  - **After closing on the create page.** The address check exists (`:222`). New: `expect(getByPlaceholder('模型名称')).toHaveValue(`${prefix} new`)`, and `expect(getByRole('button', { name: '保存并创建', exact: true })).toBeEnabled()` (`disabled={loading}` at `ModelEditor.svelte:983`, reset at `:372`). And one line for the owner's decision: `detail.message` of the response the case already holds (`created`) is not in the dialog's text.
  - **Matrix**, the "Agent publish" row of `docs/agents/verification-matrix.md`, reworded within its widths (164 and 183 display columns). Verify: "Playwright `agent-publish.e2e.ts`, zh-CN, public LLM row. Member: 发布 on, save, reopen, off, save; group grant: 访问 dialog and 发布 in step; refused create, edit". Evidence: "Screenshots in `.run/ui-evidence/`, only declared refusals logged; grants `user:*:read`, none, group kept; refusals: dialog lists them, none stored; not a caller who may not publish".
  - **Closing.** The pull request carries `<!-- intended-closing-issues: [] -->` as every part did (no closing keyword is used, so GitHub closes nothing; the issue is closed by hand after the merge) and states that the two browser cases of the issue's acceptance criteria are the create step and the edit step of one `test()`. No new i18n key.
  - Estimate: about 85 to 110 lines (production 8 to 12, Vitest about 35, the spec 40 to 55, the matrix 2); as built 169 (production 29, Vitest 62, the spec 74, the matrix 2, the ceiling 2): the first commit 158, the route wait 2, and after the review two display fixes, 9 (the dialog reads own keys of `names` only, so an entry whose id is `constructor` shows its id; an empty collection name names nothing, as the server's `label or key`). The annotation at `ModelEditor.svelte:100` was needed (7653 with the new reference alone) and removed four errors on that list: the type-check ceiling falls from 7652 to 7648. Besides `:256` and `:274`, `:275` and `:920` reference the list too.

Verify with `make test-frontend`, `make coverage-gate PART=frontend`, `make typecheck`, `make lint-scoped`, `make anti-drift`, `make fmt-check`, `make doc-gate`, `make verify-ui`.

Risk packs:

- Error handling — selected: a refusal must reach the dialog from both client shapes and never a raw toast; other errors must show as before. Covered by 23.1, 23.2 and 23.3.
- Public API — selected: the dialog reads the 400 body of group 1. Covered by the reader's cases.
- Config / project setup — selected: the console check learns an allowance; new keys. Covered by `make verify-ui` and the mutations of 23.1.
- Legacy compatibility — selected: a save without a refusal behaves as before; the collector's 20 call sites keep passing. Covered by the existing cases of `e2e/agent-publish.e2e.ts` and the full run.
- Every other pack — not selected.

Must preserve: a save without a refusal toasts and navigates on both pages; another error on the create page shows the toast it shows today; the administrator's LLM settings page saves as today; the string form of `collectErrors` and `publishLlm` behave as today for every caller; the three licence-marked places are unchanged; the save payload is unchanged by the names (the list is read, never written).

Review focus: the reader accepts exactly this refusal and not the 409; the flow rethrows every other error as the same object; the flow's tag is outside `{#if preset}`; the allowance is exact (status, pathname, count) and synchronous; the stub adds to `/api/models` and does not replace the 400; `names` fills only an entry without `name`, from collection items only; no new copy of the `focus-trap` mock.

Suggested fixture level: expanded - the error path of the create and edit flows changes for a public contract.
Minimal mergeable slice: three parts - infrastructure with a characterisation; the dialog with its callers and its browser proof; the names, the edit page's proof and the remaining checks. The reader, the dialog and the flow each need the next as their caller, so they stay together.

## 24. Publish flow: publish dependencies together

Depends on: 4, 5, 23.

Facts found before the work (2026-12-12), which the tasks below rest on.

- **The clients exist.** `getKnowledgeById` (`src/lib/apis/knowledge/index.ts:471`) and `getSkillById` (`src/lib/apis/skills/index.ts:175`) return the row with `access_grants`; `updateKnowledgeAccessGrants` (`knowledge/index.ts:649-680`, `POST /knowledge/{id}/access/update`) and `updateSkillAccessGrants` (`skills/index.ts:237-266`, `POST /skills/id/{id}/access/update`) replace the grants with `{ access_grants }` and answer the row as stored (`routers/knowledge.py:1206-1262`, `routers/skills.py:357-411`), so a wildcard grant the filter removed is visible in the answer. `setPublished(grants, true)` is acceptable to both as it is. Each client throws the server's `detail` string, and resolves `null` when the failure has no `detail` (a network error).
- **The grant filter** (`utils/access_control/__init__.py:220-297`) removes `user:*` grants from what a caller without the `public_*` permission saves, with status 200. It also removes every `anyone:*` grant for every caller, and named user and group grants when `access_grants.allow_users` or `allow_groups` is off for the caller (both default on). "The other grants are kept" therefore means: user and group grants, while those two permissions hold.
- **The refusal's entries** (`utils/agent_publish.py`): kind `skill` has the native Skill's id, from `meta.skillIds` (`:146`, `:195`); kind `knowledge` the id of a `type == 'collection'` item of `meta.knowledge` (`:159-166`). `owned` is true only when the row's owner is the caller, and only then is there a `name` (`:63-67`). The order is the LLM chain, the members, Skills, uploaded Skills, knowledge bases (`:225-228`). An unpublished agent may bind another account's private Skill by its id: no route checks it (`routers/models.py`), and for the caller that entry is `unpublished` with `owned` false.
- **The harness's member** holds `sharing.knowledge`, `sharing.public_knowledge`, `sharing.skills` and `sharing.public_skills` by the defaults of `scripts/dev-env.sh:79-87` (`smoke/agent-platform-permissions.hurl:55-70` asserts them). No browser case exists for a caller who lacks them; that side is Vitest's.
- **Creating a knowledge base under the harness** answers 200 in every case, because the embedding of its name and description is caught (`routers/knowledge.py:92-118`, `:330-335`). But the harness sets `RAG_EMBEDDING_ENGINE=openai` and no endpoint, so the call went to `https://api.openai.com/v1/embeddings` with the name and description as its content, without a total timeout (`env.py:593-597`). Measured on 2026-12-12: 0.63 s (a 401 from the outside host); 0.009 s with the endpoint on the closed loopback port `127.0.0.1:9`; 5.0 s with an unreachable address behind a local proxy. A stored retrieval configuration wins over the environment: a data directory keeps its endpoint until `make db-reset`.
- **Rows and cleanup.** A knowledge id is a server UUID (`models/knowledge.py:210`): only its name carries the run prefix, and the id is tracked. Deleting a knowledge base rewrites every model that references it (`routers/knowledge.py:1718-1734`): agents go first. A native Skill's id is chosen (`[a-z0-9_-]+`) and its `name` is unique (`models/skills.py:25`): both carry the prefix. Deletes: `DELETE /api/v1/knowledge/{id}/delete` (400 for a missing row), `DELETE /api/v1/skills/id/{id}/delete` (404).
- **Size.** The parts were first counted at about 460 to 545 lines by CI's formula, above the gate. The group is therefore cut in two: the infrastructure with a characterisation first (24.1, as built 206), then the visible change with all of its browser proof in one pull request (24.2, recounted at 450 to 520, above the gate with the label `diff-limit-exempt` by the owner's decision of 2026-12-12).

- [ ] 24.1 (24A) The harness's embedding endpoint, the fixtures for knowledge bases and Skills, the route wait, and the refusal as a characterisation. No product code.
  - **Probes first, before any other work; each stops the work when it fails.** Sequence: `make dev-stop`, `make db-reset`, `make dev-bg`, `make seed`. As the member of a spec, not as the administrator: `POST /api/v1/knowledge/create` with a group grant and `POST /api/v1/skills/create` answer 200; an access update of each with `setPublished`'s output answers the row with `user:*:read` kept, and the knowledge base's group grant beside it; an unpublished agent created with `meta.skillIds` of the member's Skill and the administrator's private Skill and `meta.knowledge` of the member's knowledge base is accepted. The rows of the probe are removed again.
  - **The harness.** `scripts/dev-env.sh`, beside `RAG_EMBEDDING_ENGINE` (`:88`), exports `RAG_OPENAI_API_BASE_URL="${RAG_OPENAI_API_BASE_URL:-http://127.0.0.1:9/v1}"` and `RAG_OPENAI_API_KEY="${RAG_OPENAI_API_KEY:-}"`, with a comment that names the failure: the code default (`config.py:365`, `:1092`) sends a knowledge base's name and description to an outside host without a timeout, and the key defaults to the parent's `OPENAI_API_KEY` (`config.py:1093`). The comment says, as the permissions comment above it does, that a stored record wins until `make db-reset` (the endpoint is the persistent key `rag.openai.api_base_url`, `config.py:2944`). Port 9 on the loopback address is the one `OCU_INTERNAL_URL` already uses (`:72`). The three entry points source this script: `scripts/dev-bg.sh:13`, `scripts/smoke.sh:14`, and the isolated UI stack (`scripts/verify-ui-ocu.py:527-555`, a new data directory each run); CI starts from a fresh checkout. No e2e or smoke check reaches another embedding path, so a refused connection breaks none.
  - **Evidence for the harness.** After the probe: `grep -c 'Failed to embed knowledge base .*127.0.0.1:9' .run/backend.log` is at least 1, and `grep -nE 'https?://' .run/backend.log | grep -vE '://(127\.0\.0\.1|localhost)[:/]'` prints only the start banner's project address (`https://github.com/open-webui/open-webui`, present before the change too) and no line of a request (the log is truncated at each start, `scripts/dev-bg.sh:48`). `make smoke` passes.
  - **Stated limit of the harness change.** The embedding session trusts the environment (`retrieval/utils.py:930`): a parent `HTTP_PROXY` or `HTTPS_PROXY` whose `NO_PROXY` does not cover 127.0.0.1 receives the request. The spec delta `specs/harness-environment/spec.md` and the decision record say so.
  - **The fixtures** (`e2e/agent-fixtures.ts`), each taking the request context it is called with, so that a member's rows are created as the member.
    - `addKnowledge(api, name, grants = [])`: one `POST /api/v1/knowledge/create` with `{ name, description: '', access_grants: grants }`, expecting 200; returns the id. The create route applies the same grant filter as the access update and stores the grants (`routers/knowledge.py:323-329`, `models/knowledge.py:223`); a second call would leave a row whose id was never returned. A member keeps a group grant without belonging to the group while `access_grants.allow_groups` holds (`utils/access_control/__init__.py:281-296`, default on).
    - `addSkill(api, { id, name })`: `POST /api/v1/skills/create` with `{ id, name, content: '<one line>' }`, expecting 200 (`models/skills.py:86-93`). The id is already lowercase `[a-z0-9_-]+` (`routers/skills.py:167-175`); `name` is unique (`models/skills.py:25`); `is_active` stays at its default, since the editor hides an inactive Skill (`SkillsSelector.svelte:19`). No grants parameter: no caller in this group needs one.
    - `cleanUp` gains `knowledge?: string[]` and `skills?: string[]`, deleted as the administrator after the agents and the LLM rows and before the groups and the user: `DELETE /api/v1/knowledge/{id}/delete` and `DELETE /api/v1/skills/id/{id}/delete`, each 200 with the body `true` (`routers/knowledge.py:1700-1714`, `routers/skills.py:483-496`; both answer 200 with `false` on a database failure, so the body is checked). The agents go first only so that the knowledge delete does not rewrite them (`routers/knowledge.py:1718-1734`); otherwise the order carries nothing: deleting a user does not cascade (`models/users.py:736-750`) and each row's delete revokes its own grants. Its comment and failure message name the new kinds. The spec's `rows` gains `knowledge: [] as string[], skills: [] as string[]`, and each id is pushed on the line after its fixture returns.
    - In the spec, `storedGrants(api, id)` (`e2e/agent-publish.e2e.ts:33-40`) becomes `stored(api, path)`, which returns the body after `expect(status, path).toBe(200)`, plus `grantTriples(grants)`, which returns the sorted `type:id:permission` strings. The five model call sites (`:148`, `:155`, `:188`, `:195`, `:280`) read `/api/v1/models/model?id=${encodeURIComponent(id)}`. The characterisation reads three things through it: the agent's grants as `own`; the knowledge base's grants with `GET /api/v1/knowledge/{id}` as `api` (`routers/knowledge.py:1081-1110`); after the unpublished `save()`, the agent's `meta` from the same model read as `own`.
  - **The route wait** (from 23C's review). `unrouteAll({ behavior: 'wait' })` runs on the success path only, so a failure in mid-test still closes the context under a running `offerLlms` handler. `memberPage` is declared inside the inner `try` (`e2e/agent-publish.e2e.ts:118`) and is out of scope in its `finally` (`:289`), and `context.unrouteAll` does not clear a page's routes. So, before `context.close()`: `await Promise.allSettled(context.pages().map((page) => page.unrouteAll({ behavior: 'ignoreErrors' })))`, with a comment: `ignoreErrors` makes a handler's error after the unroute silent, and `allSettled` swallows the rejection of a page already closed, which, thrown from a `finally`, would replace the test's own failure. The call on the success path stays: it also lets the last request's console line land before the check. Proof, temporary and removed: the `offerLlms` handler resolves a promise on entry and then waits; after the final `save()` the run awaits that promise and then fails an assertion. With the new call the report holds that assertion alone and the cleanup passes; without it, state what the report holds besides (the disposed-response error, a cleanup that did not run, or nothing: reading could not settle it, and "nothing" is reported as such, the call then being kept for the page-closed case alone).
  - **The characterisation**, a new step of the same `test()`, green on today's code, in a named helper of the spec (the `test()` body is long already).
    - Rows: the member's knowledge base, row name `${prefix} kb`, with the group grant of the spec's group; the member's Skill, id `${prefix}-skill`, name `${prefix} skill`; the administrator's private Skill, id `${prefix}-foreign`, name `${prefix} foreign`; the member's agent `${prefix}-together` on the public LLM, unpublished, with `meta.skillIds: [own, foreign]` and `meta.knowledge: [{ id, name: `${prefix} kb bound`, type: 'collection' }]`. The names differ from the ids and the bound name from the row's name on purpose: the dialog must show `${prefix} skill`(the server's name of an owned entry,`utils/agent_publish.py:63-67`), `${prefix}-foreign` (the id of an entry the caller does not own), and `${prefix} kb`(the server's name wins over the agent's own data,`PublishBlockedDialog.svelte:53`).
    - The helper takes `api`, `own`, `memberPage`, `prefix`, `llm`, `groupId` and `rows`. It calls `addKnowledge(own, …)` with `[{ principal_type: 'group', principal_id: groupId, permission: 'read' }]` (the shape of `:111`), `addSkill(own, …)` for the member's Skill, `addSkill(api, …)` for the administrator's, and `createAgent(own, …)`, and pushes to `rows.knowledge`, `rows.skills` and `rows.agents` on the line after each call returns. The 400 is awaited as in `:265-270`.
    - Place: after `await save(memberPage);` (`:285`) and before `unrouteAll({ behavior: 'wait' })` (`:287`), so that `memberCheck()` stays last.
    - Steps: the editor; the switch on; 保存并更新 answers 400; `expectRefusal` with, in order (the stored order of `skillIds`, then knowledge, `utils/agent_publish.py:194-196`, `:228`), 技能 / `${prefix} skill` / 未发布, 技能 / `${prefix}-foreign` / 未发布, 知识库 / `${prefix} kb` / 未发布; no checkbox in the dialog, as `memberPage.getByRole('dialog').getByRole('checkbox')` with count 0 (the editor itself renders `role="checkbox"` for the bound Skill, `SkillsSelector.svelte:60`, so an unscoped count would be wrong; 24B turns this assertion red); the close button; the agent's stored grants `[]`; the knowledge base's stored grants the group grant alone; then the switch off, `save()`, and the stored `meta` has `skillIds` equal to `[own, foreign]` in that order and the knowledge item unchanged: the editor keeps an id it cannot list (`SkillsSelector.svelte:19-26`, `ModelEditor.svelte:290-291`, `:458`).
    - The declared list: the update refusal is expected twice (`times: 2` at `/api/v1/models/model/update`); the collector expects as many client lines as the sum of `times` (`e2e/agent-fixtures.ts:52-53`), now three.
    - Mutations, each restored: (a) the declared count left at 1: the collector fails; (b) `skillIds` reversed at creation: the order assertion fails; (c) the "foreign" Skill created as the member: its entry shows the name and fails; (d) `addKnowledge` without the group grant: the grants check fails; (e) the knowledge delete path without `/delete`: the cleanup's failure names the knowledge base.
    - Facts, not mutations: deleting the knowledge base before the agents stays green (`models/models.py:542-557` rewrites the agent, whose delete still answers 200); a row not pushed to `rows` is detected by nothing, and review is its guard.
  - **Matrix**, the "Agent publish" row, within its widths (164 and 183). Verify: "Playwright `agent-publish.e2e.ts`, zh-CN, public LLM row; member: 发布 on/off; group grant: 访问 dialog, 发布; refused: create, edit, own + other's Skill, knowledge". Evidence: "Screenshots in `.run/ui-evidence/`, only declared refusals logged; grants `user:*:read`, none, group kept; refusals listed (unowned by id), none stored; no caller who may not publish".
  - **Companion edit.** `e2e/ocu-agent-editor-bindings.e2e.ts:40-42` says the harness points embeddings at an outside address: its comment is rewritten.
  - **Documents**, by the orchestrator: the decision record `docs/decisions/implemented/testing/2026-12-12-harness-embedding-endpoint-loopback.md`. No `AGENTS.md` change: its Environment bullet already says the harness needs no model, and no gate enumerates the exports of `dev-env.sh`.
  - **Outside the issue's stated boundary**, named in the pull request and on the issue: `scripts/dev-env.sh`, the harness spec delta, the decision record, the matrix row, the comment in the bindings spec.
  - Estimate: about 120 to 165 lines (the fixtures 40, the spec 80 with the call sites of `stored`, the harness 5, the matrix 2, the record 17, the comment 3 to 6); as built 206 after the review's fix, 207 before it (the spec 124, the fixtures 53, the record 17, the harness 6, the comment 5, the matrix 2): prettier wraps the `grantTriples((await stored(…)).access_grants)` call sites. Found while building: a local `stored` of the create step is renamed `absent`; the route-wait proof as first written shows no difference (the delayed handler outlives the test), while a handler that resumes after the close and before the test ends replaces the forced failure with `route.fetch: Target page, context or browser has been closed` and leaves 13 rows without the new call, and reports the forced failure alone with it. Two product mutations, restored, show that the last two assertions can fail: the unpublished save keeping only the first Skill id fails `meta.skillIds`; the save dropping the knowledge item's `name` fails `meta.knowledge`. From the review: a delete's body read that rejects is recorded as that row's failure and no longer stops the cleanup (before, the group and the user were left).
- [ ] 24.2 (24B) `mayPublish` for knowledge bases and Skills, the selection controls with 一并发布, the flow's publish and retry, each with its Vitest cases first, and the browser proof, in one pull request.
  - **One pull request above the diff gate.** The owner decided on 2026-12-12: the rest of the group is one pull request with the label `diff-limit-exempt`, so that the visible change and all of its browser proof stay together. The former 24.3 is part of this task.
  - **Probe first; it stops the work when it fails.** In a Vitest case on today's code: when the flow sets `missing = null` and the dialog is destroyed, is the dialog's `onClose` called (the dialog's `$: if (!show) onClose()` with `Modal.svelte:106` setting `show` to false on destroy)? Report the answer. The contract below ("the first outcome wins") holds either way; the probe decides whether a case must assert a single `onClose` or a tolerated second one.
  - **`mayPublish`**: `SHARING` (`src/lib/utils/agent-publish.ts:15`) gains `knowledge: ['knowledge', 'public_knowledge']` and `skill: ['skills', 'public_skills']`. Cases for each kind: both permissions, one missing (each way), an administrator. `PublishSwitch.svelte` uses the kind `model` only and does not change.
  - **Ownership.** `ModelEditor.svelte` does not change (it passes `knowledge` already, `:370`). The dialog owns a run: the selection (keyed by `kind` and `id`), the running state and the error. The flow owns the requests. The dialog's props are `missing`, `names` and `onClose` as today, plus `user: SessionUser | undefined` (as `PublishSwitch.svelte:20`; it fits `mayPublish`), `onPublish: (entry: MissingEntry) => Promise<void>`, which throws on a failed step, and `onRetry: () => void`. The flow reads the `user` store and, at call time, `localStorage.token`, and passes them down; a Vitest file can write both (`src/lib/skins.test.ts:8,40,50`). The `render` helper of `PublishBlockedDialog.test.ts:28-37` passes the new props, so that no type error is added (ceiling 7648).
  - **Selection.** An entry has a checkbox (`common/Checkbox.svelte`, `ariaLabel` the entry's shown name, `PublishBlockedDialog.svelte:53`) when its kind is `knowledge` or `skill`, `owned` is true, its reason is `unpublished` and `mayPublish(user, kind)`. A selectable entry is owned, so the server gives its `name` (`utils/agent_publish.py:63-67`). Entries start unselected. 一并发布 (key `Publish together`, through `npm run i18n:parse`, the zh-CN value typed into the generated file as (#1086) did) is disabled with nothing selected and while a run is under way, and is absent when no entry is selectable. The checkboxes are disabled while a run is under way.
  - **The action.** A run takes a snapshot of the selection in the list's order and clears the error. For each entry: `onPublish(entry)`; after the last, `onRetry()`. A step that throws stops the run and `onRetry` is not called. The owner decided on 2026-12-12: the failure is shown inside the dialog, under the list (`data-cy="publish-blocked-error"`, `role="alert"`), as one sentence for every failure form, `$i18n.t('Could not make {{name}} public', { name })` with the entry's shown name, zh-CN `未能公开「{{name}}」`; the server's text is not shown.
  - **A close during a run** is allowed, since the shared `Modal` cannot refuse one (`Modal.svelte:43-45`, `:128`) and is outside this group. The dialog checks its own `show` before each step and before `onRetry`: the step under way finishes, no further step starts, nothing is repeated.
  - **Dialog cases**, enumerated: kinds `llm`, `agent` and `uploaded_skill` with `owned` true and `unpublished` have no checkbox; nor a `skill` the caller does not own, a `knowledge` entry `not_found`, the caller's own knowledge base without `sharing.public_knowledge`; an administrator has the checkboxes; 一并发布 disabled with none selected, disabled while a run is under way, absent with none selectable; the calls in list order; a throw stops the run without `onRetry` and the alert names the entry; a new run clears the error; Escape during a pending `onPublish`: after it resolves, the second selected entry's `onPublish` is not called, `onRetry` is not called, and `onClose` is called once.
  - **The flow's `onPublish`**: reads the row (`getKnowledgeById` or `getSkillById`, `(token, id)`), stores `setPublished(row.access_grants, true)` through the kind's access-update client (`(token, id, accessGrants)`; the answer carries the stored grant rows, `models/access_grants.py:48-57`), and fails the step in these cases, each with its case and none reading a property of `null`: the read client throws or resolves `null`; the update client throws or resolves `null`; the answer's grants are not published by `isPublished` (`agent-publish.ts:21-25`). Clients replaced with `vi.mock`.
  - **The flow's `run`** waits, for each dialog instance, on one outcome: close or retry. The first outcome wins, whatever the probe found. Close returns `undefined`. Retry sets `missing = null`, awaits `tick()` and calls `request()` again: a success returns the result; a refusal opens a new dialog instance (selection reset, names from the same `knowledge`); any other error is rethrown as the same object. `onRetry` only reports the outcome and never rejects into the dialog. Each of the three retry outcomes has its case. On the edit page a successful request navigates inside itself (`edit/+page.svelte:49`), which destroys the flow: the dialog is already closed by then, so the shared `Modal`'s missing clean-up (#1141) is not met on this path. Between a retry and a new refusal no dialog is visible; that is accepted.
  - **The flow's case for "A step fails half way"** (the spec's scenario), with the real dialog and the clients mocked: a knowledge base and a Skill are selected, the knowledge update answers with `user:*:read`, the Skill update throws. The knowledge update is called once and no later call drops its wildcard; the request is called once in all; the alert names the Skill; `run` is still pending until the close.
  - **Stated limits:** what a step published stays published when a later step fails; group and user grants survive only while `allow_groups` and `allow_users` hold for the caller, and an `anyone` grant is removed by any save of these endpoints, as today.
  - **Browser: the refused-again case**, changing `refusedOnDependencies` (`e2e/agent-publish.e2e.ts`). The count-0 assertion becomes: in the dialog, `getByRole('checkbox', { name: skill.name })` and `{ name: `${prefix} kb` }` are visible and `{ name: foreign.id }` has count 0 (through `getByRole('dialog')`: the editor's own Skill checkbox has the same label, `SkillsSelector.svelte:60-62`). Both are selected; screenshot `agent-publish-together.png`. `waitForResponse` for the update is set up before the click on 一并发布 and answers 400; then `expectRefusal` with the foreign entry alone, and in the dialog no checkbox and no 一并发布 button. Stored grants, read as `api`: the knowledge base `[group:<id>:read, user:*:read]`; the member's Skill (`GET /api/v1/skills/id/{id}`) `['user:*:read']`; the administrator's Skill `[]`. The helper's comment loses "nothing selectable". The rest of the step (close, the agent's grants `[]`, the unpublished save keeping the bindings) stays.
  - **Browser: the success path**, a second helper called right after `refusedOnDependencies` (`e2e/agent-publish.e2e.ts:367`) and before `unrouteAll({ behavior: 'wait' })` (`:369`), with the same arguments.
    - Rows, each pushed to `rows` on the line after its fixture returns: `addKnowledge(own, `${prefix} kb two`)`, without grants; `addSkill(own, { id: `${prefix}-skill-two`, name: `${prefix} skill two` })`; `createAgent(own, …)` with id `${prefix}-published`, name `${prefix} published`, the public LLM, `meta.skillIds` of that Skill and `meta.knowledge` of `{ id, name: `${prefix} kb two`, type: 'collection' }`.
    - The editor, the switch on. With a first `waitForResponse` on the update, 保存并更新 answers 400.
    - `expectRefusal` lists 技能 / `${prefix} skill two` / 未发布 and 知识库 / `${prefix} kb two` / 未发布. Both checkboxes are selected in the dialog.
    - A second `waitForResponse` on the update, set up after the first resolved and before the click on 一并发布, answers 200 (the first listener would be satisfied by the 400).
    - `[data-cy="publish-blocked-list"]` has count 0 and the page is the list (`/workspace/models`). The edit page shows `toast.success`, not a console line, and navigates (`edit/+page.svelte:42-49`).
    - Stored grants, each `['user:*:read']`: the agent, read as `own` through `modelPath`; the knowledge base, read as `api`; the Skill, `GET /api/v1/skills/id/{id}`, read as `api`.
    - `cleanUp` deletes a published agent as any other.
  - **The declared list**: `/api/v1/models/create` stays `times: 1`. `/api/v1/models/model/update` goes from `times: 2` (`e2e/agent-publish.e2e.ts:199`: the edit step's refusal and 24.1's) to `times: 4`: those two, the refused-again repeat, and the success path's first save. The client lines are the sum, five (`e2e/agent-fixtures.ts:52-53`).
  - **Mutations**, each restored, each red at the named assertion:
    - `mayPublish` ignoring `public_knowledge`: the `mayPublish` case with `sharing.knowledge` alone.
    - The dialog offering a checkbox for an entry that is not `owned`: the dialog case for another user's `skill`, and in the browser the count 0 of `{ name: foreign.id }`.
    - The action calling `onRetry` after a throw: the dialog case "a throw stops the run".
    - The flow accepting an answer without the wildcard: the `onPublish` case for that answer.
    - The dialog dropping its `show` check before a step: the Escape case, where the second entry's `onPublish` is called.
    - In the browser, 一并发布 skipping the Skill: the repeated refusal's `expectRefusal` (the member's Skill is listed again).
  - **Matrix**, the "Agent publish" row, within its widths (164 and 183). Verify: "Playwright `agent-publish.e2e.ts`, zh-CN, public LLM row; member: 发布 on/off; group grant: 访问 dialog, 发布; refused: create, edit; 一并发布: refused, published". Evidence: "Screenshots in `.run/ui-evidence/`, only declared refusals logged; grants `user:*:read`, none, group kept; 一并发布: own knowledge + Skill public, other's not; untested: no sharing".
  - **Gates.** Both `.svelte` files are added by the fork: 80 percent of lines each (`scripts/coverage-gate.sh:34`). `npm run i18n:parse` adds the two keys to every locale file; those lines do not count in CI's formula. `ModelEditor.svelte` is untouched, so no licence-marked line changes.
  - Estimate: about 450 to 520 lines (the implementation 105, the `mayPublish` cases 18, the dialog's tests 115, the flow's tests 130, the browser cases 75 to 110, the matrix 2), above the gate by the owner's decision. As built 668 (the dialog 82 and its tests 200, the flow 71 and its tests 178, the browser cases 111, `mayPublish` 6 and its cases 18, the matrix 2). Found while building: destroying the dialog does not call `onClose` (the probe: 0 calls), so the Escape case asserts exactly one; `common/Checkbox.svelte` has `disabled` already; a row without a checkbox gets a spacer of the checkbox's width when the list has a selectable entry, so that the kind labels line up (`data-cy="publish-blocked-spacer"`), and a list without one renders as before; the button is `data-cy="publish-blocked-together"`; a case for Escape during the last step was added after the mutation "`onRetry` without the `show` check" survived.

Estimated diff: 24.1 as built 206 lines; 24.2 about 450 to 520, one pull request with the label `diff-limit-exempt` by the owner's decision.

Verify with `make test-frontend`, `make coverage-gate PART=frontend`, `make typecheck`, `make lint-scoped`, `make anti-drift`, `make fmt-check`, `make doc-gate`, `make verify-ui`; 24A also `make smoke` (the harness environment changes) and `make decisions-verify`.

Risk packs:

- Auth / permissions — selected: the action writes grants on other resources; it may only offer the caller's own, and only of a kind the caller may publish. Covered by 24.2 (Vitest and browser).
- Error handling / partial outputs — selected: a failure half way, or a grant the server removed silently, stops the action. Covered by the failure cases of 24.2.
- Legacy compatibility — selected: named grants on the dependency are kept. Characterised in 24.1, asserted after publishing in 24.2.
- Config / project setup — selected: the harness exports the embedding endpoint. Covered by 24.1's probe and log check, `make smoke` and `make verify-ui`.
- Every other pack — not selected.

Suggested fixture level: expanded - the interface changes access grants of knowledge bases and Skills.
Minimal mergeable slice: two parts - the infrastructure with a characterisation; then the selection control, the action and the callbacks together with their browser proof, since the control has no purpose without the action and the action none without the callbacks.

## 25. Publish flow: dependents confirmation

Depends on: 8, 23.

Facts found before the work (2026-12-12), which the tasks below rest on.

- **The refusal.** `check_member_dependents` (`backend/open_webui/utils/agent_publish.py:289-302`) answers 409 with `detail` `{ code: 'agent_has_dependents', message, dependents: [{ id, name }] }`, the teams sorted by id, when the stored row is published, the grants the write keeps lack `user:*:read`, and the request does not carry `confirm_dependents=true` (a plain boolean query argument of the three handlers, `routers/models.py:785`, `:866`, `:938`). A team is any other published row that lists the agent in `meta.team.members`, whoever owns it. On an update the publish rule runs first (`:834-836`) and this check second (`:837`); one request gets the 400 or the 409, never both, since the 400 needs a published result and the 409 an unpublished one. The delete route runs the same check (`:965`).
- **The client.** `updateModelById` (`src/lib/apis/models/index.ts:290-324`) posts to `/models/model/update` without a query string and throws the parsed body `{ detail }`; it logs the body with `console.error` first. Its callers are the edit page (`edit/+page.svelte:39`) and `admin/Settings/Models.svelte:472`. `src/lib/apis/models/` has no test file; the fetch replacement of `src/lib/apis/ocu/index.test.ts` is the precedent.
- **The helper.** `missingOf` (`src/lib/utils/agent-publish.ts:65-71`) reads `error.detail` when that is an object and the error itself otherwise. Its test file already has a 409 body among the errors that give nothing (`agent-publish.test.ts`, the null table): those rows stay.
- **The flow.** `run(request, knowledge)` (`AgentPublishFlow.svelte:47-86`) calls `request()` without an argument, opens `PublishBlockedDialog` on a publish refusal, and rethrows everything else as the same object. Two cases of the flow use a 409 body as their other error: "rethrows any other error" (`AgentPublishFlow.test.ts:128-140`) and "rethrows another error of the retry as the same object" (`:278-293`). The existing cases assert how often the request is called, not with what.
- **`ConfirmDialog`** (`src/lib/components/common/ConfirmDialog.svelte`): props `show`, `title`, `message`, `confirmLabel`, `cancelLabel`; it dispatches `confirm` after setting `show` to false (`:65-70`) and `cancel` from the cancel button (`:190-192`), Escape (`:47-50`) and a mousedown on the backdrop (`:118-120`, all through `:72-75`); Enter confirms unless the focus is on a link, a button or a text area (`:52-62`), and the focus trap puts the focus on the first button, the cancel one, so Enter on an opened dialog declines. It renders `message` through `marked` and `DOMPurify` (`:144-146`), so a team's name with `*` or `_` would be formatted; its default slot (`:142`) replaces the message. Its own destroy sets `show` to false and dispatches nothing (`:99-108`). No test mounts it yet, and every caller keeps it mounted and drives it through `show`: mounting it inside an `{#if}` with a constant `show` has no precedent.
- **The editor.** `ModelEditor.svelte` has 1037 lines; its budget for this group is 3 more (`design.md:141`). The switch is `accessGrants` (`:113`, bound at `:687`); the save is `await publishFlow.run(() => onSubmit(info), knowledge);` (`:370`), followed by `loading = false`. Nothing resets the switch after a `run` that resolves `undefined`, and `run` also resolves `undefined` after a closed refusal dialog and after a save whose `onSubmit` returns nothing: the editor cannot tell a decline from them, so the flow has to say so. The edit page's `onSubmit` (`edit/+page.svelte:38-51`, a plain script, not TypeScript) lets the client's error through; the create page cannot meet this refusal (no stored row).
- **The browser spec.** `collectErrors` and the spec's `updateStatus` and `save` match a request by its pathname (`e2e/agent-fixtures.ts:20-24`, `e2e/agent-publish.e2e.ts:68-90`), so the confirmed request's query string changes nothing for them. `createAgent` passes `meta` through and `published: true` adds the wildcard (`agent-fixtures.ts:105-129`). A team is a published agent: `createAgent(own, { id, name, baseModelId: run.llm, meta: { team: { members: [listed.id] } }, published: true })` (`_published` needs a `base_model_id`, `utils/agent_publish.py:219-220`), and its member must be public first. A member can create one: `smoke/agent-publish.hurl:162-177`, which also shows the 409 of an update and the 200 with the confirmation. `cleanUp` deletes agents in the order of `rows.agents`, without the confirmation.
- **Owner decisions of 2026-12-12.** The confirmation's texts: title 取消发布此智能体？; body 以下已发布的团队把它列为成员： followed by the teams' names, one a line; buttons 取消发布 and 保持发布. If the pull request is above the diff gate of 400, it gets the label `diff-limit-exempt` and says so, instead of stopping.

- [ ] 25.1 The reader and the client argument, each test first.
  - **Probe first; it stops the work when it fails.** On a fresh stack, as a member of a spec: a published agent of the member on the public LLM row and a published team of the member that lists it; a delete of the listed agent without the confirmation answers 409 and with `?confirm_dependents=true` answers 200 (the update's 409 and 200 are the smoke's, `smoke/agent-publish.hurl:162-177`). The probe's rows are removed again.
  - **`dependentsOf(error)`** in `src/lib/utils/agent-publish.ts`, with `type Dependent = { id: string; name: string }`: the `dependents` array of an `agent_has_dependents` refusal, for the body with `detail` and for `detail` itself; `null` for anything else: another code with an array `dependents` (the row that the mutation "any code" needs), `dependents` not an array, an empty `dependents` (so that the flow never mounts an empty confirmation), a string, `null`, the publish refusal. Cases beside `missingOf`'s, in the same table style.
  - **`updateModelById(token, id, model, confirmDependents = false)`**: with `true` the URL ends in `/models/model/update?confirm_dependents=true`; without it the request is byte for byte what it was. New file `src/lib/apis/models/index.test.ts` with `fetch` replaced as `src/lib/apis/ocu/index.test.ts` does: the URL with and without the flag; the method, headers and body unchanged; a refused answer still throws the parsed body. The client imports `$lib/constants` alone, as `ocu/index.ts` does, whose test replaces nothing but `fetch`. No other function of the client changes; `admin/Settings/Models.svelte` does not change.
- [ ] 25.2 The confirmation in the flow, test first; the edit page and the editor.
  - **`run<T>(request: (confirm: boolean) => Promise<T>, knowledge = [], declined: () => void = () => {})`.** The request is called with `false` until the user has agreed and with `true` afterwards. One loop classifies every failed request: a publish refusal opens `PublishBlockedDialog` as before (its close resolves `undefined` and does not call `declined`; 一并发布 repeats with the flag as it stands); an `agent_has_dependents` refusal met while the flag is `false` opens the confirmation; anything else, including an `agent_has_dependents` refusal met after agreement, is rethrown as the same object. Agreement sets the flag and repeats; a decline calls `declined()` once and resolves `undefined` without repeating.
  - **The confirmation** is the existing `ConfirmDialog`, unedited. First form, tried first: mounted by the flow only while there are teams to show (`{#if teams}` with `show` true). The first red case of this task is the real dialog closed by the button, by Escape and by the backdrop, each asserting that `[role="dialog"]` is gone afterwards and that nothing is thrown. If that cannot be made green without editing `ConfirmDialog`, the fallback is an always-mounted `<ConfirmDialog bind:show={confirming} …>` with one outcome for each opening; the report says which form was built and why. Its props: `title={$i18n.t('Unpublish this agent?')}`, `confirmLabel={$i18n.t('Unpublish')}`, `cancelLabel={$i18n.t('Keep published')}`, and in its default slot the sentence `$i18n.t('These published teams list it as a member:')` with a list of the teams' names as plain text (`data-cy="publish-dependents"`, one `li` a team), never through `message`. `on:confirm` is agreement; `on:cancel` is a decline (the cancel button, Escape, the backdrop). One outcome for each dialog instance, the first wins, as for the refusal dialog. zh-CN values: 取消发布此智能体？, 取消发布, 保持发布, 以下已发布的团队把它列为成员：; through `npm run i18n:parse`, the zh-CN values typed into the generated file.
  - **Flow cases** (the real `ConfirmDialog`; the i18n context and the `focus-trap` replacement are in the test file already): the first call carries `false`; a 409 opens the confirmation with the title, the two labels and the teams' names; a name `*a* _b_ <b>c</b>` is shown as those characters; agreeing repeats with `true` and resolves the result, the request called twice; declining by the button, by Escape and by the backdrop each call `declined` once, resolve `undefined` and leave the request called once; a 409 after agreement is rethrown as the same object without a second confirmation; another error after agreement is rethrown as the same object; closing the refusal dialog does not call `declined`. After agreement the flow sets `teams` to null and awaits `tick()` before it repeats, as it does for the refusal dialog. Two existing cases take another error than the 409 body and are the only existing cases that change: `:128-140` and `:278-293`. The test file's local `Flow` type (`:29-34`) gains the request's argument and `declined`; new cases use `vi.fn<[boolean], Promise<unknown>>()`, so that `toHaveBeenNthCalledWith(1, false)` type-checks. "The editor's switch returns to on" is not a Vitest fact (no test mounts the editor): Vitest shows `declined` called once, the browser step after 保持发布 shows the switch; the pull request states this mapping, since the issue's width exception names Vitest for it.
  - **The edit page**: `onSubmit = async (modelInfo, confirm = false)` passes `confirm` to `updateModelById`. Nothing else changes in it; the create page does not change.
  - **The editor**, one more line (an inline third argument formats to five lines, above the budget). `:33` becomes `import { setPublished, type AccessGrant } from '$lib/utils/agent-publish';`. After `:113`, new: `const keepPublished = () => (accessGrants = setPublished(accessGrants, true));`. `:370` becomes `await publishFlow.run((confirm: boolean) => onSubmit(info, confirm), knowledge, keepPublished);` (99 columns with its two tabs; the print width is 100). 1037 lines become 1038. The lines `:83-85` and `:607-609` carry licence markers and stay byte for byte. The pull request gives the line count before and after.
  - **Stated limit.** Turning the switch off removes every `user:*` and `anyone:*` grant, a public write grant included (the access dialog can give one, `AccessControl.svelte:259`); 保持发布 puts back the read grant alone, as turning the switch on by hand does. The stored row is unchanged by a decline; a later save from the same editor would store the agent without the public write grant.
- [ ] 25.3 The browser cases, a helper of `e2e/agent-publish.e2e.ts` called after `publishedTogether` and before the `unrouteAll({ behavior: 'wait' })`.
  - **Rows**, as the member: the agent `${prefix}-listed` (name `${prefix} listed`), published, on the public LLM row; the team `${prefix}-team` (name `${prefix} *team*`, so that the name's characters are seen as text), published, with `meta.team.members: [agent.id]`. Both pushed to `rows.agents`.
  - **`cleanUp`** deletes models with `?confirm_dependents=true`: a case that fails before the agreed save leaves a published listed agent, whose plain delete answers 409 and would leave the rows behind. Proof: with an assertion forced to fail after the team is created, the run leaves no row; without the parameter the cleanup fails on the agent with 409.
  - **Steps**: the editor of the agent, the switch on; the switch off; 保存并更新 answers 409; the dialog named 取消发布此智能体？ shows the sentence and the team's name as text, with the buttons 取消发布 and 保持发布; the dialog's text content holds the literal `${prefix} *team*`; screenshot `agent-publish-dependents.png`; 保持发布: the dialog is gone, the switch is on again, the stored grants are `['user:*:read']`, the button is enabled. Then the switch off again; 保存并更新 answers 409; 取消发布: the repeated update answers 200 (a second `waitForResponse`, set up after the first resolved), the page is the list, the agent's stored grants are `[]` and the team's are still `['user:*:read']` (the check is advisory: the team stays published).
  - **The declared list** gains `{ status: 409, path: '/api/v1/models/model/update', times: 2 }`; the client lines are then seven.
  - **Mutations**, each restored, each red at a named assertion: `dependentsOf` accepting any code (the null row with another code and an array); the client sending the parameter always, and never; the flow repeating without the flag (Vitest); the flow calling `declined` when the refusal dialog closes; the flow asking again on a 409 after agreement; the teams' names through `message` (the literal name is asserted against the dialog's text content, in Vitest with `*a* _b_ <b>c</b>` and in the browser with `${prefix} *team*`, not only through the `li` locator); the editor without the reset (the switch stays off after 保持发布); the edit page not passing `confirm`, and the editor's request dropping `confirm` (each: the agreed save in the browser answers 409 again instead of 200).
  - **Matrix**, the "Agent publish" row, within its widths (164 and 183). Verify: "Playwright `agent-publish.e2e.ts`, zh-CN, public LLM row; member: 发布 on/off; group grant: 访问 dialog, 发布; refused: create, edit; 一并发布; team's member: asks". Evidence: "Screenshots in `.run/ui-evidence/`, only declared refusals; grants: public, none, group kept; 一并发布: own public, other's not; team: declined kept, agreed none; no-sharing untested".

Estimated diff: about 425 lines by the review's count of the parts (the reader 10 and its cases 22, the client 10 and its new test file 55, the flow 80, since rewriting the loop counts both sides, and its cases 140, the editor 5, the edit page 4, the browser cases 95, the cleanup 2, the matrix 2). Above 400 the pull request carries `diff-limit-exempt` by the owner's decision of 2026-12-12. Outside the issue's stated boundary, named in the pull request: `e2e/agent-fixtures.ts` (the cleanup's parameter) and `docs/agents/verification-matrix.md`. As built 501 (the flow's cases 207, the flow 87, the browser cases 60, the client's test file 55, the reader's cases 42, the reader 23, the client 11, the cleanup 5, the editor 5, the edit page 4, the matrix 2). Found while building: the first mounting form works, `ConfirmDialog` inside `{#if teams}` with a constant `show`; the sentence sits in its own `p`, so that a text locator can match it; the two readers share a private `refusalOf`; the teams' list is unkeyed, since a keyed one throws on a repeated id; a case was added for 一并发布 after agreement, which repeats with the flag still set.

Verify with `make test-frontend`, `make coverage-gate PART=frontend`, `make typecheck`, `make lint-scoped`, `make anti-drift`, `make fmt-check`, `make doc-gate`, `make verify-ui`.

Risk packs:

- Error handling — selected: the 409 must reach the confirmation. Covered by 25.1, 25.2 and 25.3.
- Public API — selected: the client sends the new parameter. Covered by 25.1.
- Every other pack — not selected.

Suggested fixture level: compact - one error path in one flow, using an existing dialog.
Minimal mergeable slice: atomic - the reader and the client argument need the flow as their caller, and the flow needs the editor.

## 26. Cards: publish switch

Depends on: 22, 24, 25.

Facts found before the work (2026-12-12), which the tasks below rest on.

- **The card.** `AgentCard.svelte` (185 lines) takes `model` (`id`, `name`, `is_active`, `write_access`, `access_grants`, `meta` with `description` and `team`, `:22-36`) and three callbacks as props (`onEdit`, `onDelete`, `onActiveChange`); it has no events and no root element. `{#if model.write_access}` (`:158`) wraps 编辑, 删除 and the enable switch, which has no accessible name (`:181-183`). The mark 未发布 is derived in the card from `model.access_grants` (`:77-79`). Two cases of `AgentCard.test.ts` find the enable switch as the first `[role="switch"]` (`:178-195`). Lines `:55-57` carry a licence marker.
- **`PublishSwitch.svelte`** (43 lines) has two props, `grants` and `user`, and reports only by writing `grants` (`:33`); the editor binds them. It derives `on` from the grants (`:22`), renders nothing unless `on || mayPublish(user, 'model')` (`:26`), names the switch `$i18n.t('Publish')`, and under it prints "You may not publish agents. Saving will unpublish this agent." when the caller cannot keep an agent published (`:37-40`). It has no way to be disabled, and neither has `common/Switch.svelte` (`:7-12`), which flips its own state on a click.
- **The page.** `workspace/Models.svelte` has 274 lines (940 in the upstream base, which is what "baseline 940" in the issue means; the ratchet of `make lint-scoped` compares with that). It renders `{#each models as model (model.id)}` with `<AgentCard {model} onEdit onDelete onActiveChange />` (`:232-247`); `toggleAgent` patches the row in place (`:75-84`); delete reads the list again (`:113-132`) and toasts `${e}`. It does not use `AgentPublishFlow` or `updateModelAccessGrants` yet. Lines `:146-148` carry a licence marker.
- **List rows** carry `access_grants`, `write_access` and the whole `meta` but `profile_image_url` (`routers/models.py:136-211`, `models/models.py:142`, `:157-158`): `meta.knowledge` is there as stored: a list of any items, or `null` for an agent without knowledge (`models/models.py:84`; `e2e/ocu-agent-editor-bindings.e2e.ts:195`).
- **The client.** `updateModelAccessGrants(token, id, name, accessGrants)` (`src/lib/apis/models/index.ts:333-365`) posts `{ id, name, access_grants }` to `/models/model/access/update`, logs a refused body with `console.error` and throws it; it resolves the stored model. Its other caller is `admin/Settings/Models.svelte:566`. The test file of (#1088) is `src/lib/apis/models/index.test.ts`.
- **The route** (`routers/models.py:862-930`): write access first; then `filter_publish_grants`, which removes the wildcard with status 200 from a caller without `sharing.public_models` and otherwise raises 400 `agent_publish_blocked` against the stored row's dependencies; then `check_member_dependents` (409 unless `confirm_dependents=true`); the answer is the stored model with its grants.
- **The flow** (`AgentPublishFlow.svelte`, as (#1088) left it): `run(request, knowledge = [], declined)`; `for (const { id, name, type } of knowledge)` (`:72-74`) throws on a `null` or `undefined` item and on a `knowledge` that is not iterable, before the request is made, so `run(…, null)` throws on the most common row; a number or a string is skipped by accident. Its parameter is typed `Array<Record<string, unknown>>`. One instance holds one dialog and one pending outcome: a second `run` while one is pending overwrites the first, whose promise then never settles. The editor fails on such an item earlier (`ModelEditor.svelte:257`).
- **The browser spec** `e2e/agent-center.e2e.ts` has three tests; its helpers are `row(page, id)` (`:26`) and `rowButton` (`:28`), and `expectListed` narrows the page by the run prefix. The client logs one `MODEL_CLIENT_LOG` line (`{detail: Object}`, `e2e/agent-fixtures.ts:14`) for each refused access update whose `detail` is an object. Two existing steps meet the new switch: `:143-151` counts three buttons on the administrator's writable card (the administrator may publish, so a fourth appears), and `:386`, `:390` find the member's enable switch as the only `getByRole('switch')` of its row (the harness member holds `sharing.models` and `sharing.public_models`, `scripts/dev-env.sh:82-87`, so a second switch appears).
- **Precedents.** `OcuSkillPreferences.svelte:33-39`, `:76` with `OcuSkillPreferences.test.ts:141-157` and `e2e/ocu-skills.e2e.ts:182-205`: in jsdom a `.click()` inside `<fieldset disabled>` is blocked, but bits-ui still flips a focused switch on a keydown; a request is held and released by a route there. `getErrorMessage` (`src/lib/apis/openai/index.ts:3-14`) turns a thrown body into a text: `detail` when a string, else `detail.message`, else `message`.
- **Owner decisions of 2026-12-12.** For the rest of this change a pull request above the diff gate carries the label `diff-limit-exempt` and says so. On a card the sentence of `PublishSwitch` about saving is not shown: a card has no save. The dependents confirmation uses the texts of group 25.

- [ ] 26.1 The switch on a writable card; the confirmation argument of `updateModelAccessGrants`; the note of `PublishSwitch` made optional. Each test first.
  - **Probe first; it stops the work when it fails.** A card case on today's components, before any product change: a parent holds a row, renders `PublishSwitch` through a bound local copy of the row's grants, the switch is clicked, the case waits for the change to reach the parent, and the parent passes the row again as a new object with the same stored grants: `aria-checked` returns to the stored state. The fieldset's effect on a click is taken from the precedent, not probed again. If the probe fails, stop and report. The probe is the card case itself where it can be: `AgentCard` already is the legacy parent that binds the copy, so the probe is written as the card case "the row passed again after a report" against a minimal card change (the bound switch alone), red before it; no test-only parent component stays in the tree.
  - **`PublishSwitch`**: a new prop `note = true`; with `false` the sentence is not rendered. Cases: the sentence with the default for a caller who cannot keep the agent published (existing), none with `note={false}`. Nothing else changes in it; the editor does not pass the prop.
  - **`AgentCard`**: two new props, `onPublishChange: (published: boolean) => void` and `publishBusy = false`. Inside the writable block, before the enable switch: `<fieldset disabled={publishBusy} class="contents">` around `<PublishSwitch bind:grants user={$user} note={false} />`, where `grants` is a local copy that follows the row: `$: grants = model.access_grants ?? []`. The card reads the `user` store, as the flow does. One report for each change: a reactive statement compares `isPublished(grants)` with `isPublished(model.access_grants ?? [])` and calls `onPublishChange` with the new state when they differ. The row passed again, with the same or with other grants, resets the local copy and reports nothing. The fieldset stops a pointer; it does not stop a key on a focused switch, which is why the page also guards (26.2).
  - **Card cases**: a writable card of an unpublished and of a published agent has the switch named 发布 with `aria-checked` false and true; a reader's card has none, on a published row and with a `user` who may publish (on an unpublished row with no `user` the switch is absent anyway, so such a case proves nothing), and still no button at all on the existing case (`:172`); a caller without the sharing permissions has none on an unpublished agent and has it, without the sentence, on a published one; a click reports once, with `true` and with `false`; a Space keydown on the focused switch reports once; nothing is reported on mount, on a re-render with the same row, or when the row is passed again after a report (the probe's case, now on the card: `aria-checked` returns, the callback count stays 1); with `publishBusy` a click reports nothing; the two existing cases of the enable switch find it as the switch without an accessible name, their assertions unchanged. A case that sets the `user` store resets it in `afterEach`, so the existing cases keep the default.
  - **`updateModelAccessGrants(token, id, name, accessGrants, confirmDependents = false)`**: with `true` the URL ends in `/models/model/access/update?confirm_dependents=true`; without it the request is byte for byte what it was. Cases beside `updateModelById`'s in `index.test.ts`: the URL three ways, the method, headers and body, a refused answer thrown and logged. `admin/Settings/Models.svelte` does not change.
- [ ] 26.2 The flow skips what is not an object, test first; the page's toggle.
  - **The flow**: `run`'s second parameter becomes `knowledge: unknown = []`; `run` treats a value that is not an array as empty and skips an item that is not an object. Cases: `[null, undefined, 7, 'x', valid]` names the valid collection in the dialog and throws nothing; `null`, a string and an object as `knowledge` behave as an empty list. Nothing else changes in the flow.
  - **The page**, `workspace/Models.svelte`: one `<AgentPublishFlow bind:this={publishFlow} />`; a flag `publishing`, passed to every card as `publishBusy`, so that one run is under way at a time, the same card included (during a request, and between 一并发布 and the repeated request; while a dialog is open it covers the page anyway). The handler, in this shape:
    - when `publishing` is already set, passes the row again unchanged and returns: a key on a focused switch passes the fieldset (the precedent), and a second `run` would overwrite the first;
    - sets `publishing`, and in a `finally` clears it;
    - `stored = await publishFlow.run((confirm) => updateModelAccessGrants(localStorage.token, model.id, model.name, setPublished(model.access_grants ?? [], published), confirm), model.meta?.knowledge)`; no third argument: every result without a value returns the switch to the stored state the same way;
    - catches what `run` rethrows and shows it with `toast.error(getErrorMessage(e))` from `$lib/apis/openai` (a refusal after agreement is rethrown as an object; its own text would read `[object Object]`);
    - then, in every case, passes the row again: `models = models.map((m) => (m.id === model.id ? { ...m, access_grants: stored?.access_grants ?? m.access_grants } : m))`. The grants are the answer's, not the requested ones: the server removes the wildcard from a caller who may not publish with status 200. Without an answer the row is passed again unchanged, which returns the switch to its stored state.
  - The card's `model` type gains `meta.knowledge?: unknown`. The page states its line count before (274) and after; lines `:146-148` stay byte for byte.
  - **Not tested by Vitest**: the page has no test file until group 31; its handler, its guard and its catch are reached by the browser alone, and the guard against a second key while a run is pending by review alone (the browser case holds a request, and a key on the focused switch of that card is not driven). A caller without `sharing.public_models` whose answer lacks the wildcard is not tested at all (the harness's member holds the permission); the card and `PublishSwitch` cases cover what such a caller sees.
- [ ] 26.3 The browser cases: a new `test()` of `e2e/agent-center.e2e.ts` with its own member and run prefix (`agent-center-publish`), rows through the fixtures, the page narrowed by the prefix through `expectListed` before any card is counted.
  - **Rows.** As the administrator: ``publishLlm(api, `${prefix}-llm`)``, pushed to `rows.llms`; every agent is built on it. As the member: `plain` (unpublished, no bindings); `bound` (unpublished, `meta.knowledge` of the member's private knowledge base `${prefix} kb`); `foreign` (unpublished, ``meta.knowledge: [{ id, name: `${prefix} theirs`, type: 'collection' }]`` of the administrator's private knowledge base, whose row name is another); `listed` (published) and the team `${prefix} team` (published, `meta.team.members: [listed.id]`). As the administrator: `others` (published, the member reads it). Every row pushed to `rows` (agents, LLMs, knowledge bases, the member) on the line after its fixture returns.
  - **Steps**, each reading the stored grants through the API where it says so:
    - `others`: its card has no switch named 发布.
    - `plain`: the switch is off and the mark 未发布 shows; on: the access update answers 200, the mark is gone, the stored grants are `['user:*:read']`; off: 200, the mark is back, the stored grants are `[]`. (The next step publishes it again.)
    - one at a time: with the access update of `plain` held by a route (the hold, release and `unroute` of `e2e/ocu-skills.e2e.ts:184-205`), turning `plain` on leaves the 发布 switches of `plain` and of `bound` disabled; released, the answer is 200, both are enabled again, and the stored grants of `plain` are `['user:*:read']`.
    - a failed request: with the access update answered by ``route.fulfill({ status: 500, json: { detail: { message: `${prefix} failure` } } })``, turning `plain` off shows a toast with `${prefix} failure` and none with `[object Object]` (as `e2e/agent-publish.e2e.ts:442`), the switch of `plain` returns to on, the switches are enabled, the stored grants are still `['user:*:read']`; then the route is removed. The first run checks that the fulfilled 500 yields the console lines the collector counts (one failed-load line at the path and one `{detail: Object}` line); if Chromium logs no failed-load line for a fulfilled answer, the report says so, and `collectErrors` in `e2e/agent-fixtures.ts` gains a way to declare the client lines apart from the failed-load lines (today it takes the sum of `times` for both, `:52-53`), with the existing callers unchanged.
    - `foreign`: on: 400; the dialog lists 知识库 / `${prefix} theirs` / 未发布 without a checkbox and without 一并发布; closed: the switch is off, the mark 未发布 in place, the stored grants `[]`.
    - `bound`: on: 400; the dialog lists the knowledge base with a checkbox; selected, 一并发布: the repeated access update answers 200, the dialog is gone, the mark is gone, the agent's and the knowledge base's stored grants are `['user:*:read']`. Screenshot `agent-center-publish.png` with the dialog open.
    - `listed`: off: 409; the confirmation of group 25 names the team; 保持发布: the switch is on, the stored grants `['user:*:read']`; off again: 409; 取消发布: 200, the mark 未发布 shows, the stored grants `[]`.
  - **The declared list** of the member's page: `/api/v1/models/model/access/update` with 400 twice, 409 twice and 500 once; five client lines.
  - **Existing steps that meet the new switch**, changed and named in the pull request: `:151` counts four buttons (编辑, 删除, 发布, the enable switch) with its comment `:143-144` rewritten; `:386` and `:390` find the enable switch as `ownRow.locator('[role="switch"]:not([aria-label])')`. Nothing else of the three tests changes.
  - **Mutations**, each restored, each red at a named assertion: the card renders the switch for a reader (Vitest, the published-row case); the card reports on mount; the card does not follow the row passed again (Vitest; browser: the closed dialog leaves the switch on); the card without the `publishBusy` block (the click case under `publishBusy`); `PublishSwitch` ignoring `note`; the client never sending the parameter (browser: 取消发布 answers 409 again); the flow not skipping `null` (Vitest); the page without the catch (the 500 step's toast or `aria-checked` assertion, or the collector's page error); the page patching from the requested grants instead of the answer's (no step can see it with the harness's member: the stated limit, not run).
  - **Matrix**, the "Agent center" row, within its widths (164 and 183). Verify: "Playwright `agent-center.e2e.ts`, zh-CN. Admin: 2 agents, search, 编辑, 删除, dialog. Member: 全部, 我的, texts, 召唤, clicks, disable, 发布. 31 rows: page 2, team". Evidence: "Screenshots in `.run/ui-evidence/`, only declared refusals; editor holds each name, deleted row 404; 我的 sends `created`; cards: marks, +2; 发布: stored, refused, asked, failed".
  - **Outside the issue's stated boundary**, named in the pull request and on the issue: `PublishSwitch.svelte` and its test (the `note` prop, by the owner's decision), `AgentPublishFlow.svelte` and its test (the skip), the matrix row.

Estimated diff: 400 to 650 lines by the count of the parts (the card 25 and its cases 60 to 115, `PublishSwitch` and its cases 35 to 55, the client and its cases 40 to 70, the flow's skip and its cases 25 to 40, the page 50 to 80, the browser test 150 to 250, the matrix 2); above the gate with the label `diff-limit-exempt` by the owner's standing decision of 2026-12-12.

Verify with `make test-frontend`, `make coverage-gate PART=frontend`, `make typecheck`, `make lint-scoped`, `make anti-drift`, `make fmt-check`, `make doc-gate`, `make verify-ui`.

Risk packs:

- Auth / permissions — selected: a second place that writes the wildcard grant. Covered by 26.1 and 26.3.
- Error handling — selected: a 400 leaves the card unpublished and the switch off; a 409 asks first; any other failure is shown and returns the switch. Covered by 26.3 (the 500 step).
- Concurrency / shared state — selected: one flow instance holds one pending outcome, so one toggle at a time. Covered by the card's `publishBusy` and keydown cases and 26.3's held request; the page's guard against a key by review.
- Legacy compatibility — selected: the editor does not pass `note` (the existing `PublishSwitch` cases); the client without the argument sends what it sent (`index.test.ts`), and `admin/Settings/Models.svelte:566` does not change; the existing browser steps changed in 26.3.
- Public API — selected: one client sends the new parameter. Covered by 26.1.
- Every other pack — not selected.

Suggested fixture level: expanded - a new control that writes access grants from the list page.
Minimal mergeable slice: atomic - the switch without both refusal paths of the flow would show a raw error, or ask for a confirmation it cannot act on.

## 27. Cards: confirmation before deleting a member

Depends on: 25, 26.

Facts found before the work (2026-12-12), which the tasks below rest on.

- **The client.** `deleteModelById(token, id)` (`src/lib/apis/models/index.ts:369-399`) posts `{ id }` to `/models/model/delete`, logs a refused body with `console.error` (one `{detail: Object}` line for an object `detail`) and throws `err.detail`, the second shape `dependentsOf` reads. Its other caller, `Selector.svelte:835`, keeps two arguments.
- **The page.** `workspace/Models.svelte` (317 lines after (#1089)) opens the shared `ConfirmDialog` (`ModelDeleteConfirmDialog`, `:195-200`, title 确认要继续吗？, button 确认) from a card's 删除, and on confirmation `deleteModelHandler` (`:153-172`) calls the client, toasts `${e}` on a failure, and on success toasts `Deleted {{name}}`, reads the list again from page 1 and refreshes the `_models` store, which it also does after a failure. It already holds one `AgentPublishFlow` and the flag `publishing` of the cards' switches (#1089).
- **The flow.** `run(request, knowledge, declined)` shows the dependents confirmation with the texts of group 25, fixed in its markup (`AgentPublishFlow.svelte:132-150`): title `Unpublish this agent?`, confirm `Unpublish`, cancel `Keep published`, body `These published teams list it as a member:` and the names.
- **The server** refuses the delete of a published agent that a published team lists with 409 `agent_has_dependents` unless `confirm_dependents=true`; the delete of an unpublished member is not checked (`backend/open_webui/utils/agent_publish.py:289-302`). The spec's sentence (`specs/webui-agent-member-dependents/spec.md:5`) reads as if every delete were checked; that difference predates this group and is reported apart.
- **`getErrorMessage`** (`src/lib/apis/openai/index.ts:3-14`) returns a string error as it is, so a failure whose `detail` is a string shows the same text as `${e}` today; an object `detail` shows its `message` instead of `[object Object]`.
- **Existing keys** (zh-CN): `Delete` 删除; `These published teams list it as a member:` 以下已发布的团队把它列为成员：. No key `Delete this agent?` or `Keep` exists.
- **Owner decision of 2026-12-12.** The delete confirmation has its own texts: title 删除此智能体？, the same body, buttons 删除 and 保留. The flow therefore gains a parameter for the texts, beyond the issue's boundary ("a change to `AgentPublishFlow`" was out of scope).

- [ ] 27.1 The client's argument and the flow's texts, each test first; delete through the flow.
  - **`deleteModelById(token, id, confirmDependents = false)`**: with `true` the URL ends in `/models/model/delete?confirm_dependents=true`; without it the request is byte for byte what it was; what it throws and logs is unchanged. Cases in `index.test.ts` beside the other two clients': the URL three ways with method, headers and body; a refused answer throws its `detail` (not the body) and logs the body.
  - **The flow**: `run`'s fourth parameter `action: 'unpublish' | 'delete' = 'unpublish'` picks the confirmation's texts, set in the callback that opens the confirmation together with `teams` (for example `ask(() => { teams = dependents; deleting = action === 'delete'; })`), so the texts belong to the run that opened it: for `'delete'` the title `$i18n.t('Delete this agent?')`, confirm `$i18n.t('Delete')`, cancel `$i18n.t('Keep')`; for `'unpublish'` those of group 25, unchanged. The body and the list are the same for both. The editor and the cards' switch do not pass it. Two new keys through `npm run i18n:parse`, zh-CN `Delete this agent?` 删除此智能体？ and `Keep` 保留; every other locale `""`. Cases: with `'delete'` the dialog's title and buttons are the delete texts and the names are listed; agreement repeats the request with `true`; a decline calls `declined` and resolves `undefined`; without the parameter the existing cases pass unchanged.
  - **The page**: `deleteModelHandler` runs `publishFlow.run((confirm) => deleteModelById(localStorage.token, model.id, confirm), [], undefined, 'delete')`, under the same flag `publishing` as the switches: it sets it, clears it in a `finally`, and does not start while it is set (the switches are disabled meanwhile; the 删除 button, outside the fieldset, is not, and a delete confirmed while another request of the flow is pending, a toggle's, another delete's or a repeated request, is dropped without a message; a dialog of the flow covers the page while it is open). A rethrown error is shown with `toast.error(getErrorMessage(e))`. A result shows `Deleted {{name}}` and reads the list again as today; no result (a decline) leaves the list as it is. The `_models` refresh stays where it is. The page states its line count before (317) and after; the licence lines (`:186-188`) stay byte for byte.
  - **Not tested by Vitest**: the page has no test file until group 31; its handler is reached by the browser alone. Not tested at all, review only: the dropped delete during a pending request; the failure toast of `getErrorMessage` (a 409 after agreement, another error).
- [ ] 27.2 The browser cases, in the test of (#1089) (`agent center: a member publishes from the cards, one toggle at a time`), before its `memberCheck()` (`:679`), with the rows it already has.
  - **Row**: `doomed`, the member's published agent on the public LLM: added to the destructuring and its tag list (`:509`) and to the `ids` passed to `expectListed` (`:566`); created before the team (`:559`), which lists it beside `listed` (`meta.team.members: [listed.id, doomed.id]`); pushed to `rows.agents` after its fixture returns, and `deleted: [doomed.id]` written in the `rows` literal (`:517-522`), as the first test does (`:103`), so that a failure after the page's delete does not make the cleanup throw over it.
  - **Step**, with a response waiter of its own on the pathname `/api/v1/models/model/delete` (the `access` helper waits on the access update only), and the confirmation's buttons found inside `getByRole('dialog', { name: '删除此智能体？', exact: true })` (the card's own button is named 删除 too): 删除 on `doomed`, then 确认 in the dialog 确认要继续吗？: the delete answers 409; the confirmation lists the team, with the buttons 删除 and 保留; 保留: the dialog is gone, the card is still listed, the agent reads 200 through the API, and then, after that read, no toast holds `已删除 ${doomed.id}` (an absence: it proves something only because the API round trip gives a wrongly shown toast time to appear, so it stays after the read). Again 删除, 确认: 409; 删除 in the confirmation: the delete with the confirmation answers 200, one toast holds `已删除 ${doomed.id}`, the card is gone, the agent reads 404. Screenshot `agent-center-delete.png` with the confirmation open.
  - **The declared list** gains `{ status: 409, path: '/api/v1/models/model/delete', times: 2 }`: two more client lines.
  - **Mutations**, each restored, each red at a named assertion: the client never sending the parameter (Vitest; browser: the agreed delete answers 409 again); the flow ignoring `action` (Vitest: the delete texts; browser: the title 删除此智能体？); the page calling the client directly instead of the flow (browser: no confirmation after the 409); the page treating a result without a value as success (browser: the toast count after 保留).
  - **Matrix**, the "Agent center" row: Verify "Playwright `agent-center.e2e.ts`, zh-CN. Admin: 2 agents, search, 编辑, 删除, dialog. Member: 全部, 我的, texts, 召唤, clicks, disable, 发布, 删除. 31: page 2, team"; Evidence "Screenshots in `.run/ui-evidence/`, only declared refusals; editor holds each name, deleted row 404; 我的 sends `created`; cards: marks, +2; 发布, 删除: stored, refused, asked, failed", within the widths 164 and 183.
  - **Outside the issue's stated boundary**, named in the pull request and on the issue: `AgentPublishFlow.svelte` and its test (the texts, by the owner's decision), `src/lib/i18n/` (two keys), the matrix row.

Estimated diff: about 150 to 225 lines by the count of the parts (the client 3 and its cases 30 to 45, the flow 8 and its cases 40 to 60, the page 15 to 25, the browser step 50 to 80, the matrix 2); within the gate.

Verify with `make test-frontend`, `make coverage-gate PART=frontend`, `make typecheck`, `make lint-scoped`, `make anti-drift`, `make fmt-check`, `make doc-gate`, `make verify-ui`.

Risk packs:

- Error handling — selected: the 409 on delete, whose client throws the second shape. Covered by 27.2; the failure toast by review.
- Concurrency / shared state — selected: the delete shares `publishing` and the one flow instance with the switches; the switches are disabled while a delete runs; a delete confirmed during another pending request is dropped. Review only (the page has no Vitest file).
- Public API — selected: one client sends the new parameter. Covered by 27.1.
- Legacy compatibility — selected: the flow without `action` keeps the texts of group 25 (its existing cases); the client without the argument sends what it sent. Covered by 27.1.
- Every other pack — not selected.

Suggested fixture level: compact - one error path on one action of one page.
Minimal mergeable slice: atomic - the client argument without the page using it is an export without a caller.

## 28. Editor wording

Depends on: 19.

Facts found before the work (2026-12-12), which the tasks below rest on.

- **Modes.** `preset` defaults to `true` (`ModelEditor.svelte:44`); the create and the edit page do not pass it; the administrator's LLM settings page passes `preset={false}` (`admin/Settings/Models.svelte:1244`). `ModelEditor.svelte` has 1038 lines (cap 1074; this group adds at most 9).
- **The strings with 模型** that agent mode renders, 17 (rendered text, placeholders and toasts; tooltips excluded):
  - both modes, in `ModelEditor.svelte`: the name placeholder `Model Name` (`:682`), the id placeholder `Model ID` (`:699`), the description placeholder (`:755`, shown with a custom description), the heading `Model Params` (`:784`), the system-prompt placeholder (`:795`), the toasts `Model ID is required.` (`:237`) and `Model Name is required.` (`:244`);
  - agent mode only, in `ModelEditor.svelte` inside `{#if preset}` or behind `preset &&`: the label `Base Model (From)` (`:711`), the selector's placeholder `Select a base model (e.g. llama3, gpt-4o)` (`:716`) and search placeholder `Search a model` (`:717`), the toast `Base Model is required.` (`:251`);
  - both modes, in `DefaultFiltersSelector.svelte:103`: the hint `To select default filters here, enable toggleable filters for this model first.`, rendered when `AgentBindings.svelte:55-62` finds a filter with `meta.toggle` that is global or selected; `AgentBindings` has no mode prop;
  - the create page: the duplicate-id toast (`create/+page.svelte:19-22`), the empty-id toast (`:28`; the editor's own id check runs first, so it is not reachable from the form), `Model created successfully!` (`:60`, before the page navigates to `/workspace/models`);
  - the edit page: `You do not have permission to edit this model` (`:30`), `Model updated successfully` (`:48`).
    `Model Name`, `Model ID`, `Search a model` and `Model updated successfully` are used elsewhere too (`ArenaModelModal.svelte`, the chat selector, `admin/Settings/Models.svelte`).
- **Not changed and without 模型 in the closed state**: every child the editor renders but `AdvancedParams` and `Capabilities` (`Knowledge`, the selectors, `PublishSwitch`, the access controls, the tags, `PromptSuggestions`); `DefaultFeatures`' 模型 texts are tooltips. The base-model `Selector` shows only its placeholder while closed; opened, its shared aria-label and list texts say 模型 (out of scope).
- **The name derives the id** on create (`ModelEditor.svelte:68-75`). Both inputs carry `required` (`:684`, `:702`) and the form has no `novalidate` (`:598`): the browser's own validation stops an empty name or id before `submitHandler` runs, so the toasts `:237` and `:244` are not reachable from the form. The create page's duplicate-id check runs in `onSubmit` (`create/+page.svelte:17-25`), after the editor's own checks, the LLM check included (`:250`). The editor has no id of its own; on the create page its one `<form>` holds the name, id, LLM block, description (shown by default, `enableDescription = true`, `:66`), parameters, bindings with the hint, and the submit button, not the page's chrome. The base-model selector's search field is portalled outside the form (`Selector.svelte:957-979`).
- **Existing browser specs on the old texts**: `e2e/agent-center.e2e.ts:180` and `e2e/agent-publish.e2e.ts:54`, `:434`, `:469` find the editor by the placeholder 模型名称; `e2e/agent-publish.e2e.ts:84` guards against the toast 基础模型为必填项。, which would no longer appear and so could not fail. Both run in the baseline `make verify-ui`. No unit test uses the old keys.
- **`npm run i18n:parse`** (`keepRemoved: false`) removes keys no code uses: `Base Model (From)`, `Select a base model (e.g. llama3, gpt-4o)`, `Base Model is required.` and the four toast keys of the two pages lose their only caller; `preset={false}` uses none of them.
- **The OCU run**: the spec list is the brace glob of `playwright.ocu.config.ts:9`; `REQUIRED_SPECS` is `scripts/verify-ui-ocu.py:86-100`; the nearest spec is `e2e/ocu-agent-editor-bindings.e2e.ts` (the admin LLM editor through `/?settings=admin%3Amodels`, `#model-item-${STUB_MODEL}`, 编辑; `enableStubProvider`; `collectErrors`, `createAgent`, `cleanUp`, `runPrefix` from `e2e/agent-fixtures.ts`; the stub LLM's row exists only after a save and is deleted by the cleanup). A filter counts as toggleable only when its module has a truthy `toggle` attribute (`routers/functions.py:232-233`); the pattern for creating and making one global is `e2e/ocu-video-switch.e2e.ts:15-24`.
- **`AGENTS.md`**: 28730 bytes, longest line 303 bytes; the row beginning "Video switch" is `:114`.
- **Owner decisions of 2026-12-12**: the texts below, each through a new key, no existing key re-valued; the `AGENTS.md` row accepted.

The new keys (English key → zh-CN), every other locale `""`:

| Where                   | Key                                                                                                               | zh-CN                                                                                           |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| name placeholder        | `Agent Name`                                                                                                      | 智能体名称                                                                                      |
| id placeholder          | `Agent ID`                                                                                                        | 智能体 ID                                                                                       |
| base-model label        | `LLM` (exists)                                                                                                    | 大模型                                                                                          |
| selector placeholder    | `Select an LLM`                                                                                                   | 选择一个大模型                                                                                  |
| selector search         | `Search LLMs`                                                                                                     | 搜索大模型                                                                                      |
| description placeholder | `Add a short description about what this agent does`                                                              | 添加一段简短描述，说明此智能体能做什么                                                          |
| heading                 | `Agent Params`                                                                                                    | 智能体参数                                                                                      |
| system prompt           | `Write your agent system prompt content here\ne.g.) You are Mario from Super Mario Bros, acting as an assistant.` | 请在此填写智能体的系统提示词\n例如：你是《超级马里奥兄弟》中的马里奥（Mario），扮演助理的角色。 |
| filters hint            | `To select default filters here, enable toggleable filters for this agent first.`                                 | 要在此处选择默认过滤器，请先为此智能体启用可切换的过滤器。                                      |
| toast                   | `Agent ID is required.`                                                                                           | 智能体 ID 是必填项。                                                                            |
| toast                   | `Agent Name is required.`                                                                                         | 智能体名称是必填项。                                                                            |
| toast                   | `LLM is required.`                                                                                                | 大模型为必填项。                                                                                |
| toast                   | `Error: An agent with the ID '{{modelId}}' already exists. Please select a different ID to proceed.`              | 错误：ID 为“{{modelId}}”的智能体已存在。请选择其他 ID。                                         |
| toast                   | `Error: Agent ID cannot be empty. Please enter a valid ID to proceed.`                                            | 错误：智能体 ID 不能为空。请输入有效的 ID。                                                     |
| toast                   | `Agent created successfully!`                                                                                     | 智能体创建成功！                                                                                |
| toast                   | `You do not have permission to edit this agent`                                                                   | 您没有权限编辑此智能体                                                                          |
| toast                   | `Agent updated successfully`                                                                                      | 智能体更新成功                                                                                  |

- [ ] 28.1 The browser spec first, red on today's strings: `e2e/ocu-agent-editor-wording.e2e.ts`, added to the brace glob of `playwright.ocu.config.ts` and to `REQUIRED_SPECS`.
  - **Setup**, under a run prefix, as the administrator, zh-CN, `collectErrors(page)` … `checkErrors(0)` (no path calls a failing API): a filter whose `Filter` class sets `toggle = True` (the backend reads the attribute from the instance, `routers/functions.py:232`), id `prefix.replaceAll('-', '_')` (a Python identifier, as `ocu-agent-editor-bindings.e2e.ts:30-39`), made global through `toggle/global` only, not activated (`AgentBindings.svelte:48-53` reads `is_global`; an inactive filter enters no chat filter chain and no integration menu); the stub provider enabled.
  - **Create page** `/workspace/models/create`, the base-model selector closed: the placeholders 智能体名称 and 智能体 ID, the label 大模型, the selector's placeholder 选择一个大模型; the hint under the default filters shows the agent text; a scan of the editor's rendered text (`innerText` of `page.locator('form').filter({ has: <the 保存并创建 button> })`) and of every `placeholder` attribute in it, the description's included (shown by default), finds no 模型 outside 大模型 (tooltips are not rendered while closed).
  - **Toasts**: with an ASCII name and no LLM, 保存并创建 shows 大模型为必填项。, which contains no 模型 outside 大模型. With the stub LLM picked (opening the selector shows 搜索大模型 as its search placeholder, asserted on the page: the field is portalled outside the form), saving shows 智能体创建成功！ before the page leaves. Opening the create page again with the same name (so the same derived id), the stub LLM picked, saving shows the duplicate-id toast with 智能体 (no API call). Opening the saved agent's edit page and saving shows 智能体更新成功.
  - **The LLM settings page**: the editor opened for the stub LLM reads 模型名称 and 模型 ID, shows 访问 and no switch named 发布, and its hint (the global filter is toggleable) is today's text with 模型. It is opened, never saved: opening creates no row (`ocu-agent-editor-bindings.e2e.ts:173`, `:176-178`), and a row left behind would turn that spec red at `:218`.
  - **Cleanup in `finally`**: the filter and the agent; screenshot `agent-editor-wording.png` of the create page with the hint shown. No row another spec counts (all under the prefix; the filter is deleted; were the deletion to fail, `ocu-video-switch` and `ocu-image-placeholder` filter by text and do not count, `e2e/ocu-video-switch.e2e.ts:48`, `e2e/ocu-image-placeholder.e2e.ts:216-217`).
  - **Not reached by the spec**, review only and stated in the pull request: the id-required and name-required toasts (`:237`, `:244`; the inputs' native `required` stops the submit first), the empty-id toast of the create page (unreachable from the form), the no-permission toast of the edit page.
- [ ] 28.2 The strings, through the keys above.
  - **`ModelEditor.svelte`**: the both-mode strings branch on `preset` (`preset ? $i18n.t('new') : $i18n.t('old')`, both literals, so `npm run i18n:parse` keeps both keys); the agent-only strings take the new key; `AgentBindings` receives `agent={preset}`. Line count before 1038, after at most 1047; the licence lines of the file stay byte for byte.
  - **`AgentBindings.svelte`**: a prop `agent = false`, passed to `DefaultFiltersSelector`, which shows the agent hint when it is set and today's hint otherwise. A Vitest case in `AgentBindings.test.ts`, red first: with a toggleable global filter, `agent` set shows the agent hint, unset shows today's.
  - **The two route pages**: their five toasts take the new keys (they render in agent mode only).
  - **The existing browser specs** follow the new texts, beyond the issue's boundary (named in the pull request and on the issue): `e2e/agent-center.e2e.ts:180` and `e2e/agent-publish.e2e.ts:54`, `:434`, `:469` find the editor by 智能体名称; `e2e/agent-publish.e2e.ts:84` guards against 大模型为必填项。. Nothing else in them changes.
  - The line budget is tight: by prettier's width the description and the system-prompt placeholders wrap (+2, +4), `agent={preset}` adds one, the name toast's ternary fits at exactly 100 columns; about +7 (1045). Keep the ternaries to the shortest form.
  - `AdvancedParams.svelte`, `Capabilities.svelte`, `admin/Settings/Models.svelte`, tooltips and every existing key's value: unchanged. `npm run i18n:parse` removes the seven keys named in the facts; none is used by `preset={false}`. `npm run i18n:parse`, then the zh-CN values of the table; every other locale `""`.
- [ ] 28.3 The matrix: `AGENTS.md:114` gains `; Agent editor wording` (owner accepted; the pull request shows `LC_ALL=C wc -c AGENTS.md` ≤ 32768 and the longest line ≤ 307 bytes); `docs/agents/verification-matrix.md` gains the row "Agent editor wording" after "Agent editor bindings", Verify "Playwright `ocu-agent-editor-wording.e2e.ts`, zh-CN, global toggleable filter: create page texts and toasts, edit save; the LLM settings editor", Evidence "Screenshot in `.run/ui-evidence/`, zero console/page errors; no 模型 outside 大模型 in the agent editor's text and placeholders, tooltips not scanned; LLM page unchanged", within the widths 56, 164 and 183.
  - **Mutations**, each restored, each red at a named assertion: one both-mode branch inverted (`preset` false in agent mode: the scan finds 模型); the hint flag not passed (the hint assertion); the LLM settings page given the agent texts (its 模型名称 assertion); the create toast on its old key (the created-toast assertion).

Estimated diff: about 230 to 290 lines by the count of the parts (the spec 150 to 200, `ModelEditor.svelte` about 33, the two existing specs 10, `AgentBindings` and `DefaultFiltersSelector` 10 to 12, their test 15 to 20, the two pages 10, the registrations 4, the matrix 3); within the gate.

Verify with `make verify-ui-ocu`, `make verify-ui` (the two existing specs), `make test-frontend`, `make coverage-gate PART=frontend`, `make typecheck`, `make lint-scoped`, `make anti-drift`, `make fmt-check`, `make doc-gate`.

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

Facts found before the work (2026-12-12), which the task below rests on.

- **The chat selector** (`src/lib/components/chat/ModelSelector/Selector.svelte`, 1302 lines) imports `getErrorMessage` (`:20`); its delete handler `confirmDeleteModel` puts the thrown value straight into the toast in two branches with the same text, `toast.error($i18n.t('Error deleting model: {{error}}', { error }));`: the workspace model branch (`model?.info?.base_model_id`) after `deleteModelById` at `:836`, and the Ollama branch after `deleteModel` at `:842`, which stays unchanged. `deleteModelById` throws `err.detail`: a string for most errors, the refusal's object (`code`, `message`, `dependents`) for the 409. `getErrorMessage` (`src/lib/apis/openai/index.ts:3-14`) returns a string as it is and an object's `message`, so the edited line reads `{ error: getErrorMessage(error) }`.
- **The administrator's import** (`src/lib/components/admin/Settings/Models.svelte`, 1261 lines) does not import `getErrorMessage`; `importModels` throws the parsed body (`src/lib/apis/models/index.ts:124-150`); the handler's line is `toast.error(e?.detail ?? $i18n.t('Invalid JSON file'));` (`:736`). svelte-check types the caught `e` there as `{}`, so each `e?.detail` costs one error: the obvious `e?.detail?.message ?? e?.detail ?? …` reads it twice and takes the repo-wide count to 7612 over the ceiling 7611, and a cast to `any` would add a lint finding. The edited line reads `detail` once: `toast.error(((d) => d?.message ?? d)(e?.detail) ?? $i18n.t('Invalid JSON file'));` (count 7611, found in the work and checked by svelte-check). A string `detail` has no `message`, so it shows as before; a `SyntaxError` from `JSON.parse` has no `detail`, so the fallback shows as before.
- Prettier's width (100, tabs of width 2) keeps each edited line on one line: the selector's at 99 columns, with exactly `{ error: getErrorMessage(error) }`; the import's at 95. The check is `make fmt-check`.

- [ ] 29.1 In the workspace model branch of the delete handler of `src/lib/components/chat/ModelSelector/Selector.svelte` (the line after `deleteModelById`, `:836`; the Ollama branch's line `:842` stays), pass the thrown value through `getErrorMessage`, which the file already imports, before it goes into the toast. In the import handler of `src/lib/components/admin/Settings/Models.svelte`, which does not import it and may not grow, read `detail.message` before `detail` in the expression that builds the toast. Each is an edit of one existing line: no import, no new function, no added line, and no confirmation flow. The pull request shows the two lines before and after and both files' line counts. It states what is not tested: no spec scenario drives either refusal through these two pages, so the text of the toast on a refusal is checked by review only. The chat selector is loaded by `make verify-ui`; no browser spec opens the models tab of the administrator's settings, so the import page is review-only as a whole.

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

Facts found before the work (2026-12-12), which the task below rests on.

- **The page** `src/lib/components/workspace/Models.svelte` (331 lines after group 27) imports from `$lib/stores` (`WEBUI_NAME`, `config`, `mobile`, `models`, `settings`, `workspaceActions`, `workspaceCounts`), `$lib/apis/models` (`deleteModelById`, `getModelItems`, `toggleModelById`, `updateModelAccessGrants`), `$lib/apis/openai` (`getErrorMessage`), `$lib/apis` (`getModels`), `$lib/apis/groups` (`getGroups`), `$app/navigation` (`goto`), `sortablejs`, and renders `AgentCard`, `AgentPublishFlow`, `ConfirmDialog` and `Pagination`. `onMount` awaits `getGroups`, then sets `loaded`; a reactive statement (`:72-74`) then calls `getModelList`, which calls `getModelItems(token, query, viewOption, null, 'updated_at', 'desc', page)` (`:130-138`) and sets `models` and `total`, and updates `workspaceCounts`.
- **Tabs**: a `role="tablist"` with two `role="tab"` buttons, 全部 (`All`, value `''`) and 我的 (`Mine`, value `created`), `aria-selected` on the current one (`:264-279`); the mount makes one request, which is 全部's (`aria-selected` true, the view option `''`): `onMount`'s `page = 1` assigns the same value and only `loaded = true` runs the reactive statement. A click on 我的 makes the second request (`'created'`, page 1); a click on 全部 then makes the third (`''`); a click on the tab already selected changes nothing and makes none. The client omits `view_option` when the value is empty (`src/lib/apis/models/index.ts:18-20`), so "全部 requests without `view_option`" is a call with `''`; assert with `toHaveBeenNthCalledWith` or `toHaveBeenLastCalledWith`.
- **Search**: the input labelled `Search Agents` (`:223-236`) requests after a 300 ms debounce with `page = 1`.
- **Pagination**: rendered only when `total > 30` (`:308-310`), `<Pagination bind:page count={total} perPage={30} />`; `common/Pagination.svelte` wraps bits-ui's `Pagination` (`PrevButton`, `Page`, `NextButton`).
- **Cards**: one `#model-item-<id>` row per item (`:287-304`). **Empty**: `No agents found` and the hint (`:311-320`); `null` before the first answer shows a spinner.
- **Test helpers**: the i18n store of `test/ocu-workspace-fixtures.ts` (returns the key); `vi.mock('$app/navigation', …)` has precedents (`src/lib/components/layout/Sidebar/UserMenu.test.ts`). The coverage invocation of `scripts/coverage-gate.sh:75` is `npx --no-install vitest run --passWithNoTests --exclude "e2e/**" --coverage --coverage.reporter=text …`; restricted to the page and without the gate's thresholds (no threshold applies here, and the list cases alone leave the action handlers uncovered): `npx --no-install vitest run src/lib/components/workspace/Models.test.ts --exclude "e2e/**" --coverage --coverage.reporter=text --coverage.include=src/lib/components/workspace/Models.svelte` (no `--passWithNoTests`).

- [ ] 31.1 Add a Vitest file for `workspace/Models.svelte` with the API clients replaced: the list renders one card per returned agent; 全部 requests without `view_option` and 我的 with `created`; typing in the search box requests with the query; the pagination control requests the next page; an empty result shows the empty text. No production code changes. Detail: the file is `src/lib/components/workspace/Models.test.ts`; it replaces the clients with `vi.mock` (`$lib/apis/models`, `$lib/apis`, `$lib/apis/groups`) and `$app/navigation`, never the page or its child components; the list cases assert the arguments of `getModelItems` (the query, the view option, the page) and what renders; the search case uses fake timers or waits past the 300 ms debounce; `getGroups` resolves `[]` (the page maps it before it sets `loaded`), `getModelItems` uses `mockResolvedValue` (the page chains `.catch`); the pagination case returns at least one item and `total: 31` and clicks bits-ui's next control `[data-pagination-next]` (it has no accessible name), and if a click in jsdom does not reach the page's `page`, the work stops and reports instead of replacing the child; each case waits for the call with `vi.waitFor`, then for the DOM (as `src/lib/components/chat/Settings/OcuSkillPreferences.test.ts:31-32`). The file starts with `// @vitest-environment jsdom`, mounts with `context: new Map([['i18n', i18n]])`, and types its items as `ComponentProps<typeof AgentCard>['model']`. The pull request shows the page's line coverage from the Vitest invocation that `scripts/coverage-gate.sh` uses, restricted to the page; the number is information here and is gated in group 33.

Estimated diff: about 220 lines.

Verify with `make test-frontend`, `make typecheck`, `make lint-scoped`.

Risk packs:

- Legacy compatibility — selected: the test pins the page as groups 15 to 27 and 30 left it. Covered by 31.1 being green without a production change.
- Every other pack — not selected: a test file.

Suggested fixture level: compact - one test file.
Minimal mergeable slice: atomic - one test file for the list half of one page; the actions are group 32.

## 32. Agent center: page test for the actions

Depends on: 31.

Facts found before the work (2026-12-12), which the task below rests on.

- **The file of group 31** is `src/lib/components/workspace/Models.test.ts` (174 lines): the clients of `$lib/apis/models`, `$lib/apis`, `$lib/apis/groups` and `$app/navigation` are `vi.fn`s; `render()` mounts the page and waits for the mount's request; real timers. With its five cases the page has 73.11% line coverage; the lines left are the action handlers, the tab bar's wheel scrolling (`Models.svelte:257-262`) and the clear-search handler (`:243-247`). Its search case's title says "from page 1", which it cannot fail on (the page is already 1).
- **The actions** in `workspace/Models.svelte`: edit, `openModel` (`:76-80`), calls `goto('/workspace/models/edit?id=' + encodeURIComponent(id))` for a writable row; summon is the card's link 召唤 with `href="/?models=<id encoded>"` (`AgentCard.svelte:162-164`), not a call; the enable switch (the switch without an accessible name), `toggleAgent` (`:82-92`), patches the row, calls `toggleModelById(token, id)` and refreshes the `models` store with `getModels`; the publish switch (named `Publish`), `publishAgent` (#1089), runs `updateModelAccessGrants(token, id, name, setPublished(grants, published), confirm)` through `AgentPublishFlow` and patches the row with the answer's grants; delete, the card's button `Delete` → the page's `ConfirmDialog` (`Confirm your action`, button `Confirm`) → `deleteModelHandler` (#1090) runs `deleteModelById(token, id, confirm)` through the flow with the delete texts; on a result it toasts and reads the list again from page 1.
- **The refusal** `deleteModelById` throws is the `detail` itself: `{ code: 'agent_has_dependents', message, dependents: [{ id, name }] }`; the flow then shows its confirmation `Delete this agent?` with the buttons `Keep` and `Delete`, and on `Delete` repeats with `true`.
- **Dialogs in jsdom**: `ConfirmDialog` activates `focus-trap` when shown; `AgentPublishFlow.test.ts:17-27` replaces `focus-trap` with an inert trap (a dependency, not the system under test). The page's `ConfirmDialog` is `bind:show` and opens after the mount, so its `in:fade` intro runs and calls `element.animate`, which jsdom lacks (the flow's dialog mounts with `show={true}` and plays no intro); `OcuSkills.test.ts:123-131` stubs `Element.prototype.animate` for the same case. The test's i18n returns the key, so marks are found by `data-cy` (`agent-card-disabled`, `agent-card-unpublished`, `AgentCard.svelte:87`, `:90`), and the card's own button is also named `Delete`. The publish switch renders only for a caller who may publish (`mayPublish`, `agent-publish.ts:40-42`): an `admin` in the `user` store.

- [ ] 32.1 Extend the Vitest file of group 31: delete asks for confirmation and then calls the client and removes the card; a refused delete with dependents shows the confirmation and the confirmed request carries the confirmation; the enable switch calls the toggle client; the publish switch runs the access update through the flow; summon and edit navigate. No production code changes. Detail: `focus-trap` is replaced as in `AgentPublishFlow.test.ts:17-27` and `Element.prototype.animate` is stubbed in `beforeAll`/`afterAll` as in `OcuSkills.test.ts:123-131`; the `user` store holds an administrator for the publish case and is reset after each case; the delete case asserts the dialog `[role="dialog"][aria-label="Confirm your action"]`, `deleteModelById(token, id, false)` after `Confirm` (the mock resolves `true`: the page acts only on a truthy result), and the card gone after the list is read again (`getModelItems` answers `[a, b]` then `[b]` with `mockResolvedValueOnce`); the refused delete rejects first with the refusal object and resolves `true` the second time, asserts the confirmation `[role="dialog"][aria-label="Delete this agent?"]` and the team's name, finds its `Delete` button inside that dialog by text (as `AgentPublishFlow.test.ts:367-371`), and after it the second call with `true`; the enable case asserts `toggleModelById(token, id)` and the mark `[data-cy="agent-card-disabled"]`; the publish case asserts `updateModelAccessGrants` with the wildcard read grant and `false` (the mock resolves `{ access_grants: [{ principal_type: 'user', principal_id: '*', permission: 'read' }] }`: the page stores the answer's grants), and the mark `[data-cy="agent-card-unpublished"]` gone after the answer; edit asserts `goto` with the encoded id; summon asserts the link's `href` with an id that needs encoding. Two more cases close the lines group 31 left, and one title of group 31 is corrected: list-half work beyond the issue's "Out of Scope", taken here because the review of (#1159) handed it to this file and (#1096)'s gate measures the whole page: the wheel on the tab bar scrolls it (`new WheelEvent('wheel', { deltaY: 40, bubbles: true, cancelable: true })` on the tab list's scroll container: `scrollLeft` becomes 40; jsdom keeps `scrollLeft` as a plain number); the clear-search case types, waits for the debounced request (so no timer outlives the case), goes to page 2 (`total: 31`, `[data-pagination-next]`), clicks `Clear search`, and asserts the input empty and `toHaveBeenLastCalledWith(...request('', '', 1))`, not a call count (going from page 2 to 1 makes two requests: the reactive one and the explicit one); the search case of group 31 drops "from page 1" from its title. Each new case has a mutation that turns it red, restored: of the page for every case but summon, whose mutation is in `AgentCard.svelte:162` (the `encodeURIComponent` dropped). The pull request shows the page's line coverage as in group 31, and it is 80% or more.

Estimated diff: about 250 lines.

Verify with `make test-frontend`, `make typecheck`, `make lint-scoped`.

Risk packs:

- Legacy compatibility — selected: the test pins the actions of the page. Covered by 32.1 being green without a production change.
- Every other pack — not selected: a test file.

Suggested fixture level: compact - one test file.
Minimal mergeable slice: atomic - the cases of the actions in one file; the list cases merged with group 31.

## 33. Agent center: rename the page file

Depends on: 32.

Facts found before the work (2026-12-13), which the tasks below rest on.

- **Sizes**: the page `src/lib/components/workspace/Models.svelte` has 331 lines (under 800); its test `Models.test.ts` has 382 lines and gives the page 97.88% line coverage (#1160).
- **Two importers**: the route page `src/routes/(app)/workspace/models/+page.svelte:5` (`import Models from '$lib/components/workspace/Models.svelte'`, used as `<Models />` at `:22`) and the page's own test (`Models.test.ts:16`, mounted at `:77`). No spec, script, `constraints.yaml`, `knip.json` or `jscpd.json` entry names the page's path.
- **Lint findings left**: the L3 config (`npx --no-install eslint --no-eslintrc -c .eslintrc.cjs -f unix <file>`, as `scripts/lint-scoped.sh:68` runs it) reports three on the page and none on the test: `Sortable` imported and unused (`:3`), `mobile` imported from `$lib/stores` and unused (`:14`), and `groupIds` assigned and never read (`:47`). `groupIds` is the only use of the `getGroups` answer: `onMount` awaits `getGroups(localStorage.token)` and maps it into `groupIds` (`:191-192`) before it sets `loaded`. The groups were read by an upstream filter that the earlier groups removed.
- **Scope**: `scripts/change-scope.sh:41-43` lists `git diff --name-status --diff-filter=ACMR` against the upstream base and reports a rename as `A`, so a renamed path is in scope as a new file and the size, lint and coverage gates hold it as one the fork added.
- **Documents naming the old path**: `docs/plans/2026-12-08-agent-platform.md:290` (the row of the files over the limit, which already says the page is renamed last) and `:452` (Decision Ledger 40, which names both names); `docs/decisions/implemented/architecture/2026-12-11-agent-center-in-place.md:15` (the record of group 18, which #1081 points to); `docs/decisions/implemented/process/2026-12-11-agent-list-community-surfaces-removed.md:18`. `AGENTS.md`, `CONTEXT.md`, `docs/agents/` and the e2e specs do not name it.

- [ ] 33.1 Move `workspace/Models.svelte` to `workspace/AgentCenter.svelte` and its test with it, and change the import in `src/routes/(app)/workspace/models/+page.svelte`. Detail: `git mv` both files (the test becomes `AgentCenter.test.ts` and imports `./AgentCenter.svelte` as `AgentCenter`); the route page imports `AgentCenter` and renders `<AgentCenter />`; the pull request shows `git diff --stat -M` pairing both paths. From here the gates treat the page as a file the fork added (`scripts/change-scope.sh` reports a renamed path as added): 80% line coverage, no lint finding, at most 800 lines. If the page is above 800 lines when this group starts, stop and report.
- [ ] 33.2 `make coverage-gate PART=frontend` passes for the new path. If it does not, add the missing cases to the test file in this pull request.
- [ ] 33.3 Clear the lint findings that `make lint-scoped` reports for the new path. The page has seven today (four unused variables, one constant condition, one `any`, and the line ceiling); the groups before this one remove most of them with the code they delete. Fix what is left in place; if a finding needs more than a local edit, stop and report it. Detail: three are left (facts). The two unused imports are deleted. `groupIds` is deleted with the `getGroups` call and its import, since nothing reads the answer: the page then sets `loaded` without waiting for the groups request, and no rendered output changes. A failing groups request also no longer keeps the page on its spinner. The test drops its `getGroups` import (`:12`), its `$lib/apis/groups` mock (`:25`) and that mock's default (`:104`), and the pull request states the dropped request.
- [ ] 33.4 Correct the paths where documents name the old file: `docs/plans/2026-12-08-agent-platform.md`, the decision records `2026-12-11-agent-list-community-surfaces-removed` and `2026-12-11-agent-center-in-place` (group 18), and any other place a search for `workspace/Models.svelte` under `AGENTS.md` and `docs/` finds then. Detail: the record of group 18 names the new path in its context sentence (`:15`) and no longer names the old file. The community record (`:18`) names the new path for the page that held the handler. In the plan, the row (`:290`) records the file as it stood at planning time (940 lines), and Ledger 40 (`:452`) records the decision to rename it; both already name `AgentCenter.svelte` as the end state and stay as they are. The record's Consequences (`:33`) says this group corrects the plan's paths: the plan's two mentions describe the rename itself and stay, so `:33` is met by the two records; the pull request names `:33` when it says so. The community record lies outside the issue's PR Boundary, which names only the record of #1081; it is corrected because 33.4 and the record's `:33` name it, and the pull request says so.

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

## 36. Administrator's model list: agent rows (follow-ups #1114 and #1098)

Depends on: 33.

Owner decisions (#1114 and #1098, 2026-12-10; #1098, 2026-12-13):

- The list reads an agent row's stored grants and shows the row's kind.
- An agent row is not offered "Make Public" (设为公开): it offers the agent editor instead.
- Agent and team rows lose the hide item and the Shift hide button, because an agent has no hidden state.
- Arena rows keep their behaviour.
- From #1098 two items remain: an LLM row's public switch shows a refusal instead of swallowing it, and an LLM row's hide switch reports success only when it had one.

Facts found before the work (2026-12-13), which the task below rests on.

- **The page.** `src/lib/components/admin/Settings/Models.svelte` has 1261 lines and may not grow (the rule above).
  - `isPublicModel` and `isSharedModel` (`:114-120`) read the top-level `model.access_grants`.
  - `modelAccessLabel` and `modelAccessClass` (`:125-143`) and the view filters 公共/私有 (`:158-159`, where 私有 is "not public", so a shared row is listed there) use them.
  - `isPresetModel` (`:122-123`) tells a workspace model from an LLM.
  - The page is the admin settings dialog, reached at `/?settings=admin%3Amodels`; `/admin/settings/models` redirects there.
- **Where an agent's grants are.** An agent or team row comes only from `getModels`, with `preset: true` (`backend/open_webui/utils/models.py:229`) and its stored grants at `info.access_grants` (`:238-248`). It is never merged with a base row: `getBaseModels` returns only rows without `base_model_id`, and a custom row whose id matches a provider is skipped (`:210-211`). Nothing copies the grants to the top level, so after a page load every agent reads 私有. The only top-level write is the toggle's `models.map` (`Models.svelte:574-576`).
- **Kind.** `modelKind` (`src/lib/utils/agent-kind.ts:11-15`) returns `agent`, `team` or `llm`; arena rows are `llm`. The same badge (`Agent` 智能体 / `Team` 团队, nothing for an LLM) is written out twice already:
  - `ModelItem.svelte:126-130`, with `data-cy="model-kind-badge"`, which `e2e/ocu-selector-kinds.e2e.ts:20` asserts;
  - `workspace/Models/AgentCard.svelte:44-45,83-85`, with `markClass`, which also styles 未发布 and 已禁用.

  `isPublished` (`src/lib/utils/agent-publish.ts:26-30`) is the wildcard test the page repeats.

- **The public item** is offered on every row:
  - the menu `Models/ModelMenu.svelte:155-168`, which has its own copy of `isPublicModel` at `:49-52`;
  - the Shift quick button `Models.svelte:1100-1120`.

  Both call `toggleModelPrivacyHandler` (`:554-590`), which builds the new grants from the top-level field and swallows any refusal (`.catch(() => null)` at `:571`).

- **Editing.** The row's name (`:957`) and the pencil button (`:1129`, `aria-label` `Edit`) already call `openModelHandler` (`:607-614`). For a preset row it closes the settings dialog (`showSettings.set(false)`) and goes to `/workspace/models/edit?id=…`, which is also the editor of a team (`AgentCenter.svelte:71-75`).
- **Hide.**
  - The menu item 隐藏模型 (`ModelMenu.svelte:69-73`, `hideHandler`) and the Shift hide button (`Models.svelte:1033-1050`) call `hideModelHandler` (`:525-551`).
  - The handler awaits `upsertModelHandler(…, false)` (`:468-497`), which catches every error to `null` and returns nothing; it then flips the row's `hidden` and toasts 已隐藏/已可见 whatever happened.
  - On an agent row the request always fails: the row has no `params`, so the update answers 422 (`backend/open_webui/models/models.py:174-182`), and the server drops an agent's `hidden` since #1073 (`utils/models.py:239-240`).
- **Texts that exist** (no new key):
  - `Agent` 智能体, `Team` 团队, `Public` 公共, `Shared` 已分享, `Private` 私有;
  - `Make Public` 设为公开;
  - `Failed to update status` 更新状态失败, used today only for a user's status.

  `getErrorMessage` (`$lib/apis/openai`) reads a refusal's `message` (#1092, #1158); a 422's array `detail` falls back to its generic text.

- **The harness.** The baseline stack serves no model: with no provider, `get_all_models` returns `[]` before it adds custom and arena rows (`utils/models.py:112-113`; `scripts/dev-env.sh:67,69`). So the list is empty in the baseline run.
  - The OCU run's spec `e2e/ocu-agent-editor-bindings.e2e.ts:200-225` opens this page: it turns on the stub provider (`enableStubProvider`, undone at the end) and lists `STUB_MODEL`. It asserts neither the access labels nor the menu.
  - The OCU run lists its specs explicitly in `playwright.ocu.config.ts:9` and `scripts/verify-ui-ocu.py:86-101` (`REQUIRED_SPECS`), and runs one worker.
- **The operator document** `docs/agent-platform-permissions.md` tells agent rows from LLM rows by name: the paragraph before 设为公开 (`:88`) and its step 1 (`:90`) have the operator write the agents' names down first, step 3 (`:92`) has them click a name to find out, and the check (`:124`) refers to both steps. Arena rows are skipped by name (`:86`). The check opens with "a failed 设为公开 shows no error" (`:121`, #1098).

- [ ] 36.1 Tests first, shown red.
  - **A Vitest file for a new module `src/lib/components/admin/Settings/Models/model-access.ts`:**
    - an agent or team row's grants are read from `info.access_grants`, an LLM's from the top level, and a missing or non-array value is `[]`;
    - the access state (`public`, `shared`, `private`) follows those grants.
  - **A Vitest file for `ModelMenu.svelte`:**
    - an agent row and a team row offer neither the public item nor the hide item, and offer `Edit`, which calls the menu's new `editHandler`;
    - an LLM row and an arena row offer the public and hide items as before, and no `Edit`.
  - **A Vitest file for the new badge component:** `Agent`, `Team`, nothing for `llm` and `null`.
  - The page itself has no unit test (an inherited file of 1261 lines with many clients); 36.4 proves its wiring.
- [ ] 36.2 The module holds what the page and the menu repeat:
  - `grantsOf(model)`, decided by `modelKind`;
  - the access state built on `isPublished`;
  - the state's colour class, moved from `modelAccessClass`.

  The page's `isPublicModel`, `isSharedModel` and `modelAccessClass` go, and so does the menu's copy; both import the module. `modelAccessLabel` keeps only the `$i18n.t` of the state. The label, its colour and the two view filters then read the stored grants for agent rows too.

- [ ] 36.3 The page, the menu and the badge:
  - **Kind badge.** One component, `src/lib/components/common/ModelKindBadge.svelte`, takes `kind: 'agent' | 'team' | 'llm' | null` and renders `Agent`/`Team` (nothing for `llm` and `null`) with `data-cy="model-kind-badge"`. It is used by:
    - the admin row;
    - `ModelItem.svelte`, whose two spans it replaces;
    - `AgentCard.svelte`, whose kind spans it replaces (`markClass` stays for 未发布 and 已禁用).

    It adds no text and has the same look in all three places.

  - **Agent and team rows.**
    - The menu shows `Edit` (the menu's new `editHandler`, which the page wires to `openModelHandler(model)`, so the settings dialog closes) in place of the public item, and no hide item.
    - The Shift quick public and hide buttons are not rendered on such a row.
    - `toggleModelPrivacyHandler` and `hideModelHandler` return at once for one, as a second guard.
  - **An LLM row's refusal (#1098).** `toggleModelPrivacyHandler` catches the error and shows `toast.error(getErrorMessage(error))`; the row and the success toast change only on a result.
  - **An LLM row's hide (#1098).** `upsertModelHandler` returns its result (its catches stay). `hideModelHandler` flips the row and toasts success only on a result, and otherwise toasts `Failed to update status`. The other callers of `upsertModelHandler` keep their behaviour; the silent failure of the admin edit is #1137's remaining item, decided separately.
  - **Arena rows**: no change.
  - **Size**: `Models.svelte` ends at 1261 lines or fewer. If it does not, the two handler guards go first (the menu and the Shift buttons already hold the rows back); if it still does not, the work stops and reports.

- [ ] 36.4 A browser spec in the OCU run, `e2e/ocu-admin-model-list.e2e.ts`, written like `ocu-agent-editor-bindings.e2e.ts`: it turns on the stub provider and undoes it at the end; it makes rows through `e2e/agent-fixtures.ts` under its run prefix and removes them.
  - **Rows**: a published agent whose base is an LLM row made by `publishLlm` under the prefix (a DB row that the list does not show); a shared agent (one user grant); a private agent.
  - **On the page**, as the administrator, at `/?settings=admin%3Amodels`, narrowed by the prefix:
    - the published agent reads 公共, the shared one 已分享 and the private one 私有, each with the badge 智能体;
    - the view 公共 lists the published agent, and 私有 lists the other two;
    - an agent row's menu has 编辑 and neither 设为公开 nor 隐藏模型, and 编辑 closes the settings dialog and opens the agent editor;
    - searched by name, the `STUB_MODEL` row and the arena row still offer 设为公开;
    - no page or console error.
  - **Registration**: added to `playwright.ocu.config.ts` and `REQUIRED_SPECS`; a row in `docs/agents/verification-matrix.md` within its column widths; the surface "Admin model list" on the Verification Matrix line of `AGENTS.md` that ends with `Agent editor wording` (`AGENTS.md:114`, 153 bytes now; size and line rules above). A membership assertion for the new spec in `scripts/test_verify_ui_ocu_repeat.py`, with `make test-verify-ui-ocu-repeat`, is optional.
  - **Regression**: the run also gives `e2e/ocu-selector-kinds.e2e.ts`'s badge check against the new component.
- [ ] 36.5 `docs/agent-platform-permissions.md`: the paragraph before 设为公开 (`:88`), its steps 1 and 3 and the check's reference (`:124`) tell agent rows by their badge 智能体 or 团队 and by the menu offering 编辑 instead of 设为公开, not by writing names down; arena rows are still skipped by name (`:86` stays). The check's opening (`:121`) says that a failed 设为公开 now shows the server's message, and keeps the advice to check with an ordinary user.

Estimated diff: about 390 lines.

| Part                                            | Lines |
| ----------------------------------------------- | ----- |
| Module and its tests                            | 110   |
| Menu and its test                               | 60    |
| Page (net zero, but re-indented blocks)         | 60    |
| Badge, its test, and its two other users        | 40    |
| Browser spec with its provider undo and cleanup | 130   |
| Documents                                       | 30    |

Under the standing rule for this change a pull request above 400 lines carries `diff-limit-exempt` with its reason and its real count.

Verify with `make test-frontend`, `make typecheck`, `make lint-scoped` (the page's ratchet), `make anti-drift`, `make verify-ui`, `make verify-ui-ocu`, `make doc-gate`, `make decisions-verify`.

Risk packs:

- **Auth / permissions** — selected: the list could replace an agent's grants with the wildcard alone and publish it. Covered by 36.1's menu cases and 36.4.
- **Legacy compatibility** — selected: LLM and arena rows keep their public and hide items and their labels, and the chat selector keeps its badge. Covered by 36.1, 36.4 and `ocu-selector-kinds.e2e.ts`.
- **Error handling** — selected: the LLM row's refusal and hide failure were silent or reported as success. Covered by 36.3; the toasts are review-only (no case in the harness reaches a refusal on an LLM row), and the pull request says so.
- **Documentation** — selected: the operator document. Covered by `make doc-gate`.
- **Every other pack** — not selected.

Suggested fixture level: compact - one page, its menu, a module, a badge and a browser spec; no server change.
Minimal mergeable slice: atomic - the stored grants, the kind and the missing public item must land together, or the list still invites the wrong click.

## 37. Agent center: the latest list answer and the tab count (follow-ups #1122 and #1127)

Depends on: 33.

Owner decision (#1127, 2026-12-13): option 1. The page writes the Workspace tab count 智能体 only for an unfiltered request: no query, the view 全部.

Facts found before the work (2026-12-13), which the task below rests on.

- **The loader.** `getModelList` (`src/lib/components/workspace/AgentCenter.svelte:121-145`) awaits `getModelItems(token, query, viewOption, null, 'updated_at', 'desc', page)` and then assigns `models` and `total`. It has no request counter, so whichever answer arrives last wins (#1122).
  - It also writes `workspaceCounts.models = total` (`:141`) for every answer, so after 我的 the tab shows the caller's own count, and after a search the number of matches (#1127).
- **Its callers**:
  - the reactive statement on `loaded`, `page` and `viewOption` (`:67-68`);
  - the search box's 300 ms debounce (`:222-225`, timer `searchDebounceTimer`, `:51`), which is not cleared when the page is destroyed, so one request can follow an unmount (observed in #1159);
  - the clear-search button (`:238`);
  - the delete handler (`:172`).
- **The tab count's other writer** is the Workspace layout. `src/routes/(app)/workspace/+layout.svelte:68-80` sets it from its own unfiltered request, and `:39-41` reruns that on every change of `$page`, that is on every navigation under `/workspace`. Clicking 我的 or typing a search does not change the URL, so within one visit only the page writes.
- **The page test** `src/lib/components/workspace/AgentCenter.test.ts` (#1159, #1160, #1161) replaces the clients with `vi.fn`s and uses real timers. Its search case already sends a filtered request after the mount's unfiltered one.
- **The browser helper** `expectListed` (`e2e/agent-fixtures.ts:257-268`) waits for the list before it types, which avoids the race. The page's own list requests carry the order; the layout's count request carries none (`e2e/agent-center.e2e.ts:49`).
- **Comments that the change makes wrong**:
  - `e2e/agent-fixtures.ts:253-255` says the page applies list answers in arrival order;
  - `e2e/agent-center.e2e.ts:303` says the case's wait is why no late unfiltered answer replaces the search;
  - `e2e/workspace-tabs.e2e.ts:87-88` says the list page overwrites the count with its filtered total.

- [ ] 37.1 Tests first, shown red, in `AgentCenter.test.ts`:
  - **Latest answer wins.** The mount's unfiltered answer is held back (`mockReturnValueOnce` of a deferred promise); a typed query's answer resolves first; the held answer then resolves. After a macrotask and `flushSync`, the rows of the filtered answer stay; `vi.waitFor` cannot show that something did not happen.
  - **The tab count.** `beforeEach` resets `workspaceCounts` (a module store that `vi.resetAllMocks` does not reach). Each step answers a different `total`, and each step's count is asserted after that step's rows have rendered:
    - the mount (T0) writes T0 over a non-null sentinel set before the mount;
    - 我的 (T1) leaves T0;
    - 全部 (T2) writes T2;
    - a typed search (T3) leaves T2;
    - clearing it (T4) writes T4.
  - **The timer.** A query typed and the page destroyed before 300 ms send no request; the case waits 400 ms after the unmount, and sets `component = undefined` so that `afterEach` does not unmount twice.
- [ ] 37.2 A browser assertion in `e2e/agent-center.e2e.ts`, red before the change.
  - **The case**: the member case (`:232`).
  - **The count**: read from `memberPage.locator('a[data-workspace-tab="models"] span').nth(1)`, as `e2e/workspace-tabs.e2e.ts:92` reads it.
  - **The baseline**: read after the search is cleared at `:313` and `#model-list` is visible, that is before `expectListed` at `:316`. After the change that clear is the visit's last unfiltered write.
  - **The comparisons**: `toHaveText(baseline)` after `expectListed(prefix)` at `:316`, after 我的 with one row (`:348-349`), after 全部 with the query (`:353`), and after the author search (`:354`). All reads come before the `goto('/workspace/skills')` at `:364`.
  - **Red before the change**: the old page writes 3 after the prefix search and 1 after 我的.
  - **Stable under parallel specs**: the layout's count request went out at the `goto` of `:290` and does not repeat without a navigation (facts).
- [ ] 37.3 The page:
  - **Request order.** `getModelList` takes a sequence number before it awaits, and an answer applies only if its number is still the latest.
  - **The count.** Before the await, `getModelList` records the request's `query` and `viewOption` with its sequence number. It writes the count only when the number is still the latest and the recorded `query` is `''` and `viewOption` is `''`. It does not read the values after the await, because `query` follows the input as it is typed.
  - **The timer.** An `onDestroy` clears `searchDebounceTimer`.
  - **The browser helper.** `expectListed` keeps its wait (it still orders the helper's own steps), and the pull request says so.
  - **The three comments in the facts** are corrected:
    - `agent-fixtures.ts:253-255` says the wait orders the helper's steps, not that the page applies answers in arrival order;
    - `agent-center.e2e.ts:303` loses the claim about the late answer;
    - `workspace-tabs.e2e.ts:87-88` says the page writes the count only for an unfiltered list.
  - **Scope.** The Skills, Knowledge and Prompts pages keep their pattern (out of scope by #1127).
  - **Accepted consequence.** Under option 1 a delete in the view 我的 or during a search leaves the count one too high until the next navigation or the next unfiltered answer. Only option 2 repeats the count after a delete, so the delete path gets no refresh here. The pull request's Risk says so.
  - **Accepted residue.** A stale request that fails still shows its error toast, because the client's catch runs before the sequence check.

Estimated diff: about 120 lines (page 15, unit cases 80, browser assertion 20).

Verify with `make test-frontend`, `make typecheck`, `make lint-scoped`, `make coverage-gate PART=frontend` (the page is held to 80%), `make verify-ui`.

Risk packs:

- **Concurrency / shared state / ordering** — selected: overlapping list requests and a timer after destroy. Covered by 37.1.
- **Legacy compatibility** — selected: the tab count still follows the unfiltered list and the layout. Covered by 37.1 and 37.2.
- **Every other pack** — not selected.

Suggested fixture level: compact - one page function, its tests and one browser assertion. The ordering pack and the store with two writers are selected, but the ordering is inside one component and the store's writers change only their condition: there is no shared entry point and no format change.
Minimal mergeable slice: atomic - the two issues are the same function.

## 38. Agent center: a failed enable toggle (follow-up #1135)

Depends on: 37.

Owner decision (#1135, 2026-12-13): option 1. Await the request, show a toast on failure and set the switch back; no new endpoint, `routers/models.py` unchanged.

Facts found before the work (2026-12-13), which the task below rests on.

- **The handler.** `toggleAgent` (`src/lib/components/workspace/AgentCenter.svelte:80-89`, its comment at `:79`):
  - replaces the list item with the requested `is_active`;
  - starts `toggleModelById(token, id)` without awaiting or catching it;
  - then awaits `getModels` into the `_models` store.

  A failed request is an unhandled rejection: no toast, and the card keeps the requested state (the mark 已禁用, the dimming, 召唤 shown or hidden) while the server keeps the old one.

- **The endpoint flips** the stored value (`backend/open_webui/models/models.py:534`), so a retry from the stale view inverts the state.
- **The client** (`src/lib/apis/models/index.ts:255-285`) throws the answer's JSON (`{ detail }`) on a non-OK answer, or the network error. `getErrorMessage` (`$lib/apis/openai`, imported by the page at `:24`, used at `:112`) reads either.
- **The card** passes `<Switch state={model.is_active} …>` one way (`workspace/Models/AgentCard.svelte:194`), and `common/Switch.svelte` follows a change of its `state` prop. So replacing the item sets the switch back. The card shows 召唤 only while `is_active` is true (`:159`).
- **The page test** `AgentCenter.test.ts` pins the success path in "toggles the agent off through the enable switch" (`:399-412`): `toggleModelById` called, the mark 已禁用 shown, `getModels` called once. `toggleModelById` is a bare `vi.fn` there, so it resolves `undefined`.
- **The admin settings toggle** (`src/lib/components/admin/Settings/Models.svelte`, `toggleModelHandler`) is a sibling that #1135 keeps out of scope.

- [ ] 38.1 Tests first, shown red, in `AgentCenter.test.ts`:
  - **A rejecting client.** `toggleModelById` rejects with `{ detail: 'server message 9d1c' }`.
    - `toast.error` is called with the message: a `vi.spyOn` of `svelte-sonner`'s `toast` (a dependency, as `office-leave-guard.*.test.ts` spies on it), restored at the end of the case.
    - The row's mark 已禁用 is gone again, its switch reads on (`aria-checked="true"`), and the link `Summon` is shown again (as `:444-446` finds it).
    - `getModels` is called once, after the toast.
  - **Two quick clicks, both failing.** With the switch on, two clicks while the first request is pending (off, then on), each request held by a deferred promise; the first rejects, then the second. The switch ends on, and `toast.error` is called twice. Only this order tells the inversion from a restore of the value before the click, which would end off.
  - **Order on success.** The resolving case holds `toggleModelById`'s answer (a deferred promise). After the card shows 已禁用, `getModels` has not been called; once the answer resolves, it is called. The existing case keeps its assertions.
- [ ] 38.2 The page: `toggleAgent` replaces the item as before and awaits `toggleModelById` in a `try`.
  - **On an error** it shows `toast.error(getErrorMessage(error))` and inverts the item's current `is_active` (`{ ...m, is_active: !m.is_active }`), if the list still holds it. Each failure undoes its own flip, as the endpoint flips (facts). The card then agrees with the server however many clicks were pending, and in whatever order their answers arrive, while no list answer is applied between a click and its failure; an applied answer already holds the server's value (group 47). Restoring a value recorded before the click would not hold with two pending clicks.
  - **After the request has settled**, success or failure, it refreshes `_models`, as option 1 says.
  - No new text, no new endpoint.
- **Not changed, stated in the pull request**:
  - Two quick clicks still send two flips, and the switch is not locked; each failure undoes one flip.
  - The admin settings toggle keeps its behaviour.

Estimated diff: about 90 lines (page 12, unit cases 75).

Verify with `make test-frontend`, `make typecheck`, `make lint-scoped`, `make coverage-gate PART=frontend` (the page is held to 80%), `make verify-ui`.

Risk packs:

- **Error handling** — selected: a failed toggle was silent and left the card wrong. Covered by 38.1's rejecting case.
- **Legacy compatibility** — selected: the success path keeps its immediate card change and its refresh. Covered by the existing case and 38.1's order case.
- **Concurrency / ordering** — selected: the refresh now waits for the request, and two pending clicks each undo only their own flip. Covered by 38.1's order case and its two-click case.
- **Every other pack** — not selected: no server, store format or shared entry point changes.

Suggested fixture level: compact - one page handler and three unit cases.
Minimal mergeable slice: atomic - one handler.

## 39. Agent editor: a failed save on the edit and create pages (follow-up #1137)

Depends on: 23, 25.

Owner decision (#1137, 2026-12-13), given before the work as the recommended option:

- the edit page catches a failed save and shows a toast;
- a 422 shows its `msg` texts;
- `createNewModel` rethrows a failure that has no `detail`, after both of its other callers were checked;
- the administrator's settings editor, which drops a failed save silently, is a separate issue.

Facts found before the work (2026-12-13), which the task below rests on.

- **The edit page** (`src/routes/(app)/workspace/models/edit/+page.svelte`, 63 lines):
  - `onSubmit(modelInfo, confirm)` (`:38-51`) awaits `updateModelById` with no `catch` (`:39`).
  - `updateModelById` (`src/lib/apis/models/index.ts:291-331`) rethrows the parsed body `{ detail }` of a non-OK answer, a network `TypeError`, or the rejection of a non-JSON body.
- **The editor**:
  - `ModelEditor.svelte` `submitHandler` (`:232-377`) sets `loading = true`, then awaits `publishFlow.run((confirm) => onSubmit(info, confirm), …)` (`:373`), then sets `loading = false` (`:375`).
  - `AgentPublishFlow.run` (`AgentPublishFlow.svelte:81-125`) handles two refusals and rethrows every other error as the same object (`:118`):
    - the 400 `agent_publish_blocked`, through `missingOf`;
    - the 409 `agent_has_dependents`, only while `confirm` is false, through `dependentsOf`.
  - After a throw, `run` only resets `names` in its `finally`; neither the flow nor the editor shows other errors. A failure of the publish-together step (#1148) calls `onSubmit` again, so it takes the same path.
  - So today any other failure escapes `submitHandler`, which the form calls without awaiting (`:603`). The result is an unhandled rejection, a save button that keeps spinning, and no message.
- **The create page** (`create/+page.svelte:47-51`) catches with `if (missingOf(error)) throw error; toast.error` of the template string of `error`.
  - `createNewModel` (`apis/models/index.ts:188-218`) throws `err.detail`, so an object `detail` toasts `[object Object]`.
  - A network error has no `detail`. `error` then stays undefined (`:208`), the client resolves `null`, and the page shows nothing.
- **`getErrorMessage`** (`src/lib/apis/openai/index.ts:3-14`) reads a string `detail`, `detail.message`, `err.message` or a string. A 422's `detail` is an array of `{ loc, msg, type }`: in the body for `updateModelById`, and as the thrown value itself for `createNewModel`. Both fall back to `Server connection failed`, which claims a connection failure.
  - The function has 19 call sites in 5 files: `openai/index.ts` 9, `Selector.svelte` 3, `AgentCenter.svelte` 3, `ManageProviderModels.svelte` 3, `admin/Settings/Models.svelte` 1. None passes the second argument, and none relies on an array `detail` reaching the fallback. `Error.svelte` has an unrelated local function of the same name.
  - It has no unit test.
- **The other callers of `createNewModel`** are both in `src/lib/components/admin/Settings/Models.svelte`:
  - `upsertModelHandler` (`:462-471`);
  - `toggleModelHandler` (`:484-493`).

  Each ends in `.catch(() => null)`. A rethrown network error is therefore still swallowed there, so their behaviour does not change.

- **`getModels`** (`src/lib/apis/index.ts`) rethrows its own failure. After a successful save, a failed refresh still escapes on both pages, as today.
- **The pages have no Vitest file.** Vitest collects `src/**/*.test.ts` (`vite.config.ts:33-37`); SvelteKit routes only `+` files, so a `page.test.ts` beside a page is ignored by routing. `src/lib/apis/models/index.test.ts` tests the models client.
  - A child component is replaced in tests by a double under `test/`, as `vi.mock(path, () => import('…/test/KnowledgeDouble.svelte'))` (`AgentBindings.test.ts:10-13`).
  - The page mocks follow `UserMenu.test.ts:9-14,59`: `svelte-sonner`, `$app/navigation`, `$app/stores` as a `readable` page, the real `$lib/stores`, and `mount` with an `i18n` context.

- [ ] 39.1 Tests. Cases marked **(red)** fail before the change and are shown red; cases marked **(guard)** pin today's behaviour and pass before and after.
  - **A shared double** `test/ModelEditorDouble.svelte`: its module script exports `editors`, and each instance pushes its `onSubmit` prop there. Both page tests use it through `vi.mock` of `ModelEditor.svelte`; production code gets no test hook.
  - **The edit page** (a new `page.test.ts` beside it). Mount the page with `$app/stores` at `…/edit?id=a1` and `getModelById` resolving a writable row, then wait a tick for the editor to render.
    - Cases, with `updateModelById` replaced:
      - **(red) A string detail.** It rejects with `{ detail: 'text 4f2a' }`. `toast.error('text 4f2a')` is called, `onSubmit` resolves, and neither `getModels` nor `goto('/workspace/models')` is called after the save.
      - **(red) A network error.** `TypeError('Failed to fetch')` toasts `Failed to fetch`.
      - **(red) A non-JSON answer.** `new SyntaxError('Unexpected token')` toasts that message.
      - **(red) A 422.** `{ detail: [{ loc: ['body', 'name'], msg: 'Field required', type: 'missing' }, { …, msg: 'Input should be a valid string' }] }` toasts `Field required; Input should be a valid string`.
      - **(guard) The flow's refusals.** `{ detail: { code: 'agent_publish_blocked', missing: [...] } }` rejects with the same object and toasts nothing. So does `{ detail: { code: 'agent_has_dependents', message, dependents: [{ id, name }] } }` with `confirm` false.
      - **(red) The 409 after confirmation.** The same 409 with `confirm` true toasts its `detail.message` (the server's `HAS_DEPENDENTS_MESSAGE`, `backend/open_webui/utils/agent_publish.py:52`), because the flow no longer handles it.
      - **(guard) Success.** `getModels`, then the success toast, then `goto('/workspace/models')`, compared by `mock.invocationCallOrder`.
  - **The create page** (a new `page.test.ts` beside it), with `createNewModel` replaced. The submitted info carries `meta` (`:41` reads it), and `$models` holds no row of its id (`:17`).
    - **(red)** an object `detail` `{ message: 'object text 7b3e' }` toasts that text, not `[object Object]`;
    - **(red)** a `TypeError('Failed to fetch')` toasts its message, which needs the client change below;
    - **(red)** a `SyntaxError('Unexpected token')` toasts that message;
    - **(guard)** the publish refusal still rejects as the same object.
  - **The client** (`src/lib/apis/models/index.test.ts`):
    - **(red)** `createNewModel` with `fetch` rejecting a `TypeError` rejects with that error, where it now resolves `null`;
    - **(guard)** with a non-OK answer `{ detail: 'x' }` it still rejects with `'x'`.
  - **`getErrorMessage`** (a new `src/lib/apis/openai/index.test.ts`):
    - **(red)** an array `detail` in a body, and an array thrown alone, give the joined `msg` texts;
    - **(guard)** an array without `msg` texts keeps the fallback; `{ detail: [{ msg: 'a' }], message: 'm' }` still gives `m`; the existing shapes keep their results.
- [ ] 39.2 The change.
  - **The edit page** catches only the update, as the create page does (`:47-51`): `updateModelById(...).catch((error) => { if (missingOf(error) || (!confirm && dependentsOf(error))) throw error; toast.error(getErrorMessage(error)); return null; })`.
    - The rethrown cases are exactly the ones the flow handles; every other error the flow would only rethrow.
    - The editor then reaches `loading = false`, and the form keeps the input.
    - A failed `getModels` after a successful save is not caught, on both pages, as today.
  - **The create page** toasts `getErrorMessage(error)` instead of the template string of `error`.
  - **`createNewModel`** keeps `err.detail` when the failure carries one, and otherwise the failure itself (`err?.detail ?? err`), so a network error rejects.
  - **`getErrorMessage`** gains one branch as the last link of its `??` chain, after `err?.message`, in place of the final `typeof err === 'string' ? err : fallback`. For an array `detail`, or an array thrown alone, it joins the entries' string `msg` texts with `; ` when there are any. All 19 callers gain a readable 422 in place of the fallback; no other result changes.
- **Not changed, stated in the pull request**:
  - `ModelEditor.svelte` (over 800 lines, under the ratchet) gains nothing.
  - The administrator's settings editor drops a failed save silently: `upsertModelHandler`'s `.catch(() => null)` and its unconditional close (`:1240-1245`, `selectedModelId = null` at `:1243`). It is filed as (#1171).
  - A non-JSON error answer shows the parser's message, for example `Unexpected token 'I', "Internal S"... is not valid JSON`. It is readable but not the server's text; no code is added for it.

Estimated diff: about 250 lines (pages 12, client 1, `getErrorMessage` 6, the double 10, tests about 220).

Verify with:

- `make test-frontend`, `make typecheck`, `make lint-scoped`;
- `make coverage-gate PART=frontend`: the changed files are inherited, so their coverage is advisory;
- `make verify-ui`, which includes the OCU editor specs.

Risk packs:

- **Error handling**: selected. Every failure of the two saves reaches a toast and resets the button. Covered by 39.1.
- **Legacy compatibility**: selected. The flow's refusals reach the flow unchanged, the success paths keep their order, and `getErrorMessage`'s other shapes keep their results. Covered by 39.1's refusal, success and existing-shape cases, and by `AgentPublishFlow.test.ts`.
- **Legacy compatibility, shared callers**: selected, because `getErrorMessage` and `createNewModel` have other callers. Covered by the guard shape cases and the caller check in the facts.
- **Every other pack**: not selected. No server, store or format changes.

Suggested fixture level: compact, overriding the contract's expanded for a shared entry point. The shared change is one formatter branch at the end of its chain and one client line, and every caller is checked in the facts. The rest is two page handlers, each with tests.
Minimal mergeable slice: atomic. The create page's network case needs the client change.

## 40. An empty `base_model_id` is stored as null (follow-up #1109)

Depends on: 13 (the sync check).

Owner decision (#1109, 2026-12-13), given before the work as the recommended option:

- normalise in the model schemas;
- no data migration: rows already stored with `''` keep it in the column until their next save.

Facts found before the work (2026-12-13), which the task below rests on.

- **Two definitions of an agent.**
  - The publish rules and the run time test truthiness: `utils/agent_publish.py:111`, `:215`, `:220` (`_published`). So does `utils/access_control/__init__.py:324`.
  - The SQL lists test for NULL: `models/models.py:254` (`get_models`), `:299` (the file-attachment owners), `:325` (`get_base_models`), `:357` (`search_models`, behind `GET /api/v1/models/list`) and `:470` (tags). So does `utils/models.py:179` (`is None`: the LLM override branch).
  - They disagree only on `''`.
- **Every write path accepts `''`.**
  - `ModelForm.base_model_id: str | None` (`models/models.py:179`) carries it for create, update and import.
  - `ModelModel.base_model_id` (`:136`) carries it for sync, whose form is `SyncModelsForm.models: list[ModelModel]` (`routers/models.py:556-557`).
  - The routes map only `base_model_id == id` to `None`.
  - Import takes `ModelsImportForm.models: list[dict]` and builds a `ModelForm` per row (`routers/models.py:477` for an existing row, `:493` for a new one). Its raw checks before that (`:422` equality, `:459` truthiness) give the same result for `''` and `None`.
  - Update builds a new `ModelForm(**form_data.model_dump())` (`:839`), and copies a stored base into a form without the key (`:819-820`). So an update that omits the key rewrites the column too.
  - Access update (`:917` on) writes only grants and `updated_at`, and toggle (`models/models.py:534`) only `is_active`. Neither rewrites the column.
- **`ModelModel` is also the read type.** It has `from_attributes=True` (`:149`, in `model_config` at `:148-150`), so a validator on it also applies when a stored row is read. Its subclasses are `ModelUserResponse`, `ModelAccessResponse` and `ModelResponse`.
- **The route tests** live in `backend/open_webui/test/routers/test_models_access_update.py` (651 lines). They provide:
  - the cleanup fixture `made`, and `_new` for an id with no row yet;
  - `_send`, `_form`, `_import` and the paths `CREATE`, `UPDATE`, `IMPORT`, `SYNC`;
  - the sync recorder `synced` and `_sync`. A sync case must post through the recorder, because the real `Models.sync_models` deletes every row its payload omits.

  Three traps for the new cases:
  - `_stored` reads through `Models.get_model_by_id`, which returns a `ModelModel`. After the change it would read `''` as `None` whatever the column holds.
  - `_synced` builds its payload through `ModelModel`, so after the change it would drop the `''` before the request.
  - `_row(made, admin, base='')` goes through `ModelForm`, so after the change the seed itself would be NULL. A stored `''` row is seeded by writing the column directly.

- **The other readers** of the field test only truthiness, so `''` and `None` are the same to them: `main.py:873`, `:1035`, `:1929`; `functions.py:285`; `routers/openai.py:467`, `:1497`; `routers/ollama.py:1133` and its siblings; `utils/models.py:477`; `utils/agent_publish.py:78`, `:87`. The exceptions are the NULL tests above and `utils/models.py:179`.
- **The issue's comment** (point 3) warned that a validator on `ModelModel` rewrites `''` on every read while SQL still matches the stored `''`, so stored rows are not fixed by it. Without a migration (owner decision) no option fixes the stored column before a write. Here the column is fixed by the write paths, and the read-side rewrite only changes `utils/models.py:179` and the API output (below).
  - **Keeping reads untouched would cost more.** Sync would need its own row type in `SyncModelsForm` (`routers/models.py:556-557`), against the router's line cap.

- **`routers/models.py`** is 985 lines against a cap of 988.

- [ ] 40.1 Tests first, shown red, in `test_models_access_update.py`, which stays under 800 lines.
  - **The stored column is read directly**, not through `_stored`, which would hide it behind the read type:
    - read it inside `asyncio.run`: `async with get_async_db_context() as db: return (await db.execute(select(Model.base_model_id).filter_by(id=model_id))).scalar_one()`, with `get_async_db_context` from `open_webui.internal.db`;
    - use `scalar_one()`, because `scalar()` also returns `None` for a missing row (an import that skipped the row would read green);
    - seed a stored `''` the same way, with `update(Model).filter_by(id=…).values(base_model_id='')`.
  - **(red) Each write path** sends `"base_model_id": ""` and reads back NULL:
    - create, by the administrator;
    - update, by the administrator, of a row stored with NULL;
    - import of a new row, by the administrator;
    - import of an existing row, by the administrator.
  - **(red) A stored `''` is fixed by the next update.** Seed a row with `''` in the column, send an update without the `base_model_id` key (a new name only), and read NULL.
  - **(red) Sync.** The payload row is `{**_synced(id), 'base_model_id': ''}`. Assert `synced == [[{**row, 'base_model_id': None}]]` and the same for the answer. `_accepted` compares the answer with the rows sent, so it does not fit here.
  - **(red) The agent list.** The administrator creates a `''` row with `user:*:read`. `GET /api/v1/models/list?query=<row id>` (no `view_option`: the view 全部) answers `total == 0`, without the id. The administrator's filter has no `user_id` while `BYPASS_ADMIN_ACCESS_CONTROL` is true, which is the default, so the answer is fixed.
  - **(guard)** That create answers 200 with no refusal; `_published` already treats `''` as false.
  - **(guard)** A set `base_model_id` is stored as sent. `base_model_id == id` still stores NULL, through the route's own mapping.
- [ ] 40.2 The change, in `backend/open_webui/models/models.py` only:
  - **One module function** turns a falsy `base_model_id` into `None`.
  - **Two `field_validator`s** call it, `mode='before'`: one on `ModelForm.base_model_id`, one on `ModelModel.base_model_id`.
  - **The publish checks** run on the parsed form and payload, so they see the stored value.
  - `routers/models.py` is unchanged.
- **The read side, stated in the pull request**:
  - **Read as `None` before the next write.** Through the validator on `ModelModel`, a row stored with `''` already reads as `None` in Python.
  - **The override branch.** `utils/models.py:179` then takes it into the override branch, as it does a NULL row:
    - an id that matches an upstream LLM gets its override applied (today it is dropped);
    - if that row is disabled, it hides the upstream LLM from every list (`utils/models.py:205-206`), as a disabled NULL override does. Today the row is skipped and the LLM is untouched;
    - any other id leaves `/api/models`, so it leaves the selector and the administrator's Settings > Models. Today it is listed there as a preset that answers 404. The `/base` list never held it (`is_(None)`), so it then shows only in the agent center (`search_models`, `!= None`) until its next write.
  - **The frontend** sees the change through those preset entries, not through the field: `modelKind` (`src/lib/utils/agent-kind.ts:11`) reads `preset`.
  - **The next write** is an update, an import or a sync. A toggle and an access update leave the column as it is.
  - **API answers** show `null` instead of `''`. The export does too, so a re-import of an export fixes the rows.
- **Not changed**: the publish rules (`utils/agent_publish.py`), the file-item disclosure (#1104) and the run-time `skillIds` reader (#1103).

Estimated diff: about 125 lines (schemas 12, tests about 110).

Verify with:

- `pytest backend/open_webui/test/routers/test_models_access_update.py`;
- `make lint-scoped`;
- `make coverage-gate PART=backend`: `models/models.py` is inherited, so its coverage is advisory;
- `make smoke`, for the model write routes;
- `make test-backend`.

Risk packs:

- **Data shape**: selected. `''` is no longer stored, and existing `''` rows read as `None`. Covered by 40.1's stored-column cases, and stated for the read side.
- **Legacy compatibility, shared types**: selected, because `ModelForm` and `ModelModel` are read across the backend and rows stored with `''` exist. Covered by the stored-`''` update case, the guards and the backend suite.
- **Authorization**: not selected. No permission check changes, and the publish checks see the same value they already treated as "no base".
- **Every other pack**: not selected.

Suggested fixture level: compact, overriding the contract's expanded for a shared type. The change is one normalising function behind two field validators. The readers are listed in the facts: apart from the SQL NULL tests and `utils/models.py:179`, they test truthiness, where `''` and `None` agree. The spec delta has two scenarios, one per input type (`ModelForm` and the sync rows).
Minimal mergeable slice: atomic.

## 41. A model row and its grants in one transaction (follow-up #1107)

Depends on: 13, 40.

Owner decision (#1107, 2026-12-13), given before the work as the recommended option:

- the scope is the model path only: create, update and sync;
- the columns and the grants are written in one transaction, and a failure rolls the whole write back and answers 500;
- the knowledge, skill and tool writes of the same shape get their own issue.

Design: `design.md`, "One transaction for a model row and its grants (#1107)".

Facts found before the work (2026-12-13), which the task below rests on.

- **The sessions.** `get_async_db_context(db)` (`internal/db.py:514-523`, the test at `:519`) reuses the caller's session only when `DATABASE_ENABLE_SESSION_SHARING` is set. The flag defaults to false (`env.py:362`). Otherwise the function opens a new session.
- **The grant functions commit themselves.** Each one opens `get_async_db_context(db)`, so with sharing off each runs in its own session:
  - `AccessGrants.set_access_grants` (`models/access_grants.py:443-478`) deletes the resource's grants, inserts the normalised list and commits;
  - `revoke_all_access` (`:388-403`) deletes and commits.

  The two functions have 45 call sites outside the tests (`grep -rn "set_access_grants\|revoke_all_access" backend/open_webui --include=*.py`): the 4 in the model writes (`models/models.py:241`, `:567`, `:638`, `:643`) and 41 others.

- **Sessions do not autoflush** (`internal/db.py:488-494`). An ORM `DELETE` does not remove rows still pending in the session, so a non-committing grant write must flush, or a second write for the same id in one session keeps both rows or fails on the unique key.
- **A failed flush poisons the session.** Until it is rolled back, the session raises `PendingRollbackError`. With sharing on, the next statement of the request fails, for example the next turn of the knowledge-base delete's loop (`routers/knowledge.py:1723-1734`).

- **The three model writes are not atomic.**
  - **Create.** `insert_new_model` (`models/models.py:226-249`) adds the row, commits, then writes the grants.
  - **Update.** `update_model_by_id` (`:557-572`) commits the columns, then writes the grants if they are given.
  - **Sync.** `sync_models` (`:613-662`) stages its rows in its own session and commits at `:646`. The grant writes and revocations for each row (`:638`, `:643`) commit on their own before that.
  - All three catch every exception, log it, and return `None` (sync returns `[]`).
- **The routes**:
  - create answers 401 `ERROR_MESSAGES.DEFAULT()` on `None` (`routers/models.py:315-320`);
  - update answers 200 `null` on `None` and publishes no event (`:839-848`);
  - import runs its queued writes (`:533-534`), ignores each result and answers `true`, inside an `except Exception` that turns a raised error into 500 `detail=str(e)` (`:546-548`);
  - sync answers 200 with whatever `sync_models` returns (`:568-576`);
  - the access update's minimal insert answers 500 on `None` (`:880-895`).
- **The other caller.** The knowledge-base delete rewrites models through `update_model_by_id` (`routers/knowledge.py:1734`) and ignores the result.
- **A failure a request can cause.** A grant whose `principal_id` is the lone surrogate `"\ud800"` reaches the write:
  - `ModelForm.access_grants` is `list[dict]` (`models/models.py:193`);
  - the administrator returns early from `filter_allowed_access_grants` (`utils/access_control/__init__.py:249-250`);
  - `normalize_access_grants` accepts it (`models/access_grants.py:150-188`).

  aiosqlite binds it at the flush and raises `UnicodeEncodeError: surrogates not allowed`; (#804) records the same failure for display names.
  - **httpx cannot encode it** with `json=` (`test_ocu_skill_display_name.py:115`). The tests send a raw body: `content=json.dumps(body).encode('ascii')` with `Content-Type: application/json`, as `_set_raw` does there.

- **`ERROR_MESSAGES.DEFAULT()`** gives `'Something went wrong :/'` (`constants.py:16-18`, `:41`).
- **Line ratchets.** Measured from the hard-fork base (`scripts/lint-scoped.sh:98-104`):
  - `models/access_grants.py` is 938 lines, equal to its base, so it may not grow;
  - `routers/models.py` is 985, with a base of 988;
  - `models/models.py` is 665, under 800.
- **The tests.** `backend/open_webui/test/routers/test_models_access_update.py` is fork-added and 756 lines, so it is held to 800 and cannot take the new cases. It has:
  - the cleanup fixture `made`;
  - the helpers `_user`, `_new`, `_row`, `_stored`, `_column`, `_import`, the recorder `synced`, and `events`.

  Its sync cases use the recorder, because the real `sync_models` deletes every row its payload omits.
  - **A test switches session sharing on** with `monkeypatch.setattr(open_webui.internal.db, 'DATABASE_ENABLE_SESSION_SHARING', True)`, as `test/models/test_ocu_chat_state.py:233` does. `get_async_db_context` reads the global at call time, so this holds for every module that imports it by name.
  - **An in-memory aiosqlite engine** uses a static pool. `JSONField` is a TEXT type (`internal/db.py:124-139`), so `create_all(tables=[Model.__table__, AccessGrant.__table__])` builds both tables.

- [ ] 41.1 Tests first, shown red, in a new module `backend/open_webui/test/routers/test_models_write_transaction.py`. It imports `made` and the helpers from `test_models_access_update.py`; an imported fixture is found by pytest. Cases marked (red) fail before the change; (guard) cases pass before and after.
  - **The stored row starts with grants.** Each case's row holds a non-empty grant, and the request sends a valid grant plus the bad one. So "grants as before" shows that the staged delete was rolled back.
  - **(red) Update.** The administrator updates a stored row's `name` and `meta`, with the bad grant (raw body).
    - The route answers 500 with `'Something went wrong :/'`.
    - The stored name and `meta` (read directly) and the stored grants are those from before.
    - Today it answers 200 `null` with the new columns.
  - **(red) Create.** The same grant on a create answers 500 and leaves no row. Today it answers 401 and leaves the row without grants.
  - **(red) Import.** Each of these answers 500 with detail `'Something went wrong :/'` and publishes no event (`events == []`):
    - an import of an existing row with the bad grant, which keeps its columns and grants;
    - an import of a new row with the bad grant, which leaves no row.
  - **The isolated engine.** The isolated cases use an in-memory engine with only the `model` and `access_grant` tables, and a session of it passed as `db`.
    - Session sharing is switched on.
    - `open_webui.internal.db.get_async_db` is patched to raise, so an unexpected harness session fails at once.
    - The harness database is never touched.
  - **(red) Sync on the isolated engine.**
    - The payload holds one existing row with changed columns, and one new row whose grant has the bad principal.
    - `Models.sync_models(..., db=session)` returns `None`, and the engine's rows and grants are those from before.
  - **(red) Update on the isolated engine.**
    - `update_model_by_id(..., db=session)` with the bad grant returns `None`, and the row and grants are unchanged.
    - Then `await session.execute(select(1))` succeeds: the shared session was rolled back.
  - **(red) Sync route.** With `Models.sync_models` replaced by a stub that returns `None` (the failure contract), `POST /api/v1/models/sync` answers 500 with `'Something went wrong :/'` and publishes no event. Today it raises at `len(models)`.
  - **(guard) The same id twice in one sync**, on the isolated engine: an existing id appears twice with different grants, and the stored grants are the last row's only.
  - **(guard)** A valid create, update, import and sync (the recorder) answer as today, with their columns and grants stored together. `set_access_grants` called without `commit` still commits in its own session; the existing tests cover it.
- [ ] 41.2 The change.
  - **`set_access_grants` and `revoke_all_access`** gain a keyword `commit: bool = True`.
    - With `commit=False` they require the caller's session and work in it directly, whatever `DATABASE_ENABLE_SESSION_SHARING` says (for example through `nullcontext(db)`). They end with `await (db.commit() if commit else db.flush())`.
    - The default keeps today's behaviour for the 41 other callers.
    - `access_grants.py` stays at 938 lines or fewer. The lines come from inside the two functions: each six-line `delete(AccessGrant).filter_by(...)` fits on one line. No unrelated code is reformatted.
  - **The three model writes** follow one shape: `async with get_async_db_context(db) as db:`, with a `try` inside.
    - The `try` stages the columns, calls the grant functions with `commit=False` and the same session, then commits once.
    - The `except` runs `await db.rollback()`, logs, and returns `None`. Sync now returns `None` on failure, not `[]`, so its route can tell a failure from an empty table.
  - **The routes** answer 500 `ERROR_MESSAGES.DEFAULT()` when the write returns `None`:
    - **create**: today 401. Its five-line raise fits in two lines, which saves three;
    - **update**: today 200 `null`; one more line;
    - **sync**: today 200, or a `TypeError` on `None`; two more lines;
    - **import**: a write that returns `None` raises `RuntimeError(ERROR_MESSAGES.DEFAULT())`. The existing `except Exception` turns it into 500 with that text, where an `HTTPException` would read `"500: …"`. Two more lines.

    `routers/models.py` ends at about 987 lines, within 988.

- **Not changed, stated in the pull request**:
  - **Import is not one transaction.** Rows written before the failing one stay; each row is atomic.
  - **The knowledge-base delete** ignores a failed model rewrite, as today.
  - **The knowledge, skill and tool writes** of the same shape are filed as their own issue.
  - **Principal ids are not validated.** The bad id now fails the whole write instead of half of it.
  - **Sync with session sharing off**, the production default, runs only through the recorder. Its one difference from the isolated case is that `sync_models` opens its own session; the grant functions do not open a context when `commit` is false.

Estimated diff: about 200 lines (grant functions about 10 changed, model writes 25, routes 8, tests about 150).

Verify with:

- `pytest backend/open_webui/test/routers/test_models_write_transaction.py`, `test_models_access_update.py` and the access-grant tests;
- `make test-backend`, `make lint-scoped`, `make fmt-check`, `make anti-drift`;
- `make coverage-gate PART=backend`;
- `make smoke`.

Risk packs:

- **Persisted or shared state, rollback**: selected. One transaction per write, and a rollback on failure, with session sharing off (the routes) and on (the isolated cases, including the session still usable afterwards). Covered by 41.1; sync with sharing off is stated as not run.
- **Error handling**: selected. Failures answer 500 instead of 200, 401 or a silent `true`. Covered by 41.1's route cases.
- **Legacy compatibility, shared entry point**: selected, because the grant functions have 41 other call sites. Covered by the default `commit=True`, the flush that keeps a repeated id's last grants, and the backend suite.
- **Authorization**: selected for its invariant only. A published agent can no longer keep new columns under grants the rules did not check. The rules themselves do not change.

Suggested fixture level: expanded (shared entry point, persisted state, rollback); see `design.md`.
Minimal mergeable slice: atomic.

## 42. The agent card's enable switch has a name (follow-up #1153)

Depends on: 22.

Owner decision (#1153, 2026-12-13, updated the same day): the switch is named with the existing key `'Enabled'` (zh-CN 「已启用」); no new key. The first decision named a key 「启用」, which does not exist: no zh-CN value is exactly 「启用」.

Facts found before the work (2026-12-13), which the task below rests on.

- **The switch.** `AgentCard.svelte:193-194`: `<Tooltip content={model.is_active ? $i18n.t('Enabled') : $i18n.t('Disabled')}>` wraps `<Switch state={model.is_active} …>`, which passes no name. `common/Switch.svelte:11` takes `ariaLabel` and renders it as `aria-label` (`:38`). The 发布 switch beside it is named by `PublishSwitch.svelte`.
- **The tests find the switch by its missing name**, `[role="switch"]:not([aria-label])`:
  - `AgentCard.test.ts:201`, `:208`;
  - `AgentCenter.test.ts:334` (the helper `enableSwitch`) and `:407` (the same selector inline);
  - `e2e/agent-center.e2e.ts:397`, `:401`.

  The unit tests' `i18n` returns the key, so the name reads `Enabled` there. The browser walk runs in zh-CN, where the publish switch is found as `getByRole('switch', { name: '发布', exact: true })` (`:586`); the enable switch will read `已启用`.

- [ ] 42.1 **Tests first, shown red.** The six locators find the switch by its name. `AgentCenter.test.ts:407` calls `enableSwitch('a')` instead of repeating the selector:
  - in the unit tests, `[role="switch"][aria-label="Enabled"]`;
  - in the browser walk, `getByRole('switch', { name: '已启用', exact: true })`.

  Run the unit tests against the unchanged card, and log their red to `.run/queue/1153/red.log`. The browser walk is not run red: `agent-center.e2e.ts` runs only inside `make verify-ui`'s whole stack (`verify-ui-ocu-repeat` takes OCU specs only, and no `ROUTE` selects the case), and its red would have the same cause as the unit tests' red. It runs green in `make verify-ui` after the change.

- [ ] 42.2 **The card** passes `ariaLabel={$i18n.t('Enabled')}` to the enable `Switch`. Nothing else changes, and no key is added.

Estimated diff: about 12 lines.

Verify with `make test-frontend`, `make typecheck`, `make lint-scoped`, `make fmt-check` and `make verify-ui`.

Risk packs: every pack not selected, because the change is one attribute on one component plus test locators. Accessibility is the purpose, and 42.1 covers it.

Suggested fixture level: compact - one attribute and the locators that depended on its absence.
Minimal mergeable slice: atomic.

## 43. Agent bindings are read as the publish rule reads them, and are not filled from defaults (follow-up #1116)

Depends on: 34.

Owner decision (#1116, 2026-12-13):

- Part 2 skips agent entries in the default-metadata merge.
- `config.py` and the config API are not changed.
- Part 1 takes the issue's recommended reading.

Facts found before the work (2026-12-13, `main` `a2eb33adb3`), which the tasks below rest on.

- **The publish rule's reading**:
  - `distinct_ids` (`backend/open_webui/utils/agent_publish.py:91-95`): a non-list names nothing; only distinct non-empty strings count, in first-seen order.
  - The rule reads `team`, `skillIds`, `ocuSkills` and `knowledge` from the stored row, and only for a row with a truthy `base_model_id` (`agent_publish.py:215`, `:220`).
  - The server's chat path reads `skillIds` the same way (`middleware.py:2734`).
- **The chat page's default Skills** (`src/lib/components/chat/Chat.svelte:1075-1086`, in `setDefaults`):
  - It spreads `model?.info?.meta?.skillIds` into a set. A string spreads into its characters. A dict, a number or `true` throws a `TypeError` inside `try { … } finally` with no `catch`.
  - The selection is filtered against `$skills` (`src/lib/stores/index.ts:71`, `writable(null)`) by `id` and `is_active`.
  - No browser spec asserts a preselection today. `e2e/ocu-skills.e2e.ts:294` and `:360` assert only that `body.skill_ids` is undefined.
- **The `Chat.svelte` ceiling.** `Chat.svelte` has 4688 lines, and `constraints.yaml` `size_limits.max_file_lines.bounded_overrides` caps it at 4688.
  - The reading moves into a new module, and the block becomes one assignment plus one import, about −9 lines.
  - The assignment, at four tabs, is about 81 columns wide.
- **The default-metadata merge** (`backend/open_webui/utils/models.py:335-354`, inside `get_all_models`):
  - For each model with an `info`, it fills every `meta` key that is `None` or absent from `models.default_metadata` (`Config.get_many`, `:70-75`). `capabilities` is merged instead.
  - An agent entry is built only in the branch at `:217`, where its base exists and `preset` is `True`. Its `info` is `custom_model.model_dump()` (`:238`), with a truthy `base_model_id`.
  - An LLM row's dump has `base_model_id` `None`. A base model without a row has no `info` and takes the `info is None` branch. An arena entry's `info` has no `base_model_id`.
  - A stored agent without `skillIds`, `ocuSkills` or `team` lacks those keys in the dump, and `knowledge` dumps as `None`. `hidden` is popped at `:240`, before the merge. So today all five are filled.
  - `utils/models.py` has 554 lines.
- **Who reads the merged keys**:
  - `knowledge`: `middleware.py:2581`, `tools.py:483`, `tools.py:607`;
  - `team`: `src/lib/utils/agent-kind.ts:13`;
  - `hidden`: the model selectors;
  - `skillIds`: `Chat.svelte` and `middleware.py:2734`;
  - `ocuSkills`: no reader. It is kept in the skip list to match the publish rule.
- **The precedent test.** `backend/open_webui/test/routers/test_models_agent_hidden.py` has a `listed` fixture (`:114-136`).
  - **What it sets up.** It holds an LLM row stored with `hidden: True` and an agent on it. It replaces `get_all_base_models`, and empties and restores `app.state.MODELS` / `BASE_MODELS`, so the cache branch at `:96` is not taken.
  - **Its dependency.** It depends on `made` by name, which comes from `test_models_access_update`.
  - **`Config.get_many`** is a staticmethod on the one `Config` class (`models/config.py:149-150`) that `utils/models.py:14` imports. The precedent for wrapping it is `test_models_access_update.py:115-126`.
- **The test gap carried from #1103** (`backend/open_webui/test/utils/test_middleware_skill_ids.py`):
  - `M = 'skill-mentioned'` (`:29`) sorts after `K = 'skill-0'` and `A = 'skill-a'`.
  - The skills load only behind `if skill_ids:` (`middleware.py:2773`), so every case's result must be non-empty.
  - The module docstring (`:1-12`) names what each case kills.
- **Docs that call #1116 open**:
  - `docs/decisions/implemented/feature/2026-12-10-agent-publish-rules.md:25`, `:28`;
  - this change's `design.md:212`, `:218`;
  - `specs/webui-agent-publish-rules/spec.md:123`.

- [ ] 43.1 **Chat page, tests first.**
  - **The new module.** `src/lib/utils/default-skill-ids.ts` exports `defaultSkillIds(value: unknown, skills: { id: string; is_active?: boolean }[] | null): string[]`.
    - When `value` is an array, it keeps the array's distinct non-empty strings, in first-seen order. Any other value gives nothing.
    - It then keeps only the ids that name an active entry of `skills`.
  - **Its paired test**, `default-skill-ids.test.ts`, is written first and shown red (the module is absent). It covers:
    - `"x"`, `{ x: true }`, `5`, `true`, `null` and `undefined`, each giving `[]`;
    - `["x", "", 3, null, "x"]`, giving `["x"]`;
    - an inactive `y` and an unknown `z`, both dropped;
    - `skills` `null`, giving `[]`.
  - **The `Chat.svelte` block** (`:1075-1086`) becomes `selectedSkillIds = defaultSkillIds(model?.info?.meta?.skillIds, $skills);` under its comment. `Chat.svelte` shrinks.
  - **The browser wiring.** A new case in `e2e/ocu-skills.e2e.ts` (436 lines) creates two agents on the stub model through the API: one with `meta.skillIds: [NATIVE_ID]`, one with `{ [NATIVE_ID]: true }`. The case opens a chat with each and sends a message.
    - **First agent**: `body.skill_ids` equals `[NATIVE_ID]`.
    - **Second agent**: `body.skill_ids` is undefined, and the page records no `pageerror`.
    - The case deletes what it created. It runs in `make verify-ui-ocu`.
- [ ] 43.2 **Default-metadata merge, tests first.**
  - **The new test file** is `backend/open_webui/test/routers/test_models_default_metadata.py`.
  - **Fixtures.** It binds `made = test_models_access_update.made` and `listed = test_models_agent_hidden.listed` by name. It also creates a second LLM row stored without `hidden`, with `_row(made, reader, meta={'description': 'plain'})`, and lists it. `listed`'s replaced `get_all_base_models` returns the first LLM's base only, so the new fixture patches `utils_models.get_all_base_models` again to return a base for each LLM row; a row without a base is skipped from the list.
  - **The defaults.** It wraps `Config.get_many` with `monkeypatch.setattr(Config, 'get_many', staticmethod(wrapper))`. The wrapper calls the original and replaces only `models.default_metadata` with a fixed dict:
    - `skillIds: ['skill-default']`;
    - `ocuSkills: ['uploaded-default']`;
    - `knowledge: [{'type': 'file', 'id': 'file-default'}]`;
    - `team: {'members': ['member-default']}`;
    - `hidden: True`;
    - `defaultFeatureIds: ['web_search']`;
    - `capabilities: {'vision': True}`.
  - **(red) The agent entry** in `GET /api/models` carries none of the four binding keys or `hidden`: each is absent or `None`. It still gets `defaultFeatureIds` and the merged `capabilities`.
  - **(guard) The LLM row stored without `hidden`** gets all of them, `hidden` included.
  - **(guard) An agent whose stored `skillIds` is its own list** keeps that list.
  - **The change.** In the merge loop, an entry with a truthy `info.get('base_model_id')` skips `skillIds`, `ocuSkills`, `knowledge`, `team` and `hidden`.
    - These keys are one module-level tuple in `utils/models.py`, with a comment naming `agent_publish.py` as the rule it follows. `agent_publish.py`, a critical path, is not touched.
    - `capabilities` and every other key keep applying.
- [ ] 43.3 **The #1103 test gap** (`test_middleware_skill_ids.py`).
  - **The new cases** pass on the current middleware:
    - **Rename `M` to `skill-1`.** It now sorts between `K` and `A`, and the `mention` case expects `[K, M, A]`.
    - **A repeated request id.** `request=[K, K]` with `meta([A])` expects `[K, A]`.
    - **Empty `skillIds`, out of order.** `meta([])` with `request=[Z, A]` and the mention `M` expects `[M, A, Z]`.
  - **Mutations of `middleware.py:2735`.** Each mutant below passes every existing case and fails its own new case. Each is applied temporarily, run, logged and reverted:
    - **Appended**: `sorted(set(req) | set(agent)) + sorted(mentioned - set(req) - set(agent))`. It also fails the empty-`skillIds` case (`[A, Z, M]`).
    - **Dedup across sources only**: `sorted([*req, *((set(agent) | mentioned) - set(req))])`.
    - **Sort only when `skillIds` is non-empty**: `sorted(union) if agent else list(dict.fromkeys([*req, *sorted(mentioned)]))`.

    After the revert, the file's `shasum` equals `main`'s. The module docstring names the three new kills.

- [ ] 43.4 **Docs.** Rewrite the passages that call #1116 open (see facts). They now say that the chat page reads `skillIds` with the rule's reading, and that the merge skips the four binding keys and `hidden` for agent entries only; LLM entries are still filled. The decision record keeps its `implemented` state; this is a follow-up note in place.

Estimated diff: about 250 lines, most of it in tests.

Verify with:

- `make test-frontend`, `make typecheck`, `make lint-scoped`, `make fmt-check`;
- `make coverage-gate` (the new module and test files are fork-added);
- the backend modules;
- `make smoke` (`utils/models.py` feeds every chat request through `app.state.MODELS`);
- `make verify-ui-ocu` (`Chat.svelte`, the new browser case);
- `make doc-gate`, `make decisions-verify`.

Risk packs:

- **Legacy compatibility**: selected.
  - The merge feeds every model entry.
  - **Must preserve**: an LLM entry's merge, and every non-binding default on agents.
  - **Admin-visible change**: an agent that a `hidden` default hid reappears in the selectors, which is #1073's intent.
  - **Covered by**: 43.2's guards.
- **Auth / permissions / secrets**: selected. A `file` item in a `knowledge` default is no longer attached to agents (#1104's mechanism). An LLM entry still gets it, as before; that is the administrator's own configuration.
- **Config**: selected. `DEFAULT_MODEL_METADATA` and `POST /api/v1/configs/models` keep their shape and their effect on LLM entries. For agent entries, those five keys no longer take effect. That is the owner's decision, recorded in 43.4's docs.
- **Persistence**: not selected; no stored value changes.
- **Concurrency**: not selected; nothing here runs concurrently.

Suggested fixture level: compact, overriding the contract's expanded for a shared entry point.

- **The shared change is small.** It is one skip in one merge loop, and every reader of the five keys is listed in the facts.
- **The rest is contained.** One pure module replaces one page block, and the remaining work is a test-only gap and doc notes. 43.2's guards pin the shared path.

Minimal mergeable slice: atomic.

## 44. Deleting an unpublished member is not checked (follow-up #1154)

Depends on: 8.

Owner decision (#1154, 2026-12-13): narrow the spec (option A). The member-dependents check covers the delete of a **published** agent only; the server does not change.

Facts found before the work (2026-12-17), which the tasks below rest on.

- **The server already does this.** `check_member_dependents` (`backend/open_webui/utils/agent_publish.py:289-302`) returns early unless the stored row is a published agent (`_published(model, model.access_grants)`), so the delete of an unpublished agent is never refused, whoever lists it. The docstring says so (`:292-294`), and so does the decision record (`docs/decisions/implemented/feature/2026-12-10-agent-member-dependents.md:21`).
- **The spec says otherwise.** `specs/webui-agent-member-dependents/spec.md:5` says a request that would unpublish **or delete** an agent listed by a published team is refused. Its scenario "Deleting a member" names no publication state.
- **No route test covers it.** `backend/open_webui/test/routers/test_models_member_dependents.py` builds every member published (`_listed`, `:61-67`); no case deletes an unpublished member that a published team lists. The module test does: `backend/open_webui/test/utils/test_agent_publish.py:639-654`, parameter `'unpublished-agent'`, calls the check with `grants=[]` (what delete passes) and asserts no read and no 409.
- **How a team comes to list an unpublished member.** The owner unpublishes the member with `confirm_dependents=true`. The team keeps the id (`:99-101`).

- [ ] 44.1 **The spec narrows.** In `specs/webui-agent-member-dependents/spec.md`:
  - the first requirement's sentence speaks of a **published** agent that a published team lists;
  - its scenario "Deleting a member" deletes a published agent;
  - `design.md:105` (Paths) and `proposal.md:10` (Member dependents) say the same: the delete of a published agent;
  - the second requirement adds a sentence and a scenario "Deleting an unpublished member": the owner deletes an unpublished agent that a published team lists, without the confirmation; the delete succeeds and the team keeps the id in its member list.
- [ ] 44.2 **A backend case pins it.** One case in `test_models_member_dependents.py`:
  - **Setup.** Build a published member listed by a published team. Unpublish it through access update with `confirm_dependents=true`, and assert that the stored grants are `[]`.
  - **The delete.** Delete it without the flag, and assert:
    - the answer is 200;
    - the row is gone (`_kept` is `None`);
    - the team still lists the id.
  - **Red through a mutant.** The case passes against the unchanged server, because it pins behaviour the server already has. Show it red through a mutant that drops `not _published(model, model.access_grants)` from the early return in `check_member_dependents` (`:297`): the delete then answers 409.
    - Run both `test_models_member_dependents.py` and `backend/open_webui/test/utils/test_agent_publish.py` under the mutant.
    - The expected red set is exactly the new case plus the module test's `unpublished-agent` and `llm` parameters (`:639`). Every other case stays green.
    - Log it to `.run/queue/1154/mutant.log`, revert, and prove the revert with `git diff --exit-code backend/open_webui/utils/agent_publish.py`.

Estimated diff: about 27 lines (spec, one line each in design and proposal, and one test).

Verify with the two pytest modules, `make lint-scoped`, `make anti-drift` and `make fmt-check`. No production file changes, so `make coverage-gate` has nothing to measure. `make smoke` is not owed: `agent_publish.py` is a critical path but is unchanged, and no route, auth, socket or migration changes. The orchestrator also runs `openspec validate webui-agent-center --strict --no-interactive` as extra evidence.

Risk packs: every pack not selected. The server is unchanged; the spec now states what it does, and one test pins it.

Suggested fixture level: compact - a spec sentence and one test.
Minimal mergeable slice: atomic.

## 45. Administrator's model list: hide all and disable all leave agent rows alone (follow-up #1164)

Depends on: 36.

Owner decision (#1164, 2026-12-17): disable all skips agent and team rows, as hide all does. A disabled agent drops out of `GET /api/models` (`backend/open_webui/utils/models.py:212`), so disabling it from this list could not be undone here; agents are switched one by one in the agent center.

Facts found before the work (2026-12-17), which the tasks below rest on.

- **The page.** `src/lib/components/admin/Settings/Models.svelte` has 1256 lines and may not grow (the ratchet; AGENTS.md note 4). It imports `accessClass`, `accessState` and `grantsOf` from `./Models/model-access` (`:32`) and `modelKind` (`:30`).
- **Hide all** (`hideAllHandler`, `:209-226`) selects `filteredModels.filter((m) => !(m?.meta?.hidden ?? false))` (`:210`). An agent or team row has no top-level `meta` (its model is under `info`, and `info.params` is deleted, `utils/models.py:242-250`, `del info['params']` at `:250`), so every listed agent row counts as visible and is sent.
  - The handler calls `upsertModelHandler(model, { meta: { ...model.meta, hidden: true } }, false)` (`:219-221`) for each row and ignores the results. It always toasts `All models are now hidden` 已隐藏全部模型 (`:223`), then `init()` reloads.
  - `upsertModelHandler` (`:449-480`) returns the update or create result, or `null` on an error (group 36).
- **Why an agent row fails.** `isPresetModel` is true for it, so the update path sends the row without `params`. `ModelForm` requires `params` (`backend/open_webui/models/models.py:185-194`, `params` at `:192`), so the answer is 422. The server would drop an agent's `hidden` anyway (#1073).
- **Disable all** (`disableAllHandler`, `:176-188`) selects `filteredModels.filter((m) => m.is_active ?? true)` (`:177`). `init()` stamps `is_active: true` on every row without a base row (`:277-282`), so every listed agent row is sent as `{ is_active: false }` through the same update, gets the same 422, and fails silently. It has no toast.
- **Not affected.**
  - Show all (`:190-207`) selects `meta.hidden === true`, which an agent row never has.
  - Enable all (`:162-174`) selects `is_active === false`, which an agent row never has after `init()`.
- **The single hide item** returns early for a non-LLM row (`hideModelHandler`, `:509`; group 36). `modelKind` (`src/lib/utils/agent-kind.ts:11-15`) returns `agent`, `team` or `llm`; arena rows are `llm`.
- **Where the id travels.** `updateModelById` (`src/lib/apis/models/index.ts:291-310`) and `createNewModel` (`:188-201`) both send the id in the JSON body. Update's only query parameter is `confirm_dependents`.
- **The stub has no DB row.** `e2e/ocu-agent-editor-bindings.e2e.ts:218` and `e2e/ocu-agent-editor-wording.e2e.ts:131-134` assert 404 for it, and the OCU run uses one worker (`playwright.ocu.config.ts:11`). So an LLM-only bulk action on the stub row takes `createNewModel` (`/api/v1/models/create`), once, and never update.
- **The bulk menu.** It opens from the 操作 button (`Models.svelte:798-907`). The trigger has `role="button"` and `aria-haspopup="true"`, and the menu has `role="menu"` (`src/lib/components/common/Dropdown.svelte:336-354`). Escape must not be used to close it, because it closes the settings dialog too (`e2e/ocu-admin-model-list.e2e.ts:53-54`).
- **Console errors from a refusal.** `collectErrors` in its array form (`e2e/agent-fixtures.ts:20-61`) accepts a declared 500 per path and time. Each refusal must match exactly one client log line from `createNewModel`'s `console.error(err)`, which reads as an object only when `detail` is an object. The precedent is `e2e/agent-center.e2e.ts:637`.
- **The reload.** `init()` sets `models` to `null` first (`Models.svelte:237`), while `filteredModels` keeps its old value until the list is rebuilt.
- **Texts that exist** (no new key): `Hide All` 全部隐藏, `Disable All` 全部禁用, `All models are now hidden` 已隐藏全部模型, `Failed to update status` 更新状态失败 (used by the single hide since group 36).
- **The browser spec** `e2e/ocu-admin-model-list.e2e.ts` (group 36) turns on the stub provider, whose model is `STUB_MODEL` = `ocu-stub-model` (`e2e/ocu-skill-fixtures.ts:17`). It makes agents through `e2e/agent-fixtures.ts` under a run prefix and searches the list by name (`:34`; the page filters by `name`, `Models.svelte:133`).
  - It runs in the OCU run, and alone with `make verify-ui-ocu-repeat SPEC=ocu-admin-model-list.e2e.ts`.

- [ ] 45.1 **Tests first, shown red.**
  - **A unit case** in `src/lib/components/admin/Settings/Models/model-access.test.ts` for a new export `bulkTargets(rows, pick)`. Over a mixed list (an LLM row, an arena row, an agent row, a team row), it returns only the LLM and arena rows that `pick` selects, in order. It is red because the export is missing.
  - **A browser case** in `e2e/ocu-admin-model-list.e2e.ts`, a second `test(...)` written like the first, with its own cleanup.
    - **Rows.** One agent and one team, each named with `STUB_MODEL` first and the run prefix after it, for example `${STUB_MODEL} ${prefix} agent`. Searching `STUB_MODEL` then lists them next to the stub LLM row.
      - The team lists the agent as a member and takes the agent as its base, `meta: { team: { members: [agentId] } }`, as `e2e/ocu-selector-kinds.e2e.ts:89-95` does.
      - First assert that the stub has no DB row (404). Then assert that the search lists exactly three rows: the stub, the agent and the team.
    - **Nothing is written.** `page.route` intercepts every `POST` to `/api/v1/models/model/update` and `/api/v1/models/create`.
      - It records each request's path and the body's `id`.
      - It answers with `route.fulfill({ status: 500, json: { detail: { message: … } } })`, or with 200 `{ id }` where a step says so.
      - `api.request` does not pass through `page.route`, so setup and cleanup are unaffected. No row changes, and nothing needs restoring.
    - **全部隐藏, refused.** With the list searched for `STUB_MODEL` and the route answering 500, open 操作 and click 全部隐藏.
      - The record is exactly one create for `STUB_MODEL`.
      - The toast 更新状态失败 shows, and 已隐藏全部模型 does not.
    - **全部隐藏, accepted.** Wait until the reload has listed the three rows again. Then clear the record, switch the route to 200 `{ id }`, and click 全部隐藏 again.
      - The record is again exactly one create for `STUB_MODEL`.
      - The toast 已隐藏全部模型 shows.
    - **全部禁用.** Wait for the reload, clear the record, switch the route back to 500, and click 全部禁用. The record is exactly one create for `STUB_MODEL`, with no request for the agent or the team.
    - **Errors.** No page error. Console errors are declared with `collectErrors(page, [{ status: 500, path: '/api/v1/models/create', times: 2 }])`, one for each refused request.
    - **Red.** The unchanged page sends update requests for the agent and team rows, and toasts success on a refusal. Run it with `make verify-ui-ocu-repeat SPEC=ocu-admin-model-list.e2e.ts REPEAT=1 GREP="<the new case's title>"`. Log it to `.run/queue/1164/red-e2e.log`; it shows the agent ids recorded and the success toast. Log the unit red to `.run/queue/1164/red-unit.log`.
- [ ] 45.2 **The module.** `model-access.ts` exports `bulkTargets(rows, pick)`, the rows that `modelKind` reads as `llm` and `pick` selects. One line of doc comment cites #1164. The file's header comment (`:1-2`), which says the module is about a row's access, is widened to cover the row's bulk targets.
- [ ] 45.3 **The page.**
  - `hideAllHandler` and `disableAllHandler` select through `bulkTargets(filteredModels, <their current predicate>)`. The import joins the existing `./Models/model-access` line.
  - `hideAllHandler` keeps the results of its `Promise.all`. It toasts `All models are now hidden` only when every result is truthy, and otherwise `toast.error($i18n.t('Failed to update status'))`. It still reloads with `init()` either way.
  - `disableAllHandler` keeps its behaviour for LLM rows: no toast. Its silent failure on an LLM row is not this group's.
  - Show all and enable all do not change.
  - **Size.** `Models.svelte` ends at 1256 lines or fewer. Compact only inside the two handlers. For example, use a conditional expression whose branches each call `$i18n.t` with a literal key (never `$i18n.t(cond ? 'A' : 'B')`, which `i18n:parse` cannot extract), or join `hideAllHandler`'s optimistic `forEach` into one line. If it still grows, stop and report.

Estimated diff: about 90 lines (module 4, unit case 15, page 8, browser case 60).

Verify with:

- `make test-frontend`, `make typecheck`, `make lint-scoped` (the page's ratchet), `make anti-drift`, `make fmt-check`;
- `make verify-ui-ocu-repeat SPEC=ocu-admin-model-list.e2e.ts REPEAT=3` for the spec;
- `make verify-ui-ocu` for the whole OCU run.

The visible change is one toast on a failure path, which 45.1's browser case shows.

Risk packs:

- **Error handling**: selected. Hide all reported success for failed rows. Covered by 45.1's browser case.
- **Legacy compatibility**: selected. LLM and arena rows are still hidden and disabled in bulk, and hide all still reports success. Covered by the unit case, by `STUB_MODEL` in the record, and by the accepted round's toast.
- **Every other pack**: not selected. No request reaches the server that did not before, and the agent rows' requests are removed.

Suggested fixture level: compact - two handlers on one page, one module export, and one browser case; no server change.

Minimal mergeable slice: atomic.

Spec: `specs/webui-agent-publish-controls/spec.md`, the requirement on the administrator's model list, gains a sentence and the scenarios "Hide all and disable all leave agent rows alone" and "Hide all reports a failed row".

Not in scope (reported): disable all still fails silently on an LLM row; enable all and show all ignore their results the same way.

## 46. Administrator's model list: an LLM's first hide or enable makes its row stored (follow-up #1165)

Depends on: 45.

Facts found before the work (2026-12-17), which the tasks below rest on.

- **The page.** `src/lib/components/admin/Settings/Models.svelte` has 1256 lines and may not grow (the ratchet; AGENTS.md note 4).
  - `baseModels` (`:95`) is assigned only in `init()` (`:251`), from `GET /api/v1/models/base`.
  - `isPresetModel` (`:118-119`) is true for a workspace model.
- **Three copies of the "is it stored" check.**
  - `upsertModelHandler` (`:449-480`) updates when `baseModels.find((m) => m.id === model.id) || isPresetModel(model)` (`:452`), and otherwise calls `createNewModel` with `...model` spread over the defaults. It calls `init()` after a create only when `showToast` is true.
  - `toggleModelHandler` (`:482-506`) creates when the row has no `base_model_id` key and is not a preset, and otherwise calls `toggleModelById`. It sends a minimal create body and ignores the result. Then it refreshes only `_models`, not the row or `baseModels`.
  - `getFullModel` (`:590-593`) repeats `baseModels.some(...) || isPresetModel(model)`.
  - The checks agree after `init()`: a row merged with its base row has `base_model_id: null`, and a row without a base row has no such key (`:269-281`).
- **The second click creates again.**
  - `hideModelHandler` (`:508-539`) passes `showToast = false`. On success it replaces the row in `models` with `updatedModel` (`:522`), which is the old row plus `meta`. Neither `baseModels` nor the row's keys say "stored", and the server's returned row (with `params`) is dropped.
  - So the next hide, show or toggle on an LLM that had no DB row takes the create path again. `POST /api/v1/models/create` answers 401 `MODEL_ID_TAKEN` for an existing id (`backend/open_webui/routers/models.py:278-283`).
- **A row-less LLM row has no `params`.** It is built in `init()` only from `GET /api/models` (`:273-280`); an OpenAI row is the provider's fields plus `owned_by`, `openai` and `urlIdx` (`backend/open_webui/routers/openai.py:837-845`). `updateModelById` sends the row's `params` (`src/lib/apis/models/index.ts:299-300`), and `ModelForm.params` has no default (`backend/open_webui/models/models.py:185-194`). So an update built from such a row answers 422, until the row carries the stored model's fields. `ModelForm` ignores extra fields (`extra='ignore'`), so a create from such a row is accepted, with `meta`, `params` and `access_grants` defaulted.
  - Since group 36 the hide reports 更新状态失败 and keeps the row. The toggle swallows the error, so the switch shows a state the server does not hold until a reload.
- **The harness LLM has no DB row.** The stub provider's `STUB_MODEL` (`ocu-stub-model`) answers 404 on `GET /api/v1/models/model?id=` (asserted by `e2e/ocu-agent-editor-bindings.e2e.ts:218`, `ocu-agent-editor-wording.e2e.ts:131-134`, and group 45's case). Other specs rely on that, so a case that creates its row must delete it.
  - `cleanUp` (`e2e/agent-fixtures.ts:205-240`) deletes a model with `confirm_dependents=true`. It accepts 401 for an id listed in `deleted`.
- **The browser spec** `e2e/ocu-admin-model-list.e2e.ts` (groups 36 and 45) opens the page, turns on the stub provider, and searches by name. Its hide item is 隐藏模型 in a row's menu (`ModelMenu.svelte`), and the row's enable switch is the `Switch` with the tooltip 已启用/已禁用 (`Models.svelte:1183-1194`). Its `on:change` does not await the handler (`:1190-1192`), and `model.is_active` already holds the new value when it fires. The hidden row's menu item reads `Show Model` 显示模型 (`ModelMenu.svelte:115-118`).
- **Why a browser case, not a component test.** The page has no unit test (an inherited 1256-line file with many clients; group 36). The defect is the page's state across two clicks against the real create and update routes, which the OCU run reaches.

- [ ] 46.1 **Tests first, shown red.** Add a third `test(...)` to `e2e/ocu-admin-model-list.e2e.ts`, written like the others, against the real server.
  - **Recording.** A pass-through `page.route` or `page.on('request')` records the path of every model write: `/api/v1/models/create`, `/api/v1/models/model/update` and `/api/v1/models/model/toggle`. Each click waits for a signal that the page has finished handling it, because the switch's `on:change` is not awaited. A response alone resolves before the page reads its body and updates its state. For the switch, wait for the `GET /api/models` refresh that follows; for hide and show, wait for the success toast.
  - **Round A, from the switch.** Assert that `STUB_MODEL` has no DB row (404), then search `STUB_MODEL`.
    - Toggle the enable switch off: the record is one create, and the stored `is_active` is `false`.
    - Toggle it on: one toggle, and the stored `is_active` is `true`.
    - Hide it through 隐藏模型: one update answering 200, and the stored `meta.hidden` is `true`.
    - Show it through 显示模型: one update answering 200, and the stored `meta.hidden` is `false`.
    - No 更新状态失败 toast.
  - **Round B, from hide.** Delete the stub's row through the API, assert 404, and reload the page (`page.goto`, then search again).
    - Hide: one create, and `meta.hidden` is `true`.
    - Show: one update answering 200, and `meta.hidden` is `false`.
    - Toggle off, then on: two toggles, and the stored `is_active` is `false`, then `true`.
  - **Cleanup.** In `finally`, run `cleanUp(api, { llms: [STUB_MODEL], deleted: [STUB_MODEL] })`. Then assert 404 again, so the other specs still see no row.
  - **Errors.** No page error and no console error.
  - **Red.** Run against the unchanged page with `make verify-ui-ocu-repeat SPEC=ocu-admin-model-list.e2e.ts REPEAT=1 GREP="<title>"`. In round A, the toggle on creates again (401 `MODEL_ID_TAKEN`, swallowed) and the stored `is_active` stays `false`. Log the run to `.run/queue/1165/red-e2e.log`.
- [ ] 46.2 **One predicate, and the stored row merged in.**
  - **The predicate.** The page has one check, `stored(model)`: `isPresetModel(model) || baseModels.some((m) => m.id === model.id)`. `upsertModelHandler`, `toggleModelHandler` and `getFullModel` all use it.
  - **On a successful create**, whether or not it toasts, `upsertModelHandler` adds the returned model to `baseModels`. It also merges the returned model into the row of `models` with that id (`{ ...row, ...res }`), so the row carries `params` and the stored fields.
  - **`hideModelHandler`** replaces its row with `{ ...updatedModel, ...res }`, where `res` is `upsertModelHandler`'s result, in place of `updatedModel` alone (`:522`). Otherwise its replacement would drop the merged fields.
  - **`toggleModelHandler`** toggles with `toggleModelById` when `stored(model)`. Otherwise it creates through `upsertModelHandler(model, { is_active: model.is_active }, false)`, so its key test and its own create call go. The `_models` refresh stays.
  - **No other handler changes.**
  - **Size.** `Models.svelte` ends at 1256 lines or fewer: the toggle's removed create call and `getFullModel`'s shorter check pay for the predicate and the merge. If it still grows, stop and report.

Spec: `specs/webui-agent-publish-controls/spec.md` gains a scenario under the administrator's model list requirement, "An LLM's second switch updates the row its first created". `docs/agents/verification-matrix.md:36` names the surface, not its cases, so it does not change.

Estimated diff: about 110 lines (page about 25, net zero or negative; browser case about 85).

Verify with:

- `make test-frontend`, `make typecheck` (ceiling 7600, so no new read of `$i18n`), `make lint-scoped` (the ratchet), `make anti-drift`, `make fmt-check`;
- `make verify-ui-ocu-repeat SPEC=ocu-admin-model-list.e2e.ts REPEAT=3`;
- `make verify-ui-ocu`.

Risk packs:

- **Legacy compatibility**: selected. Toggling a stored LLM and hiding through update keep their requests. The toggle's create now sends the row's fields, as hide's create already does, in place of a minimal body (`ModelForm` ignores the extras). Round A covers the create from the switch, and round B the create from hide. Group 45's case covers the bulk actions, which reload with `init()` after their writes.
- **Data integrity**: selected. The case writes the shared stub's DB row, so the cleanup and its 404 assertion keep the other specs' precondition.
- **Every other pack**: not selected.

Suggested fixture level: compact - two handlers and one predicate on one page, and one browser case; no server change.

Minimal mergeable slice: atomic.

## 47. Agent center: a failed toggle after the list was read again (follow-up #1170)

Depends on: 38.

Choice (#1170 lists two options; the issue is ready, with no owner decision needed): option 1, refined. The page counts the list answers it **applies**, and a failed toggle inverts the item only if no answer was applied since its click. Option 2, reading the list again on every failure, would add a request, and it would also change group 38's two-failure case, which the issue requires to keep passing.

Facts found before the work (2026-12-18), which the tasks below rest on.

- **The handler.** `toggleAgent` (`src/lib/components/workspace/AgentCenter.svelte:81-96`, comment at `:79-80`):
  1. replaces the item with the requested `is_active`;
  2. awaits `toggleModelById`;
  3. on an error, shows the toast and inverts the item's **current** `is_active` (`:87-88`);
  4. then refreshes `_models`.
- **The list answers.** `getModelList` (`:130-159`) numbers each request (`listRequest`, `:52-53`, `:132`) and applies an answer only when it is the latest (`:150-155`). An applied answer replaces `models` with the server's values. List requests come from:
  - the reactive line on `page` and `viewOption` (`:69-71`);
  - the search debounce (`:166`);
  - the delete (`:194`);
  - the clear button (`:256`).
- **The defect.** If an answer is applied between a click and its failure, the item already holds the server's value, and the inversion turns it wrong (the issue's steps 1-4).
- **Both cases still hold.** With a counter of applied answers recorded at each click:
  - **One click.** A failure inverts only when the counter is unchanged.
  - **Two quick failing clicks with no answer between.** Each inverts its own flip, as group 38 requires.
  - **An answer applied between the two clicks.** The first failure is skipped (its flip was overwritten by the server value), and the second inverts its own flip.
  - **An answer sent but not yet applied at the failure.** The failure inverts, and the answer, when it lands, brings the server's value anyway.
- **The tests.** `AgentCenter.test.ts` has:
  - `held()` deferred promises;
  - the cases "shows a failed toggle and sets the card back" (`:432-458`) and "undoes each of two failed toggles" (`:462-491`);
  - a debounce case driving the search input with real timers (`:145-166`).

  `getModelItems` is the mocked list client.

- **The size.** `AgentCenter.svelte` has 341 lines, under the 800-line limit.

- [ ] 47.1 **Test first, shown red.** One case in `AgentCenter.test.ts`, written like `:432-458`:
  1. Hold `toggleModelById` with a deferred promise.
  2. Click the switch off (the card shows 已禁用).
  3. While the toggle is pending, type a query. Use the existing `typeQuery` helper (`:85-89`). The persistent list answer from `beforeEach` (`:48-49`, `:100`) holds `agent('a')`, which is `is_active: true` (`:40`). Wait until `getModelItems` has been called twice, **and** until `disabledMark('a')` is null and the switch reads `aria-checked="true"`, so the answer has been applied. Only then reject. A call count alone proves the request was sent, not applied.
  4. Reject the toggle.
  5. Assert: the toast is shown; the switch ends on (`aria-checked="true"`); 已禁用 is gone; `Summon` is shown. Settle, then read once, as `:483-487` does.

  The case is red on the current page, where the switch ends off. Log the red run to `.run/queue/1170/red.log`.

- [ ] 47.2 **The page.**
  - `getModelList` increments a new `listApplied` counter inside the `if (res && sent === listRequest)` block (`:150-155`), so a failed or superseded answer does not count.
  - `toggleAgent` records `listApplied` at the click. On an error it inverts the item only if `listApplied` is unchanged; otherwise it leaves the item, which holds the server's value.
  - The comment at `:79-80` says so.
  - No new text and no new request.
- [ ] 47.3 **Group 38's wording.** Its sentence "in whatever order their answers arrive" (38.2, `tasks.md:1713`) gains "while no list answer is applied between a click and its failure; an applied answer already holds the server's value (group 47)".

Spec: `specs/webui-agent-center/spec.md`, requirement "A failed enable toggle is shown and undone" (`:131-138`). Its undo sentence gains the exception for an applied list answer, and the requirement gains the scenario "A failed toggle after the list was read again".

**Not changed (stated in the pull request).** Two toggles of the same agent may be pending, one failing and one succeeding, while a list answer read before the success is applied after the clicks. The card can then keep the old value until the next list read. The page behaved the same before this change for a single successful click with a stale list answer.

Estimated diff: about 45 lines (page 6, unit case 35, wording 4).

Verify with:

- `make doc-gate`, because the spec and tasks change;
- `make test-frontend`;
- `make typecheck`;
- `make lint-scoped`;
- `make coverage-gate PART=frontend`, because the page is held to 80%;
- `make fmt-check`.

The visible change shows only on the rare failure path, which the unit case drives. `make verify-ui` cannot run locally while port 5173 is held by a foreign listener (`make verify-ui` starts `dev-bg`, which refuses, `Makefile:188-192`). The pull request's Runtime evidence must say so, and must say that no browser case reaches this failure path, so CI's green browser shards do not prove it.

Risk packs:

- **Concurrency / ordering**: selected. The defect is an ordering one. Covered by 47.1 and group 38's two cases.
- **Every other pack**: not selected.

Suggested fixture level: compact - one counter and one condition on one page, and one unit case.

Minimal mergeable slice: atomic.

## 48. Administrator's LLM settings editor: a failed save keeps the editor open (follow-up #1171)

Depends on: 46.

Owner decision (#1137, 2026-12-13): this sibling of the agent pages' failed save is handled separately, as (#1171).

Facts found before the work (2026-12-18), which the tasks below rest on.

- **The editor's `onSubmit`.** `src/lib/components/admin/Settings/Models.svelte:1239-1244` renders the shared `ModelEditor` for an LLM row (`openModelHandler`, `:594-602`, sets `selectedModelId` for a non-preset row). The handler:
  - logs the model with `console.log(model)` (`:1240`);
  - awaits `upsertModelHandler(model)` (`:1241`);
  - then, whatever the result, sets `selectedModelId = null` and calls `init()` (`:1242-1243`).
- **Both failures are silent.** `upsertModelHandler` (`:451-486`) catches the update's error to `null` (`:455-457`) and the create's error to `null` (`:472-474`), with no toast. It toasts success only on a result when `showToast` is true (the default, which only this editor uses).
  - Every other caller passes `showToast = false` (`:171`, `:185`, `:202`, `:219`, `:492`, `:514`). Only hide (`:514-518`) and hide all (`:216-226`) check the `null`. The toggle (`:488-493`), enable all and disable all (`:164-190`) drop the result, and show all (`:192-208`) reports success regardless. That is inherited and out of scope here; gating the error toast on `showToast` does not change any of them.
  - The issue says the update path toasts since (#1167). On the current tree it does not: both catches are silent.
  - So on a failed save the editor closes as if it had saved, the input is lost, and no message is shown. The only trace is the clients' `console.error` (`src/lib/apis/models/index.ts`).
- **The editor stays usable if `onSubmit` returns.** `ModelEditor.submitHandler` awaits `publishFlow.run(() => onSubmit(info, confirm))` and then sets `loading = false` (`ModelEditor.svelte:373-375`). `AgentPublishFlow.run` rethrows any error that is not a publish refusal (`AgentPublishFlow.svelte:81-125`, the rethrow at `:118`). So `onSubmit` must not throw: an error would leave `loading` true.
- **Found during the implementation (2026-12-18): the editor cannot submit twice.** `ModelEditor.submitHandler` writes `info.meta.description = info.meta.description.trim() === '' ? null : …` (`ModelEditor.svelte:271-275`). An empty description becomes `null` on the first submit. A second submit, the retry after a failure, then throws `TypeError: Cannot read properties of null (reading 'trim')` before `publishFlow.run`: no request is sent, and `loading` stays true. The implementer caught this as a page error in 48.1's accepted round. The agent edit and create pages (#1137) share the editor and so share the defect; their page tests use an editor double (`test/ModelEditorDouble.svelte`), which is why it went unseen.
- **The precedent.** The agent edit page (#1137) catches in its `onSubmit` and shows `toast.error(getErrorMessage(error))` (`src/routes/(app)/workspace/models/edit/+page.svelte:40-48`). `getErrorMessage` is already imported by `Models.svelte` (`:31`).
- **The size.** `Models.svelte` has 1255 lines and may not grow (the ratchet).
- **The browser spec.** `e2e/ocu-admin-model-list.e2e.ts` (groups 36, 45, 46) turns on the stub provider and searches by name.
  - It already records and routes model writes (group 45), and it creates and cleans up the stub's DB row (group 46).
  - The stub LLM row's pencil (`Models.svelte:1118-1123`, `hidden sm:flex`, visible at Playwright's default 1280 px width; its `aria-label` reads 编辑 in zh-CN) opens this editor. The editor's name field has the placeholder 模型名称 (`ModelEditor.svelte:684`), and its save button reads 保存并更新 (`:997`). The editor reads its fields from `model` once, on mount (`:408-473`).
  - **The search is by name.** The list filters only by `m.name` (`Models.svelte:135`) and keeps `searchValue` across `init()`. After an accepted create, the stored name replaces the row's name (`:268-274`).
- **Why a browser case, not a Vitest case** (the issue asks for Vitest). The page has no unit test, as groups 36, 45 and 46 record: it is an inherited 1255-line file with many clients. A browser case drives the real editor, the real `publishFlow` and both client branches.

- [ ] 48.1 **Test first, shown red.** Add a fourth `test(...)` to `e2e/ocu-admin-model-list.e2e.ts`, written like group 46's case. It writes the stub's DB row, so its cleanup in `finally` must delete it and assert 404 afterwards.
  - **Create, refused.**
    1. Assert that `STUB_MODEL` has no DB row (404).
    2. Open its editor through the pencil.
    3. Change the name to a marked value that contains `STUB_MODEL` (for example `${STUB_MODEL} ${prefix} saved`), so that searching `STUB_MODEL` still lists the row after the stored name replaces it.
    4. Route `POST /api/v1/models/create` to answer 500 `{ detail: { message: <marked text> } }`.
    5. Click 保存并更新.
    - **Assert:** a toast shows the marked text; the editor is still open (保存并更新 visible), with the changed name still in its field; the save button is enabled again; the stub still has no DB row.
  - **Create, accepted.** Unroute and click 保存并更新 again.
    - **Assert:** the editor closes, the stub's row is visible again in the list (wait for that final state, not for a response), and the stored row's name is the marked value.
  - **Update, refused.**
    1. Open the editor again.
    2. Change the name to a second marked value, which also contains `STUB_MODEL`.
    3. Route `POST /api/v1/models/model/update` to answer 500 with a second marked message.
    4. Save.
    - **Assert:** that message shows as a toast; the editor stays open with the second value; the stored name is still the first value.
  - **Errors.** No page error. Console errors are declared exactly with `collectErrors`, one entry per refused request (`/api/v1/models/create` and `/api/v1/models/model/update`, each `times: 1`), as group 45's case declares them. Each refusal logs one 500 resource line and one client line in the shape `MODEL_CLIENT_LOG` expects (`e2e/agent-fixtures.ts:14`).
  - **Not covered.** An accepted update. `onSubmit` treats both branches alike.
  - **Red.** Run against the unchanged page with `make verify-ui-ocu-repeat SPEC=ocu-admin-model-list.e2e.ts REPEAT=1 GREP="<title>"`. The editor closes after the refused create. Log the run to `.run/queue/1171/red-e2e.log`.
- [ ] 48.2 **The page.**
  - **The catches.** In `upsertModelHandler`, one shared closure, for example `const failed = (error: unknown) => { if (showToast) toast.error(getErrorMessage(error)); return null; }` (typed, because `strict` would flag an implicit `any`), serves both `.catch(failed)` calls. That keeps the file within its size. `showToast` then governs both the success and the error toast, and the callers that pass `false` keep their behaviour.
  - **The editor's `onSubmit`.** It closes the editor and calls `init()` only when `upsertModelHandler` returned a result. On `null` it returns, so the editor stays open and usable, and it does not throw. The `console.log(model)` at `:1240` goes: it is the handler's debug line.
  - **Size.** `Models.svelte` ends at 1255 lines or fewer. If it would grow, move the error toast into a small helper in `Models/model-access.ts` with a paired unit case, or stop and report.
  - **No new text.**

- [ ] 48.3 **The editor can submit again.** `ModelEditor.svelte:272` reads `(info.meta.description ?? '').trim()` (written as `… ? info.meta.description : null` on one line, so the file does not grow), so a description already set to `null` by an earlier submit does not throw. An empty, blank or `null` description is stored as `null`, as before. Nothing else in the editor changes.
  - **The test.** 48.1's accepted round (a retry after a refused save) is the test: on the unchanged editor it fails with the page error above.
  - **Size.** The editor file has 1047 lines, so it may not grow; the change is within one line.

Spec: `specs/webui-agent-publish-controls/spec.md`, the administrator's model list requirement, gains the scenario "A failed save keeps the LLM settings editor open".

Estimated diff: about 90 lines (page about 6, browser case about 85).

Verify with:

- `make test-frontend`, `make typecheck` (ceiling 7600, so no new read of `$i18n`), `make lint-scoped` (the ratchet), `make anti-drift`, `make fmt-check`, `make doc-gate`;
- `make verify-ui-ocu-repeat SPEC=ocu-admin-model-list.e2e.ts REPEAT=3`;
- `make verify-ui-ocu`.

Risk packs:

- **Error handling**: selected. A failed save was silent and lost the input, and a retry threw in the shared editor. Covered by 48.1's refused rounds and its accepted retry.
- **Legacy compatibility**: selected. A successful save still closes the editor and reloads the list (48.1's accepted round). The callers that pass `showToast = false` are unchanged, and groups 45 and 46's cases still pass.

- **Data integrity**: selected. The case writes the shared stub's row, so the cleanup and its 404 assertion keep the other specs' precondition.
- **Every other pack**: not selected.

**The deviation from the issue.** The issue asks for a Vitest case. The pull request states that this fixture uses a browser case instead, and why.

Suggested fixture level: compact - one handler and two catches on one page, and one browser case.

Minimal mergeable slice: atomic.

## 49. A knowledge base's, Skill's or tool's columns and grants in one transaction (follow-up #1175)

Depends on: 41.

Owner decision (#1107, 2026-12-13): the knowledge, Skill and tool writes of the model path's shape get their own issue, (#1175). Its scope is the three update functions and their routes.

Facts found before the work (2026-12-18), which the tasks below rest on.

- **The three updates commit, then write the grants in a second commit**, and each swallows a failure:
  - `Knowledges.update_knowledge_by_id` (`backend/open_webui/models/knowledge.py:753-776`): `update(...)`, `commit()`, then `AccessGrants.set_access_grants('knowledge', …, db=db)`. Its `try` wraps the context and returns `None` on any exception.
  - `Skills.update_skill_by_id` (`models/skills.py:316-331`): the same, with `'skill'`.
  - `Tools.update_tool_by_id` (`models/tools.py:310-323`): the same, with `'tool'`.

  With session sharing off (the default, group 41's facts), `set_access_grants` runs in its own session and commits on its own. So a failed grant write leaves the new columns under the old grants. The route then answers 400, because the function returns `None` (the issue's "behind a success answer" does not hold for these three routes). What is wrong today is that the new columns are stored.

- **The routes already answer an error on `None`**:
  - knowledge `POST /{id}/update` (`routers/knowledge.py:1169`, the `else` at `:1190-1194`) answers 400 `ID_TAKEN`;
  - Skills `POST /id/{id}/update` (`routers/skills.py:323`, `:334-338`) answers 400 `DEFAULT('Error updating skill')`;
  - tools `POST /id/{id}/update` (`routers/tools.py:557`, `:568-572`) answers 400 `DEFAULT('Error updating tools')`.

  The routes pass grants filtered by `filter_allowed_access_grants`. Other callers:
  - `routers/knowledge.py:1036` (the external-connection update) and `utils/plugin.py:219`, `:356` (tool content, no grants) also call these functions;
  - their behaviour on success does not change, and a failure still returns `None`.

- **The precedent (group 41, #1174).** `Models.update_model_by_id` (`models/models.py:554-569`) opens the context first. Inside its `try`, it:
  - executes the update;
  - calls `set_access_grants(..., db=db, commit=False)`, which flushes in the caller's session (`models/access_grants.py:442-474`);
  - commits once.

  On an exception it calls `await db.rollback()`, logs and returns `None`. The route test is `backend/open_webui/test/routers/test_models_write_transaction.py`. Its failing grant names the lone surrogate `\ud800` as principal, which the database cannot bind, and it posts the body as escaped JSON (`_raw`, `:48-51`).

- **The shared-session precedent.** Group 41 also proves the rollback on a **shared** session (`test_models_write_transaction.py`: `isolated`, `:161-…`, and `_usable`, `:237-…`, in `test_a_failed_grant_write_on_update_rolls_the_shared_session_back`, `:263`). With sharing off, a session that leaves its context is closed and rolled back implicitly. So without such a case, removing `db.rollback()` would fail no test. The Skills and tools routes and `routers/knowledge.py:1036` pass `db=db`.
- **No existing test reaches these updates.** No test under `backend/open_webui/test/` calls `update_{knowledge,skill,tool}_by_id` or requests `/api/v1/{knowledge,skills,tools}/…/update`. `scripts/smoke.sh` does not either.
- **Rows and callers in tests.**
  - `Tools.insert_new_tool(user_id, ToolForm, specs=[])` parses nothing, so a tool row can be inserted through the model layer.
  - The tool update **route** executes `content` (`load_tool_module_by_id`) before it writes, so its body needs a valid `class Tools` and `meta`. `ENABLE_PLUGINS` defaults to true (`env.py:1165`).
  - The shared `made` fixture (`test_models_access_update.py:33-54`) has no `tools` key, so the new module cleans up its own rows. `Tools.delete_tool_by_id` and the knowledge and Skill deletes revoke the grants.
  - A tool has no description column; its description is `meta.description`.
  - Only an administrator skips `filter_allowed_access_grants` (`utils/access_control/__init__.py:249-250`), so the `\ud800` grant reaches the store unchanged. The three forms take `access_grants: list[dict]`.
- **The tool cache.** The tool update route sets `TOOLS[id] = tool_module` (`routers/tools.py:537-538`) before `Tools.update_tool_by_id`. `get_tool_module_from_cache` (`utils/plugin.py:340-371`) compares `TOOL_CONTENTS[id]` with the stored content.
  - Today a failed grant write still stores the new content, so the two differ and the module is reloaded.
  - Once the content rolls back, both are the old content, and the cache would keep serving the new module the database does not hold.
  - So the cache write must move behind the successful update.
- **The sizes.**
  - `models/knowledge.py` has 1094 lines, so it may not grow.
  - `models/skills.py` (361) and `models/tools.py` (337) are under 800.
  - `routers/tools.py` has 989 lines, so it may not grow.
- **Same defect, out of scope.** The three `insert_new_*` functions (`knowledge.py:203`, `skills.py:122`, `tools.py:115`) commit the row and then write the grants the same way. They are reported in a separate issue.

- [ ] 49.1 **Tests first, shown red.** Add a new module, `backend/open_webui/test/routers/test_resource_write_transaction.py`, written like `test_models_write_transaction.py`. It cleans up every row and grant it writes, through its own fixture. The caller is an administrator.
  - **Route: a failed grant write** (knowledge, Skill and tool).
    - Store a row with a non-empty grant through the model layer, so a rolled-back staged delete shows.
    - Post an update that changes the name (for a tool, also `meta.description`; its content stays a valid `class Tools`) with a grant whose principal is `\ud800`, as escaped JSON.
    - The answer is the route's 400 with its detail. Knowledge's detail is the inherited `ID_TAKEN`; assert it as it is.
    - The stored columns and grants, read directly, are those from before. This is red today, because the new name is stored.
  - **Route: a valid update** (all three) stores the new columns and grants together. For the tool, `TOOLS[id]` afterwards is the module built from the new content.
  - **Store: a shared session rolls back** (all three), on an isolated engine with sharing on, as group 41's `isolated` and `_usable` do. `update_*_by_id(..., db=session)` with a failing grant returns `None`. The row and its grants are unchanged, and the session is still usable. This is red today, with `PendingRollbackError` and the new name.
  - **Store: a grant-less call keeps the grants.** `Tools.update_tool_by_id(id, {'content': …})`, as `utils/plugin.py:219` calls it, stores the content and keeps the stored grants.
  - **Route: the tool cache.** After the failed tool update, the app's tools cache does not hold a module built from the refused content: `TOOLS.get(id)` is unchanged from before the request. This is red today, because the route sets it first.
  - **Red log.** The red run goes to `.run/queue/1175/red.log`.
- [ ] 49.2 **The three functions** follow the precedent:
  1. open the context first, then `try`;
  2. update the columns, then `set_access_grants(..., db=db, commit=False)` when grants are given, then one `commit()`;
  3. on an exception, `await db.rollback()`, log, and return `None`.

  The return value on success is unchanged. `knowledge.py` ends at 1094 lines or fewer. For example, build the `values` dict first and execute in one line, which pays for the rollback line.

- [ ] 49.3 **The tool cache.** In the tool update route, `specs` are read from `tool_module` directly, and `TOOLS[id] = tool_module` moves into the success branch, after `Tools.update_tool_by_id` returned a row. `routers/tools.py` does not grow.

Spec: `specs/webui-agent-publish-rules/spec.md` gains the requirement "A knowledge base's, Skill's or tool's columns and grants are written together", with a failed-update scenario for each of the three resources.

Estimated diff: about 230 lines (models 15, route 4, tests about 210).

Verify with:

- the new pytest module;
- `make test-backend` (no existing test reaches these updates, so the full suite is the regression net);
- `make lint-scoped`, `make coverage-gate PART=backend`, `make fmt-check`;
- `make smoke`, which the issue asks for. It does not reach these three routes, so it is no compatibility evidence for them.

Risk packs:

- **Data integrity**: selected. Partial writes are the defect. Covered by 49.1's failed cases.
- **Auth / permissions**: selected. The grants decide who reads the resource, and a rollback must leave the old grants in place. Covered by 49.1's stored non-empty grant.
- **Legacy compatibility**: selected. Valid updates and the grant-less callers keep working, and a valid tool update still refreshes the cache. Covered by 49.1's valid cases, its grant-less case and `make test-backend`.
- **Every other pack**: not selected.

Suggested fixture level: compact - three functions of one shape after a merged precedent, one cache line moved in one route, and one test module.

Minimal mergeable slice: atomic.

## 50. A new knowledge base's, Skill's or tool's row and grants in one transaction (follow-up #1193)

Depends on: 49.

(#1193) was filed during group 49. Its scope is the three insert functions. Group 49 and its review set the shape of this one.

Facts found before the work (2026-12-18), which the tasks below rest on.

- **The three inserts commit the row, then write the grants in a second commit**, and each swallows a failure:
  - `Knowledges.insert_new_knowledge` (`backend/open_webui/models/knowledge.py:203-229`): `db.add`, `commit()`, `refresh`, then `AccessGrants.set_access_grants('knowledge', …, db=db)`. Its `except Exception: return None` neither logs nor rolls back.
  - `Skills.insert_new_skill` (`models/skills.py:122-147`): the same order, with `'skill'`; it logs.
  - `Tools.insert_new_tool` (`models/tools.py:115-142`): the same order, with `'tool'`; it logs.
  - Each has an `if result: … else: return None` whose `else` cannot run, because `result` is the ORM object just added.

  With session sharing off (the default, group 41's facts), `set_access_grants` commits in its own session. With sharing on, the row is still committed first. So a failed grant write leaves the row stored without its grants, in every configuration.

- **What the create routes answer when the insert returns `None`:**
  - knowledge `POST /create` (`routers/knowledge.py:300`, the insert at `:326`) answers 400 `FILE_EXISTS`. The id is a fresh uuid, so each retry adds another row. The route passes no `db`.
  - Skills `POST /create` (`routers/skills.py:151`, the insert at `:197`) answers 400 `DEFAULT('Error creating skill')`. A retry with the same id answers 400 `ID_TAKEN` (`:176-180`).
  - tools `POST /create` (`routers/tools.py:350`, the insert at `:400`) answers 400 `DEFAULT('Error creating tools')`. A retry with the same id is refused, because `get_tool_by_id` (`:380`) finds the row.
  - The external knowledge creates (`routers/knowledge.py:898`, `:961`) call the same insert with `db=db`. On `None` they answer 400 as before.
- **Callers outside the routes** (tests only): `test_resource_write_transaction.py`, `test_models_access_update.py` and `test/utils/test_agent_publish.py` insert rows with valid grants, no grants or an empty list. Their behaviour does not change.
- **The precedent.**
  - `Models.insert_new_model` (`models/models.py:226-246`): `db.add`, `set_access_grants(..., db=db, commit=False)`, one `commit()`, and `rollback()` with a log in the `except`.
  - Group 49's test module, `backend/open_webui/test/routers/test_resource_write_transaction.py`, has:
    - the administrator caller;
    - the `\ud800` grant posted as escaped JSON;
    - the per-resource parameters;
    - the shared-session `isolated` / `_usable` store cases;
    - the `rows` cleanup.
  - Only an administrator skips `filter_allowed_access_grants`, so the grant reaches the store unchanged.
- **The tool create route** parses `content` before the insert, so its body needs a valid `class Tools` and `meta`. It also refuses an id that is not a Python identifier (`routers/tools.py:372`), so a tool id is a lowercase identifier such as `resource_write_<uuid hex>`, not `_unique(...)` with hyphens. A Skill id may hold hyphens (`routers/skills.py:170`). It sets `TOOLS[form_data.id]` (`routers/tools.py:396-397`) and creates the cache directory (`:402-403`) before it knows the insert succeeded. (#1193) leaves both out of scope: they happen on any insert failure, not only a grant failure. A retry parses again and overwrites the cache entry. Readers of the tool cache reach it only for a tool the database holds (`routers/tools.py:88`, `utils/tools.py:303-306`, `get_tool_module_from_cache`), so an entry without a row is never served. Group 49's "refused code served" case therefore does not arise on create.
- **The sizes.**
  - `models/knowledge.py` has 1089 lines (1094 at the fork base), so it may not grow. Its staged grant call is wider than the 120-column limit (`pyproject.toml:227`) and folds to three lines. Dropping `refresh` (no `Knowledge` column has a server default, `models/knowledge.py:48-60`) and the dead `else` keeps the count.
  - `models/skills.py` has 363 lines and `models/tools.py` has 339, both under 800.
  - `test_resource_write_transaction.py` has 257 lines.
- **Siblings, out of scope.** Calendar, channels, notes and prompts (`models/calendar.py:360-362`, `models/channels.py:375-376`, `models/notes.py:185-186`, `models/prompts.py:134-136`) have the same commit-then-grants order on insert. (#1193) leaves them out, and this group does not touch them.

- [ ] 50.1 **Tests first, shown red.** Extend `backend/open_webui/test/routers/test_resource_write_transaction.py`. The caller is an administrator. For each of knowledge, Skill and tool:
  - **Route: a failed grant write on create.** Post a create, as escaped JSON, with a grant whose principal is `\ud800`.
    - The answer is the route's 400 with its detail. Knowledge's detail is the inherited `FILE_EXISTS`; assert it as it is.
    - No row is stored, looked up directly: by id for a Skill or a tool, and by the case's unique name for knowledge. For a Skill and a tool, no grant is stored under the id. For knowledge, the route returns no id, so the isolated store case proves that no grant is stored.
    - For a Skill and a tool, a second create with the same id and a valid grant answers 200 and stores the row and the grant.
    - This is red today: the row is stored.
  - **Store: a shared session rolls back.** On an isolated engine with sharing on, as group 49's store cases do, `insert_new_*(..., db=session)` with a failing grant:
    - returns `None`;
    - stores no row and no grant;
    - leaves the session usable.

    This is red today, with the row stored and `PendingRollbackError`.

  - **Red log.** The red run goes to `.run/queue/1193/red.log`.

  Every row a case writes is cleaned up, including a row a red run leaves behind: a knowledge row is found by its name and added to the cleanup before the assertions. Each tool create also makes `CACHE_DIR/tools/<id>` under the shared `.run/data` (`routers/tools.py:402-403`), and the cleanup removes it. The module docstring names creation as well as update. Group 49's valid route and store cases still pass. A valid create is already exercised by the module's row fixture. The module may grow past its current 257 lines. It stays under 800.

- [ ] 50.2 **The three inserts** follow the precedent:
  1. `db.add(result)`;
  2. `set_access_grants(..., db=db, commit=False)`;
  3. one `commit()`;
  4. return the converted model.

  On an exception the function calls `await db.rollback()`, logs, and returns `None`. Knowledge drops its `refresh`: `expire_on_commit` is off (`internal/db.py:493`), and no column has a server default. The dead `else: return None` branches go. `models/knowledge.py` ends at 1089 lines or fewer.

Spec: `specs/webui-agent-publish-rules/spec.md`. The requirement "A knowledge base's, Skill's or tool's columns and grants are written together" now covers creation as well as update. It gains a scenario for each resource's failed create.

Estimated diff: about 160 lines (models 15, tests about 145).

Verify with:

- the extended pytest module and `test_models_write_transaction.py`;
- `make test-backend`, which runs the other insert callers, `test_models_access_update.py` and `test/utils/test_agent_publish.py`;
- `make lint-scoped`, `make coverage-gate PART=backend`, `make fmt-check`;
- `make smoke`, which the issue asks for. Smoke does not reach these create routes, so it is not compatibility evidence for them.

Risk packs:

- **Data integrity**: selected. Stray rows are the defect. Covered by 50.1's failed cases.
- **Auth / permissions**: not selected. The stray row has no grants, so it fails closed, and a rollback stores nothing.
- **Legacy compatibility**: selected. Valid creates and the existing insert callers keep working. Covered by the module's row fixture, the retry cases and `make test-backend`.
- **Every other pack**: not selected.

Suggested fixture level: compact. The change is three functions of one shape after group 49, plus one test module extended.

Minimal mergeable slice: atomic.
