# Design

## Context

Source: Plan 3 (`docs/plans/2026-12-08-agent-platform.md`) § Design 0 to 2, § 会碰到的超限文件 and row WP2 of § 工作包与依赖; issue (#1059); the owner's decisions of 2026-12-09 under Decisions.

Facts read from the code at `5f3ba617cd`:

- **Published.** A resource is public when its grants hold `user:*:read` (`backend/open_webui/models/access_grants.py:191-201`). The visibility dialog writes exactly that grant for Public and removes every `user:*` and `anyone:*` grant for Private (`src/lib/components/workspace/common/AccessControl.svelte:223-245`).
- **Write paths of a model row.** `backend/open_webui/routers/models.py` (988 lines, may not grow) writes grants in six places: create (`:309`), import update (`:482`, only when the payload carries grants), import insert (`:526`), update (`:832`), access update (`:912`), and the administrator-only `POST /sync` (`:560-576`), which hands rows and grants to `Models.sync_models` without any filter and has no caller in the frontend. The first five each call `filter_allowed_access_grants(..., 'sharing.public_models')` over seven lines. Delete is `:939-978`. Toggle (`:729`) stores neither grants nor `meta`.
- **The grant filter removes silently.** A caller without `sharing.public_models` who saves grants that hold the wildcard grant gets them stored without it, with status 200 (`utils/access_control/__init__.py:254-270`). The knowledge and Skill access-update endpoints do the same under `sharing.public_knowledge` and `sharing.public_skills` (`routers/knowledge.py:1237-1242`, `routers/skills.py:388-393`).
- **Import errors.** The import body runs inside `try ... except Exception`, which turns any exception, an `HTTPException` included, into a 500 (`:388`, `:546-548`). Import needs `workspace.models_import` or the administrator role.
- **Sync overwrites.** `Models.sync_models` sets every row's owner to the caller and deletes every row the payload omits (`models/models.py:600-630`).
- **List data.** `GET /api/v1/models/list` returns custom models only (`Model.base_model_id != None`), filtered by read access, 30 per page, each with `user` (the author), `access_grants` and `write_access`, inactive ones included (`models/models.py:153-158`, `:345-400`; `routers/models.py:131-211`). Its search matches the agent's name, its `base_model_id` and the author's name, email and username, not the agent's id (`models/models.py:360-369`). `view_option=created` keeps the caller's own rows. No new endpoint is needed for the cards; this closes the first item Plan 3 § Assumptions left for the fixture stage.
- **Access without the bypass.** `get_filtered_models` lists an entry to an ordinary user only when the user owns its row or holds a read grant; an entry without a row is listed to administrators only (`utils/models.py:499-552`). The chat entry (`main.py:1051-1058`) calls `check_model_access` of `utils/models.py:454`, which refuses a model without a row for every caller, otherwise applies the same owner-or-grant rule, and then walks the `base_model_id` chain through `has_base_model_access` (`utils/access_control/__init__.py:301-341`). The chat entry skips the call for an administrator while `BYPASS_ADMIN_ACCESS_CONTROL` is on, its default (`config.py:2100`); that is the only reason an administrator can use a model without a row. A second function of the same name in `utils/access_control/__init__.py:345` serves the OpenAI and Ollama routers. `BYPASS_MODEL_ACCESS_CONTROL` is read in about fifteen places (also pipes, embeddings, `utils/chat.py:159`); it defaults to off (`env.py:817`); the harness does not set it; only the `[ocu]` overlay does, and `tests/deploy/test_overlay_structure.py:329` asserts it.
- **An existing spec and record say the opposite.** `openspec/specs/ocu-harness-computer-use-tool/spec.md:47-54` requires every provider model to be visible "without per-model access rows", and `docs/decisions/implemented/architecture/2026-10-22-ocu-harness-computer-use-tool.md` records that decision. `[ocu]` `docs/INSTALL.md:99` and `deploy/production-like-test/NETWORK-HARDENING.md:425` and `:442` describe the variable.
- **LLM rows.** An administrator can make an LLM public in the admin settings page, which creates the row when it is missing (`routers/models.py:872-896`, `src/lib/components/admin/Settings/Models.svelte:550-584`). That page lists agents too (its data comes from `getModels`), and its public switch swallows errors (`.catch(() => null)`), so it is also a caller of access update for agents.
- **Hidden.** `meta.hidden` is read in about ten frontend places (selector, `@` mention, default model, notes, automations), all from the `/api/models` entries, for agents and LLMs alike. The backend never reads it. An agent's entry of that list is built from its row in one place (`utils/models.py:224-245`). The Workspace list, the single-model read and the export return rows as stored. The only control that sets the key for an agent is on the list page.
- **Knowledge items.** `meta.knowledge` holds items of type `collection` (a knowledge base), `file`, `note`, `chat` or `folder` (`workspace/Models/Knowledge.svelte:245-251`). File items are already checked against the saver's access (`routers/models.py:95-118`); what that check leaves open is an accepted risk (§ Risks / Trade-offs, #1104).
- **Editor reuse.** `ModelEditor.svelte` (1074 lines, may not grow) serves the two Workspace route pages with `preset` true and the administrator's LLM settings page with `preset={false}` (`admin/Settings/Models.svelte:1241-1244`). Its bindings block is `:916-964`, 49 lines, and the only user of six of the file's imports. The access dialog opens from an `AccessButton` beside the name (`:686-690`). `DefaultFiltersSelector.svelte:103` shows a hint that contains 模型 whenever a toggleable filter is global or selected; `AdvancedParams.svelte` (1465 lines) and `Capabilities.svelte` carry 模型 in tooltips and are shared with other pages.
- **Errors in the client.** The model API clients do not throw one shape: `updateModelById` and `updateModelAccessGrants` throw the parsed body (`{ detail: ... }`), `createNewModel` and `deleteModelById` throw `detail` itself (`src/lib/apis/models/index.ts:208`, `:312`, `:348`, `:380`). Each also logs the error with `console.error`. Other callers print what is thrown: the administrator's import (`admin/Settings/Models.svelte:727-737`) and the chat selector's delete (`chat/ModelSelector/Selector.svelte:835-837`).
- **List page.** `workspace/Models.svelte` is 940 lines; `Models/ModelMenu.svelte` is 207. The chat selector's entry menu already offers pin and copy link (`chat/ModelSelector/ModelItemMenu.svelte:125-145`).
- **Diff gate.** CI counts added and removed lines together against 400, tests and documents included (`.github/workflows/ci.yml:288-291`), excluding lockfiles, snapshots, `src/lib/i18n/` and `openspec/changes/`. `make anti-drift` does not fail a module that only its own test imports; `AGENTS.md` § Code Canonicality is the rule that forbids one.
- **Browser runs.** The baseline walk collects every `e2e/*.e2e.ts` that is not `ocu-*` (`playwright.config.ts:7-10`), runs files in parallel on one stack, and has no LLM; it can still create model rows through the API. `e2e/workspace-tabs.e2e.ts` creates an ordinary user, signs in as it, asserts an exact custom-model total, and fails on any console error.

## Goals / Non-Goals

**Goals:**

- The capabilities of `proposal.md`, each provable on its own.
- `routers/models.py`, the list page and `ModelEditor.svelte` end at or below their baseline line counts.
- Every pull request stays within the diff gate without a label, by changing the list page in place instead of replacing it.

**Non-Goals:**

- A reverse check when a native Skill, an uploaded Skill, a knowledge base or an LLM is unpublished or deleted. The agent that depends on it is refused at its next save. Revive when someone reports that another person's unpublish broke their agent; the uploaded-Skill case is looked at again in WP3.
- The member-dependents check on import, sync and delete-all. They are administrator bulk tools without a confirmation step in the interface; the check is for the interactive paths (owner decision). Revive when a bulk path gets a caller in the interface.
- Clone, import, export, tag filter, column sort, bulk actions, community sharing on the page. The endpoints stay. Revive when someone asks for one of them.
- Migrating or listing existing published agents that violate the rules.
- Rejecting a team as a member of a team. WP6 validates the member list; here a member only has to be a published agent other than the team itself.
- The `knowledgeMode` key. Until WP4 delivers the run-time resolution, every knowledge base of a published agent must be public, whatever the key says.
- Binding uploaded Skills in the editor (WP3), the member editor (WP8), the preparation dialog and the "needs preparation" mark (WP4).
- Changing how the frontend filters by `meta.hidden`, the LLM hide control of the administrator, or removing the key from the Workspace list, the single-model read and the export.
- Automating the public grant of LLM rows. The owner chose a manual step.
- Tooltips, and the wording inside the parameter and capability components the editor shares with other pages.
- The other places that show the shared `Models` / `Model` wording outside the agent editor and the agent center.
- A confirmation flow in the chat selector's delete and in the administrator's import. They show the refusal's message (group 29) and nothing more.
- Changing what the grant filter does for a caller who may not publish. It keeps removing the wildcard grant silently; the interface says so beforehand.

## Decisions

### Owner decisions of 2026-12-09

| Branch                                             | Decision                                                                                                                                                   |
| -------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| LLM visibility after the bypass is removed (#1059) | An administrator makes each LLM public by hand in the admin panel. The operator document states the step and the check. No automation.                     |
| Rule scope                                         | All dependency kinds now: native Skills, uploaded Skills, members (not itself), knowledge bases.                                                           |
| Knowledge mode                                     | Ignored until WP4: every knowledge base of a published agent must be public.                                                                               |
| LLM rule                                           | Added: the `base_model_id` chain must be readable by everyone; a hop without a row is not.                                                                 |
| Administrators                                     | Bound by the rules. `POST /sync` is guarded too.                                                                                                           |
| Co-publish                                         | The dialog can publish the caller's own knowledge bases and native Skills. Uploaded Skills and members join in WP3 and WP8.                                |
| Page functions                                     | Minimal: search, pagination, summon, edit, delete, publish, enable, create. Everything else on the list page is removed.                                   |
| 全部 tab                                           | Everything the caller can read: published, granted to the caller, and the caller's own; unpublished ones are marked. 我的 holds the caller's own.          |
| Publish switch                                     | In the editor and on the cards of agents the caller may edit; both use the same dependency dialog.                                                         |
| Access dialog in the editor                        | Decided on 2026-12-11: every caller keeps it beside the switch, so that an employee can revoke or narrow named shares.                                     |
| Refusal dialog texts                               | Decided on 2026-12-11: title 以下内容公开后，才能发布此智能体; labels 技能, 上传的技能, 不存在, 成员中包含自身; the server message is not shown.           |
| Co-publish failure                                 | Decided on 2026-12-12: a failed step is shown inside the dialog, as 未能公开「<name>」; the server text is not shown.                                      |
| Dependents confirmation texts                      | Decided on 2026-12-12: title 取消发布此智能体？; body 以下已发布的团队把它列为成员： and the names; buttons 取消发布, 保持发布.                            |
| Diff gate for the rest of this change              | Decided on 2026-12-12: a pull request above 400 lines carries `diff-limit-exempt` and says so.                                                             |
| Publish switch on a card                           | Decided on 2026-12-12: the card shows the switch without the sentence about saving.                                                                        |
| Delete confirmation texts                          | Decided on 2026-12-12: title 删除此智能体？; body as for unpublishing; buttons 删除, 保留.                                                                 |
| Agent editor texts                                 | Decided on 2026-12-12: the 17 texts of group 28, each through a new key.                                                                                   |
| Reverse check                                      | Members only. Unpublishing or deleting an agent that a published team lists answers with the teams; anyone who may do the action may confirm and continue. |
| Existing violators                                 | No migration. Refused at the next save, with the list of what is missing.                                                                                  |
| Hidden                                             | An agent has no hidden state. The server does not send the key for agents and drops it on save. LLMs keep theirs.                                          |
| Bulk paths                                         | Answered after the review: import, sync and delete-all do not run the reverse check.                                                                       |
| A writer who may not publish                       | Answered after the review: the grant filter is unchanged and still unpublishes on save; the switch says so beforehand and cannot be turned on again.       |
| Wording scope                                      | Answered after the review: only text shown directly in the agent editor; tooltips and the shared parameter and capability components stay.                 |
| Page file                                          | Answered after the review: the list page changes in place and is renamed `AgentCenter.svelte` at the end.                                                  |

### Publish rules

- New module `backend/open_webui/utils/agent_publish.py`. `routers/models.py` calls it once at each write site in place of the seven-line grant filter, so the file shrinks.
- Ownership in a refusal entry: a native Skill and a knowledge base are owned through `user_id`; an uploaded Skill through `created_by`, and its name is its display name, or its `name` when it has none.
- The module first applies the existing grant filter (`sharing.public_models`), unchanged. An agent is a row whose `base_model_id` is set. The rules run when the grants the row holds after the write hold `user:*:read`: the filtered grants of the request, or the stored grants when an update carries none (`POST /model/update` accepts a body without `access_grants` and then keeps them). They run for every caller, administrators included. A row without `base_model_id` (an LLM) is never checked.
- The five checks, each on the values the write will store:
  - **LLM chain.** Every hop of the `base_model_id` chain has a row with `user:*:read`. Every hop is reported with kind `llm`. The walk stops at an id it has seen, as `has_base_model_access` does.
  - **Members.** When `meta.team.members` is a list, every entry names an existing agent with `user:*:read`, and none is the agent itself. An entry that names an LLM row is `not_found`. Any other shape of `team` is no member list, the rule `modelKind` already uses.
  - **Native Skills.** Every id in `meta.skillIds` names a `skill` row with `user:*:read`.
  - **Uploaded Skills.** Every name in `meta.ocuSkills` names an `ocu_skill` row with `user:*:read`.
  - **Knowledge bases.** Every item of `meta.knowledge` whose `type` is `collection` names a knowledge row with `user:*:read`. Items of another type are not checked. `meta.knowledgeMode` is not read.
- Malformed values name nothing and are not reported: a binding value that is not a list counts as empty; an entry that is not a non-empty string, or a `collection` item without a string `id`, is skipped. Nothing private can ride on a value the run time cannot resolve.
- Refusal: status 400, `detail` an object with `code: "agent_publish_blocked"`, a `message`, and `missing`: one entry per failed dependency with `agent_id`, `kind` (`llm`, `agent`, `skill`, `uploaded_skill`, `knowledge`), `id`, `reason` (`unpublished`, `not_found`, `self`), `owned` (the caller owns it) and `name`, which is given only when `owned` is true so that the response does not reveal the name of someone else's private resource. Nothing is written.
- Paths: create, update, access update, import, sync. Toggle stores neither grants nor `meta` and is not checked.
- Single-row paths and import look at the other models (LLM chain, members) as stored before the write. An import that carries a team and its not yet stored member is refused; the member is imported first.
- Import validates every agent it would leave published before it writes anything, including an update whose payload carries no grants and therefore keeps the stored ones. The refusal is raised as 400 and is not swallowed into the existing 500.
- Sync replaces the whole table, so it looks for the LLM chain and the members among the rows of its own payload, and validates before `Models.sync_models` runs.
- Groups 1 to 5 land the module in five steps: the module with the LLM rule on access update; create and update; members; Skills; knowledge bases. Each step is mergeable: the rule only gets stricter, and the paths not yet wired behave as before.

Alternative rejected: only the kinds the WP2 interface can set. The other `meta` keys are writable through the API today, and each later package would reopen this module.

### Member dependents

- The same module answers the reverse question for one case: which published teams list this agent.
- Paths: update and access update, when the stored grants hold `user:*:read` and the grants the row holds after the write do not (an update without `access_grants` keeps the stored ones and unpublishes nothing); delete of a published agent (#1154). A caller who may not publish and saves a published agent reaches this check too, because the filter removes the wildcard grant.
- Refusal: status 409, `detail` an object with `code: "agent_has_dependents"`, a `message`, and `dependents` (`id`, `name` of each team). The same request with the query parameter `confirm_dependents=true` proceeds. The existing permission checks run first and are unchanged.
- The lookup reads the agent rows and filters in Python; the table is small.

### No hidden agents

- Read side: `utils/models.py` drops the key where it builds an agent's entry of `GET /api/models`, so a row hidden before this change is visible at once and none of the frontend filters changes. The Workspace list, the single-model read and the export are not changed; the agent center does not read the key.
- Write side: the publish module drops `meta.hidden` from every agent `meta` it lets through, on create, update, import and sync. Access update stores no `meta`.

### Access without the bypass (#1059)

- `[ocu]` the overlay loses the variable and its comment; the structure test asserts its absence; the three places of the OCU documentation that describe the variable are rewritten.
- A backend test pins the inherited behaviour the removal relies on, at `get_filtered_models` and at `check_model_access` of `utils/models.py`, the function the chat entry calls. It asserts that the variable is unset in the test process and changes no production code. The other places that read the variable (pipes, embeddings, the OpenAI and Ollama routers) apply the same grants and are not pinned here.
- This change modifies `ocu-harness-computer-use-tool`: a provider model is visible once an administrator has made it public. The Purpose sentence of that spec is corrected when the change is archived. The new decision record partially supersedes the 2026-10-22 record and the two are cross-linked.
- `docs/agent-platform-permissions.md`: the section on the bypass is replaced by the manual step, what happens when an LLM is missed, what happens to agents published earlier, and the check with an ordinary user in no group.

### Agent center

- The list page changes in place. Four groups remove features, each within the diff gate: the toolbar level, the Shift-key quick mode, five items of the entry menu, and last the menu itself (`ModelMenu.svelte`) together with the hide handler, which has callers in both the quick mode and the menu. API clients in `src/lib/apis/models/index.ts` that lose their last caller are deleted in the same group.
- The file is renamed `workspace/AgentCenter.svelte` at the very end, as the owner decided. `scripts/change-scope.sh` reports a renamed path as added, so the gates then hold the page to what they ask of a file the fork added: 80% line coverage (`scripts/coverage-gate.sh` measures only added files, on every pull request), no lint finding and at most 800 lines (`scripts/lint-scoped.sh`). The page has seven lint findings today, one of them the line ceiling. The page test therefore comes first, in two pull requests that change no production code (groups 31 and 32); the last pull request moves the file, clears the remaining lint findings, and is the one in which the coverage gate checks the 80% (group 33).
- New `workspace/Models/AgentCard.svelte` replaces the row markup in two steps. First the identity: avatar, name, description, author, the kind badge from `modelKind` (called with `{ preset: true, info: row }`), for a team up to five member avatars and a count of the rest, an 未发布 mark when the grants lack `user:*:read`, and an 已禁用 mark (the existing key `Disabled`) when the agent is inactive. Then the actions.
- Actions: 召唤 for everyone, not offered on an inactive agent, goes to `/?models=<id>` with the id URL-encoded; 编辑, 删除 and the enable switch for a caller with `write_access`. Clicking the card body does nothing; the orchestrator chose this over opening the editor or a chat, because the two would differ by role.
- 全部 sends no `view_option`; 我的 sends `created`. Search and pagination keep their current behaviour.
- Page texts use agent wording: `Agent Center` 智能体中心, `Search Agents` 搜索智能体, `No agents found` 未找到智能体, `Mine` 我的.
- Browser specs share one stack and run in parallel. New `e2e/agent-fixtures.ts` holds what they share: a run prefix for every row a spec creates, a public LLM row made through access update (it works before and after the publish rules), agent creation, the ordinary-user sign-in moved out of `e2e/workspace-tabs.e2e.ts`, the one error collector (the existing `collectErrors` of `e2e/ocu-skill-fixtures.ts`, which replaces the local one of `workspace-tabs.e2e.ts`), and a way for a spec to declare the refusals it expects, so that the collector leaves out the failed-request line and the client's logged error for exactly those. Every new spec ends with no other console or page error. A spec searches by its prefix before it counts cards. `workspace-tabs.e2e.ts` stops asserting an exact total: it asserts that its own rows are listed and polls until the tab count equals the total the API reports.

Alternative rejected: build a new page beside the old one and swap. `AGENTS.md` § Code Canonicality forbids a parallel page and a component without a caller, and deleting 940 lines in one pull request breaks the diff gate.

### Publish controls

- New module `src/lib/utils/agent-publish.ts`: `isPublished(grants)`, `setPublished(grants, on)` (on adds `user:*:read`; off removes every `user:*` and `anyone:*` grant, as the visibility dialog does; named grants are kept), `mayPublish(user, kind)` for agents, knowledge bases and Skills (both sharing permissions of that kind, or administrator), and readers for the two refusal bodies. A reader accepts both shapes the clients throw: the body with `detail`, and `detail` itself. The message text is shown with the existing `getErrorMessage` (`src/lib/apis/openai/index.ts`), which already reads both.
- New `Models/PublishSwitch.svelte` holds the 发布 switch and its rule, so the rule can be tested with props and the editor and the cards share it: shown when the caller may publish agents or the agent is already published; a caller who may not publish cannot turn it on, and in the editor an on switch tells such a caller that saving unpublishes the agent (a card, which has no save, does not). The note is shown where the server's filter removes the grant, that is, without `sharing.public_models`; a caller who holds it without `sharing.models` may not publish here but keeps a published agent on save, and sees no note.
- Editor, agent mode only: the switch beside the name. Every caller keeps the `AccessButton` beside it: the owner decided on 2026-12-11 that an employee must be able to revoke or narrow the named shares of their own agents, which only the dialog can do. Switch and dialog are bound to the same grants.
- To make room, the bindings block of `ModelEditor.svelte` moves to `Models/AgentBindings.svelte` first, as a behaviour-preserving extraction that leaves the editor at 1032 lines or fewer.
- New `Models/AgentPublishFlow.svelte` owns everything that follows a refusal, so the editor and the list page each add only a call. It runs a request given as a function of the confirmation flag, and:
  - on `agent_publish_blocked` opens new `Models/PublishBlockedDialog.svelte`, which lists the entries by kind and reason. An entry with `owned` true, reason `unpublished`, kind `knowledge` or `skill`, of a kind the caller may publish, has a checkbox. 一并发布 (key `Publish together`) reads each selected resource's grants, adds `user:*:read` through its existing access-update endpoint, checks that the answer holds the grant, and repeats the request. On a failed step it stops, names inside the dialog the dependency it could not make public (未能公开「<name>」, without the server's text) and does not repeat; what was already published stays published.
  - on `agent_has_dependents` opens the existing `ConfirmDialog` with the team names and repeats the request with the confirmation on agreement.
- The two route pages pass a refusal to the editor instead of showing a toast. The clients `updateModelById`, `updateModelAccessGrants` and `deleteModelById` gain the optional confirmation argument.
- Cards of agents the caller may edit carry the same switch, which calls access update through the same flow; delete on a card uses it too. A closed refusal dialog leaves the switch off.
- The chat selector's delete shows the refusal through `getErrorMessage`, which it already imports. The administrator's import page does not import it and may not grow, so it reads `detail.message` in the expression that builds its toast.
- Line budget of `ModelEditor.svelte`: at most 1032 after the extraction, then at most 10 for the switch, 10 for the refusal flow, 3 for the dependents confirmation and 9 for the wording, which ends at 1064 or fewer, ten below the ceiling.

### Editor wording

- Only strings rendered when `preset` is true change, through new keys; the `preset={false}` rendering keeps today's keys. The hint of `DefaultFiltersSelector.svelte` gets an agent variant, chosen by a flag passed through `AgentBindings`. Tooltips, `AdvancedParams.svelte` and `Capabilities.svelte` are left alone.
- Keys are added by the group whose code first uses them (`npm run i18n:parse` deletes unused keys), with their zh-CN values. `LLM` 大模型 exists since WP1.

### Sketch seams under test

- **The publish module's functions, called with rows in the harness database** — the rule matrix and the dependents lookup, without building requests.
- **The model routes through `TestClient`** — the only way to show that each write path calls the module, that a refusal writes nothing, and that the existing refusals are unchanged (401 without a session; on access update 400 `ACCESS_PROHIBITED` for a caller who may not write the row and 403 for a non-administrator naming an id without a row). Sync is tested with `Models.sync_models` replaced, because the real one rewrites the shared harness database; the exception is #1107's case on an isolated in-memory engine.
- **`make smoke` over HTTP as an ordinary user** — the refusal bodies as a client receives them.
- **`get_filtered_models` and `utils.models.check_model_access`** — the list and the chat entry without the bypass.
- **The function in `utils/models.py` that builds agent entries** — where the hidden key is dropped.
- **`agent-publish.ts` exports** — grant arithmetic, the permission rule and refusal parsing as pure functions.
- **`AgentCard`, `AgentBindings`, `PublishSwitch`, `PublishBlockedDialog` and `AgentPublishFlow` rendered with props** — markup and callbacks, without the page.
- **The browser, baseline walk** — one spec for the center and one for the publish flow; rows are created through the API, so no LLM is needed.
- **The browser, OCU run** — the bindings round trip and the wording, because the administrator's LLM settings page needs an LLM to open its editor.
- **The overlay file as its structure test parses it** — the existing seam in the OCU repository.

### One transaction for a model row and its grants (#1107)

- **Change surface**:
  - `Models.insert_new_model`, `Models.update_model_by_id` and `Models.sync_models` (`models/models.py`);
  - `AccessGrants.set_access_grants` and `AccessGrants.revoke_all_access` (`models/access_grants.py`);
  - the create, update, import and sync routes (`routers/models.py`).
- **Must preserve**:
  - every other caller of the two grant functions keeps today's behaviour (`commit` defaults to true);
  - the routes' answers on success;
  - the refusals of the publish rules.
- **Must add/change**: the three model writes stage the columns and the grants in one session and commit once. A failure rolls the whole write back, and the route answers 500.
- **Governing invariant**: a stored model row and its stored grants come from the same accepted request, or neither changed.
- **Sibling surfaces**:
  - the access update's minimal insert, which already answers 500 on `None`;
  - the knowledge-base delete that rewrites models (`routers/knowledge.py:1734`), which ignores the result as today;
  - the knowledge, skill and tool writes of the same shape, filed separately by the owner's decision.
- **Seams under test**:
  - the routes through `TestClient`, with a real failure of the grant write: a principal id the database cannot bind;
  - `Models.sync_models` and `update_model_by_id` on an isolated in-memory engine, with session sharing on and the harness session factory made to raise. The real sync must never run on the shared harness database, which the routes' sync cases protect with a recorder.
- **Required evidence**: for each of create, update, import and sync, a failing grant write gives a 500 or `None`, and leaves the columns and grants as before.
- **Non-goals**:
  - the publish rules;
  - validation of principal ids;
  - atomicity across the rows of one import;
  - the sibling resources.
- **Review focus**:
  - the session used by the grant functions when `commit` is false, with session sharing on and off;
  - the rollback of a shared request session;
  - the unchanged default for the 41 other call sites;
  - the flush that replaces the commit when `commit` is false (sessions do not autoflush);
  - the line ratchets of `access_grants.py` (938, may not grow) and `routers/models.py` (988 at most).

## Open Questions

None. Of the five items Plan 3 § Assumptions leaves for the fixture stage, the first (author data in the model list) concerns WP2 and is closed under Context.

## Not yet specified

- Whether the center needs grouping, tags or sorting once many agents are published.
- What the center shows for an agent whose owner was deleted, beyond the existing "Deleted User" text.
- Whether a published agent should be re-validated when one of its dependencies changes, instead of at its next save.

## Risks / Trade-offs

- **An existing published agent can become unsaveable until its dependencies are published.** The refusal names them, and the dialog publishes the caller's own.
- **A missed LLM is invisible to employees, and agents published earlier on it stop answering them.** The manual step has no guard; the document's check is the control. Agents on that LLM cannot be published, which makes the omission visible to whoever tries.
- **The reverse check covers members only, and only the interactive paths.** Unpublishing a Skill or a knowledge base silently weakens the agents that use it until their next save; a sync can drop a listed member without a word.
- **The run time resolves more than the native-Skill rule reads.** The rule ignores a `skillIds` value that is not a list. The run time does not: it builds its Skill ids with `set(...)`, so a dict's keys count (`utils/middleware.py:2733-2737`). A direct API call can therefore publish an agent that carries a private native Skill in that shape. Nothing is exposed, because the run time loads Skills by the reader's own access; the reader gets the agent without that Skill. The editor writes a list. Task group 34 (#1103) makes the reader ignore what the rule ignores, with the rule's own reading of the value, on the server. Task group 43 (#1116) closes the two other readers. The chat page reads `skillIds` with the rule's reading (`src/lib/utils/default-skill-ids.ts`), so a string or a dict preselects nothing. The default-metadata merge skips `skillIds`, `ocuSkills`, `knowledge`, `team` and `hidden` for agent entries only (`get_all_models` in `utils/models.py`); LLM entries are still filled. Every load still applies the reader's own read permission. Knowledge items are not affected: the legacy shapes (`collection_name`, `collection_names`) resolve nothing at run time.
- **A file item publishes the file. Accepted by the owner on 2026-12-10 (#1104).** The knowledge rule checks `collection` items only. Every reader of an agent may read the `file` items of its `meta.knowledge` (`utils/access_control/files.py:107-124`), so on a published agent every employee may.
  - What a reader gets: passages in a chat, and the file itself through `GET /api/v1/files/{id}/content` and the other read routes of `routers/files.py`. The agent list (`GET /api/v1/models/list`) and the model list (`GET /api/models`) send the ids to every reader.
  - Whose files: the save check asks only whether the saver may read the file, and skips an administrator (`_verify_knowledge_file_access` in `routers/models.py`). A saver who reads a file through someone else's knowledge base can attach it, and publishing the agent then hands that owner's file to everyone without the owner's step. Through the API the same holds for a file the saver reads through a channel, a shared chat or another agent shared with the saver (`files.py:86-124`); the editor offers only files of knowledge bases.
  - No way back through the knowledge base: once the file is stored on the agent, the agent's owner reads it through the agent itself (`files.py:109-113`), so withdrawing the knowledge base grant neither removes the item nor fails a later save. Removing the item from the agent or deleting the file does.
  - Control: none in the server or the interface. `docs/agent-platform-permissions.md` tells the operator.
  - Scope of the decision: `file` items on a published agent. Since task group 43 (#1116), `models.default_metadata` fills no `knowledge` into an agent entry, so no `file` item reaches an agent that way; LLM entries are still filled.
- **The dependents confirmation is advisory.** Anyone who may unpublish or delete may also confirm.
- **`name` is withheld for resources the caller does not own.** The dialog falls back to the name the agent's own `meta` carries, or to the id. Only the items of `meta.knowledge` carry a name; the editor and the list page pass those names to the flow.
- **Co-publish can stop half way.** A published dependency stays published when a later step fails; the state is consistent, only more public than before.
- **A writer who may not publish unpublishes by saving.** That is the inherited filter; the switch's note is the only warning.
- **Removed page functions have no replacement in the interface.** Import and export remain reachable through the API.
- **Two removed functions carried Open WebUI Community identifiers that `LICENSE` clause 4 protects.** The discovery block (group 15) and the share item of the entry menu (group 17). Owner decision of 2026-12-11: both go, on the basis of exception (i), a deployment of about 20 end users; the public fork is a risk the owner accepts. `docs/decisions/implemented/process/2026-12-11-agent-list-community-surfaces-removed.md`.
- **Dropping `hidden` on save is silent.** An administrator who hid an agent finds it visible after this change; unpublishing or disabling it is the replacement.
- **The renamed page is a fork-added file to the gates.** Groups 31 and 32 have to reach 80% coverage of an inherited page; group 33 may add cases, and stops and reports if a lint finding needs more than a local edit.
- **Parallel browser specs share one database.** Isolation rests on the run prefix; a spec that counts without searching by it will be flaky.
