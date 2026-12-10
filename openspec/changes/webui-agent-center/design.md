# Design

## Context

Source: Plan 3 (`docs/plans/2026-12-08-agent-platform.md`) § Design 0 to 2, § 会碰到的超限文件 and row WP2 of § 工作包与依赖; issue (#1059); the owner's decisions of 2026-12-09 under Decisions.

Facts read from the code at `5f3ba617cd`:

- **Published.** A resource is public when its grants hold `user:*:read` (`backend/open_webui/models/access_grants.py:191-201`). The visibility dialog writes exactly that grant for Public and removes every `user:*` and `anyone:*` grant for Private (`src/lib/components/workspace/common/AccessControl.svelte:223-245`).
- **Write paths of a model row.** `backend/open_webui/routers/models.py` (988 lines, may not grow) writes grants in six places: create (`:309`), import update (`:482`, only when the payload carries grants), import insert (`:526`), update (`:832`), access update (`:912`), and the administrator-only `POST /sync` (`:560-576`), which hands rows and grants to `Models.sync_models` without any filter and has no caller in the frontend. The first five each call `filter_allowed_access_grants(..., 'sharing.public_models')` over seven lines. Delete is `:939-978`.
- **Import errors.** The import body runs inside `try ... except Exception`, which turns any exception, an `HTTPException` included, into a 500 (`:388`, `:551-553`). Import needs `workspace.models_import` or the administrator role.
- **List data.** `GET /api/v1/models/list` returns custom models only (`Model.base_model_id != None`), filtered by read access, 30 per page, each with `user` (the author), `access_grants` and `write_access` (`models/models.py:153-158`, `:345-400`; `routers/models.py:131-211`). `view_option=created` keeps the caller's own rows. No new endpoint is needed for the cards; this closes the first item Plan 3 § Assumptions left for the fixture stage.
- **Access without the bypass.** `get_filtered_models` lists an entry to an ordinary user only when the user owns its row or holds a read grant; an entry without a row is listed to administrators only (`utils/models.py:499-552`). `check_model_access` applies the same rule to a chat request and then walks the `base_model_id` chain: a hop without a row is administrator-only (`utils/access_control/__init__.py:301-341`). `BYPASS_MODEL_ACCESS_CONTROL` defaults to off (`env.py:817`); the harness does not set it; only the `[ocu]` overlay does, and `tests/deploy/test_overlay_structure.py:329` asserts it.
- **LLM rows.** An administrator can make an LLM public in the admin settings page, which creates the row when it is missing (`routers/models.py:872-896`, `src/lib/components/admin/Settings/Models.svelte:550-584`).
- **Hidden.** `meta.hidden` is read in about ten frontend places (selector, `@` mention, default model, notes, automations), all from the `/api/models` entries, for agents and LLMs alike. The backend never reads it. An agent's entry is built from its row in one place (`utils/models.py:224-245`). The only control that sets it for an agent is on the list page.
- **Knowledge items.** `meta.knowledge` holds items of type `collection` (a knowledge base), `file`, `note`, `chat` or `folder` (`workspace/Models/Knowledge.svelte:245-251`). File items are already checked against the saver's access (`routers/models.py:95-118`).
- **Editor reuse.** `ModelEditor.svelte` (1074 lines, may not grow) serves the two Workspace route pages with `preset` true and the administrator's LLM settings page with `preset={false}` (`admin/Settings/Models.svelte:1241-1244`). Its bindings block is `:917-969`. The access dialog opens from an `AccessButton` beside the name (`:686-690`).
- **Errors in the client.** The model API clients throw the parsed error body, so a structured `detail` reaches the caller (`src/lib/apis/models/index.ts:307-320`).
- **List page.** `workspace/Models.svelte` is 940 lines; `Models/ModelMenu.svelte` is 207. The chat selector's entry menu already offers pin and copy link (`chat/ModelSelector/ModelItemMenu.svelte:125-145`).
- **Diff gate.** CI counts added and removed lines together against 400 (`.github/workflows/ci.yml:290-291`), excluding lockfiles, snapshots, `src/lib/i18n/` and `openspec/changes/`. `knip` fails an export nobody imports.
- **Browser runs.** The baseline walk collects every `e2e/*.e2e.ts` that is not `ocu-*` (`playwright.config.ts:7-10`) and has no LLM; it can still create model rows through the API. `e2e/workspace-tabs.e2e.ts` already creates an ordinary user and signs in as it.

## Goals / Non-Goals

**Goals:**

- The seven capabilities of `proposal.md`, each provable on its own.
- `routers/models.py`, `workspace/Models.svelte` and `ModelEditor.svelte` end at or below their baseline line counts.
- Every pull request stays within the diff gate without a label, by changing the list page in place instead of replacing it.

**Non-Goals:**

- A reverse check when a native Skill, an uploaded Skill, a knowledge base or an LLM is unpublished or deleted. The agent that depends on it is refused at its next save. Revive when someone reports that another person's unpublish broke their agent; the uploaded-Skill case is looked at again in WP3.
- Clone, import, export, tag filter, column sort, bulk actions, community sharing on the page. The endpoints stay. Revive when someone asks for one of them.
- Migrating or listing existing published agents that violate the rules. They keep working and are refused at their next save.
- Rejecting a team as a member of a team. WP6 validates the member list; here a member only has to be a published agent other than the team itself.
- The `knowledgeMode` key. Until WP4 delivers the run-time resolution, every knowledge base of a published agent must be public, whatever the key says.
- Binding uploaded Skills in the editor (WP3), the member editor (WP8), the preparation dialog and the "needs preparation" mark (WP4).
- Changing how the frontend filters by `meta.hidden`, or the LLM hide control of the administrator.
- Automating the public grant of LLM rows. The owner chose a manual step.
- The other places that show the shared `Models` / `Model` wording outside the agent editor and the agent center.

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
| Reverse check                                      | Members only. Unpublishing or deleting an agent that a published team lists answers with the teams; anyone who may do the action may confirm and continue. |
| Existing violators                                 | No migration. Refused at the next save, with the list of what is missing.                                                                                  |
| Hidden                                             | An agent has no hidden state. The server does not send the key for agents and drops it on save. LLMs keep theirs.                                          |

### Publish rules

- New module `backend/open_webui/utils/agent_publish.py`. `routers/models.py` calls it once at each write site in place of the seven-line grant filter, so the file shrinks.
- The module first applies the existing grant filter (`sharing.public_models`), unchanged. An agent is a row whose `base_model_id` is set. The rules run when the filtered grants of an agent hold `user:*:read`, for every caller, administrators included. A row without `base_model_id` (an LLM) is never checked.
- The five checks, each on the values the write will store:
  - **LLM chain.** Every hop of the `base_model_id` chain has a row with `user:*:read`.
  - **Members.** When `meta.team.members` is a list, every entry names an existing agent with `user:*:read`, and none is the agent itself. Any other shape of `team` is no member list, the rule `modelKind` already uses.
  - **Native Skills.** Every id in `meta.skillIds` names a `skill` row with `user:*:read`.
  - **Uploaded Skills.** Every name in `meta.ocuSkills` names an `ocu_skill` row with `user:*:read`.
  - **Knowledge bases.** Every item of `meta.knowledge` whose `type` is `collection` names a knowledge row with `user:*:read`. Items of another type are not checked. `meta.knowledgeMode` is not read.
- Refusal: status 400, `detail` an object with `code: "agent_publish_blocked"`, a `message`, and `missing`: one entry per failed dependency with `agent_id`, `kind` (`llm`, `agent`, `skill`, `uploaded_skill`, `knowledge`), `id`, `reason` (`unpublished`, `not_found`, `self`), `owned` (the caller owns it) and `name`, which is given only when `owned` is true so that the response does not reveal the name of someone else's private resource. Nothing is written.
- Single-row paths (create, update, access update) check the one row.
- Import validates every agent it would leave published before it writes anything, including an update whose payload carries no grants and therefore keeps the stored ones. The refusal is raised as 400 and is not swallowed into the existing 500.
- Sync validates every agent of the payload that would be published before it writes anything.
- Groups 1 to 4 add the checks in four steps (LLM chain, members, Skills, knowledge bases). Each step is mergeable: the rule only gets stricter.

Alternative rejected: only the kinds the WP2 interface can set. The other `meta` keys are writable through the API today, and each later package would reopen this module.

### Member dependents

- The same module answers the reverse question for one case: which published teams list this agent.
- Paths: update and access update, when the stored grants hold `user:*:read` and the new ones do not; delete. Import, sync and delete-all are bulk paths and are not checked.
- Refusal: status 409, `detail` an object with `code: "agent_has_dependents"`, a `message`, and `dependents` (`id`, `name` of each team). The same request with the query parameter `confirm_dependents=true` proceeds. The existing permission checks run first and are unchanged.
- The lookup reads the agent rows and filters in Python; the table is small.

### No hidden agents

- The publish module drops `meta.hidden` from every agent it lets through, on all write paths.
- `utils/models.py` drops the key where it builds an agent's entry for the model list, so a row hidden before this change is visible at once and none of the frontend filters changes.
- The agent center does not read the key.

### Access without the bypass (#1059)

- `[ocu]` the overlay loses the variable and its comment; the structure test asserts its absence.
- A backend test pins the inherited behaviour the removal relies on, at `get_filtered_models` and `check_model_access`, for an owner, another employee and an administrator against: a private agent, a published agent, an agent granted to the employee, an LLM with a public row, an LLM with a private row, an LLM without a row, and a published agent on a non-public LLM (listed, not usable: the case the LLM rule prevents from now on). It asserts that the variable is unset in the test process. It changes no production code.
- `docs/agent-platform-permissions.md`: the section on the bypass is replaced by the manual step (make each LLM public in the admin panel, again for every LLM added later), what happens when one is missed, and the check with an ordinary user in no group.

### Agent center

- The list page changes in place. Two groups remove features (toolbar level, then entry level, deleting `ModelMenu.svelte`), each within the diff gate. API clients in `src/lib/apis/models/index.ts` that lose their last caller are deleted in the same group.
- The file keeps its name. The address stays `/workspace/models` and the directory `workspace/Models/` keeps the editor, so the name still matches its surroundings; a rename would put the diff gate and the coverage scope at the mercy of git's rename detection for no behaviour.
- New `workspace/Models/AgentCard.svelte` replaces the row markup. It shows the avatar, name, description, author, the kind badge from `modelKind` (called with `{ preset: true, info: row }`), for a team up to five member avatars and a count of the rest, an 未发布 mark when the grants lack `user:*:read`, and a 已禁用 mark (the existing key `Disabled`) when the agent is inactive.
- Actions: 召唤 for everyone, not offered on an inactive agent, goes to `/?models=<id>` with the id URL-encoded; 编辑, 删除 and the enable switch for a caller with `write_access`. Clicking the card body does nothing.
- 全部 sends no `view_option`; 我的 sends `created`. Search and pagination keep their current behaviour.

Alternative rejected: build a new page beside the old one and swap. `knip` refuses components without a caller, `AGENTS.md` § Code Canonicality forbids a parallel page, and deleting 940 lines in one pull request breaks the diff gate.

### Publish controls

- New module `src/lib/utils/agent-publish.ts`: `isPublished(grants)`, `setPublished(grants, on)` (on adds `user:*:read`; off removes every `user:*` and `anyone:*` grant, as the visibility dialog does; named grants are kept), and readers for the two refusal bodies.
- Editor, agent mode only: a 发布 switch beside the name. An employee no longer gets the `AccessButton`; an administrator gets both. The switch is offered when the caller has `sharing.models` and `sharing.public_models`, or is an administrator, or the agent is already published.
- To make room, the bindings block of `ModelEditor.svelte` moves to `Models/AgentBindings.svelte` first, as a behaviour-preserving extraction.
- New `Models/PublishBlockedDialog.svelte` opens on `agent_publish_blocked`. It lists the entries by kind. Entries with `owned` true, reason `unpublished` and kind `knowledge` or `skill` have a checkbox. 一并发布 reads each selected resource's grants, adds `user:*:read` through its existing access-update endpoint, and repeats the original request. On any failure it stops, shows the error, and what was already published stays published; the next refusal shows what remains. The editor owns the dialog; the two route pages pass the refusal through instead of showing a toast.
- `agent_has_dependents` opens the existing `ConfirmDialog` with the team names; confirming repeats the request with `confirm_dependents=true`. The clients `updateModelById`, `updateModelAccessGrants` and `deleteModelById` gain that optional argument.
- Cards of agents the caller may edit carry the same switch, which calls access update and uses the same two dialogs; delete on a card uses the dependents confirmation.

### Editor wording

- Only strings rendered when `preset` is true change, through new keys; the `preset={false}` rendering keeps today's keys. In the zh-CN locale the agent editor and the toasts of its two route pages show 模型 only inside 大模型.
- Keys are added by the group whose code first uses them (`npm run i18n:parse` deletes unused keys), with their zh-CN values: `Agent Center` 智能体中心, `Summon` 召唤, `Publish` 发布, `Unpublished` 未发布, `Mine` 我的, and the editor keys of group 24.

### Sketch seams under test

- **The publish module's functions, called with rows in the harness database** — the rule matrix and the dependents lookup, without building requests.
- **The model routes through `TestClient`** — the only way to show that each write path calls the module, that a refusal writes nothing, and that the existing 401/403 answers are unchanged.
- **`make smoke` over HTTP as an ordinary user** — the refusal bodies as a client receives them.
- **`get_filtered_models` and `check_model_access`** — the two places the bypass switched off.
- **The function in `utils/models.py` that builds agent entries** — where the hidden key is dropped.
- **`agent-publish.ts` exports** — grant arithmetic and refusal parsing as pure functions.
- **`AgentCard`, `AgentBindings` and `PublishBlockedDialog` rendered with props** — markup and callbacks, without the page.
- **The browser, baseline walk** — one spec for the center and one for the publish flow; rows are created through the API, so no LLM is needed.
- **The browser, OCU run** — one spec for the wording, because the administrator's LLM settings page needs an LLM to open its editor.
- **The overlay file as its structure test parses it** — the existing seam in the OCU repository.

## Open Questions

None. Of the five items Plan 3 § Assumptions leaves for the fixture stage, the first (author data in the model list) concerns WP2 and is closed under Context.

## Not yet specified

- Whether the center needs grouping, tags or sorting once many agents are published.
- What the center shows for an agent whose owner was deleted, beyond the existing "Deleted User" text.
- Whether a published agent should be re-validated when one of its dependencies changes, instead of at its next save.

## Risks / Trade-offs

- **An existing published agent can become unsaveable until its dependencies are published.** The refusal names them, and the dialog publishes the caller's own.
- **A missed LLM is invisible to employees.** The manual step has no guard; the document's check is the control. Agents on that LLM cannot be published, which makes the omission visible to whoever tries.
- **The reverse check covers members only.** Unpublishing a Skill or a knowledge base silently weakens the agents that use it until their next save.
- **The dependents confirmation is advisory.** Anyone who may unpublish or delete may also confirm.
- **`name` is withheld for resources the caller does not own.** The dialog falls back to the name the agent's own `meta` carries, or to the id.
- **Co-publish can stop half way.** A published dependency stays published when the retry fails; the state is consistent, only more public than before.
- **Removed page functions have no replacement in the interface.** Import and export remain reachable through the API.
- **Dropping `hidden` on save is silent.** An administrator who hid an agent finds it visible after this change; unpublishing or disabling it is the replacement.
- **`workspace/Models.svelte` keeps a name from before the renaming.** It holds the agent center; the page title and the tab say so.
