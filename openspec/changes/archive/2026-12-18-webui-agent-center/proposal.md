# Proposal

## Why

Plan 3 (`docs/plans/2026-12-08-agent-platform.md`) work package 2 turns the custom-model list of the Workspace into the agent center and gives "publish" a meaning. After WP1 an employee can create an agent and choose Public, but nothing checks that a published agent's Skills, knowledge bases, members and LLM are usable by the people who summon it. The list page is still the upstream model table. The deployment overlay still bypasses model access control, so a private agent is visible to and usable by every employee (#1059).

## What Changes

- **Publish rules.** Every write that leaves an agent published (a `user:*:read` grant) is refused with 400 unless its native Skills, uploaded Skills, members, knowledge bases and LLM chain are readable by everyone. The response lists what is missing. The rules bind administrators and cover create, update, access update, import and sync.
- **Member dependents.** Unpublishing or deleting a published agent that a published team lists as a member answers 409 with the teams; the same request with a confirmation goes through.
- **No hidden agents.** An agent has no hidden state: the server drops `meta.hidden` when an agent is saved and does not send it for agents. LLMs keep theirs.
- **Access bypass removed (#1059).** `[ocu]` the deployment overlay no longer sets `BYPASS_MODEL_ACCESS_CONTROL`. An administrator makes each LLM public by hand; the operator document states the step and the check. A backend test pins who can list and use a private agent, a published agent and an LLM.
- **Agent center.** `/workspace/models` becomes a card page with the tabs 全部 and 我的, search, pagination, summon, edit, delete, enable and publish. **BREAKING** for the page: clone, import, export, tag filter, column sort, bulk enable/disable/show/hide, hide, pin, copy link, share to the community and the community link are removed from it. The backend endpoints stay.
- **Publish controls.** The agent editor and the cards of one's own agents carry a publish switch. Every caller keeps the access dialog beside the switch (owner decision of 2026-12-11: an employee must be able to revoke or narrow the named shares of their own agents). A refused publish opens a dialog that lists the unpublished dependencies and can publish the caller's own knowledge bases and native Skills in the same step.
- **Editor wording.** The agent editor says 智能体 and 大模型. The administrator's LLM settings page, which reuses the editor component, keeps its wording.

No migration, no new endpoint, no dependency change. Binding uploaded Skills in the editor (WP3), the knowledge mode and the preparation dialog (WP4), and the member editor (WP8) are later work packages.

## Capabilities

### New Capabilities

- `webui-agent-publish-rules`: what "published" means, the five dependency rules, the write paths they guard, and the refusal contract.
- `webui-agent-member-dependents`: the warning and confirmation when a member of a published team is unpublished or deleted.
- `webui-agent-visibility`: who can list and use a private agent, a published agent and an LLM without the access bypass; agents have no hidden state; what the deployment and the operator document must say.
- `webui-agent-center`: the content and actions of the agent center page.
- `webui-agent-publish-controls`: the publish switch in the editor and on cards, the dependency dialog with co-publish, and the dependents confirmation.
- `webui-agent-editor-wording`: the wording of the agent editor, and the unchanged LLM settings page.

### Modified Capabilities

- `webui-workspace-tabs`: the agents tab opens the agent center instead of the custom-model list page.
- `webui-selector-kinds`: two scenarios about hidden entries no longer presuppose a hidden agent or team.
- `ocu-harness-computer-use-tool`: a provider model is visible to ordinary users once an administrator has made it public, not without per-model rows.
- `harness-environment`: the harness's embedding endpoint is a closed loopback port, so that a knowledge base created by a check sends nothing to an outside host.

## Impact

- **Backend**: new `backend/open_webui/utils/agent_publish.py`; `backend/open_webui/routers/models.py` (988 lines, may not grow; five multi-line grant-filter calls become one call each, plus the sync and delete call sites); `backend/open_webui/utils/models.py` (one place that builds an agent's list entry).
- **Frontend**: `src/lib/components/workspace/Models.svelte` (940 lines, shrinks, becomes the agent center and is renamed `AgentCenter.svelte` last), `workspace/Models/ModelMenu.svelte` (deleted), `workspace/Models/ModelEditor.svelte` (1074 lines, may not grow; the bindings block moves to a new component), new `AgentCard.svelte`, `AgentBindings.svelte`, `AgentPublishFlow.svelte`, `PublishSwitch.svelte`, `PublishBlockedDialog.svelte`, `Models/DefaultFiltersSelector.svelte`, one line each in `admin/Settings/Models.svelte` and `chat/ModelSelector/Selector.svelte`, new `src/lib/utils/agent-publish.ts`, the two route pages under `src/routes/(app)/workspace/models/`, `src/lib/apis/models/index.ts` (clients that lose their last caller are deleted), `src/lib/i18n/` (regenerated).
- **Harness**: a new file under `smoke/`; new browser specs `e2e/agent-center.e2e.ts`, `e2e/agent-publish.e2e.ts`, `e2e/ocu-agent-editor-bindings.e2e.ts`, `e2e/ocu-agent-editor-wording.e2e.ts` and the shared `e2e/agent-fixtures.ts`; `e2e/workspace-tabs.e2e.ts`; `playwright.ocu.config.ts` and `scripts/verify-ui-ocu.py` (spec registration).
- **OCU repository** (`[ocu]`): `deploy/production-like-test/compose.webui.override.yml`, `tests/deploy/test_overlay_structure.py`, `docs/INSTALL.md` and `deploy/production-like-test/NETWORK-HARDENING.md`.
- **Docs**: `docs/agent-platform-permissions.md`, `AGENTS.md` (Critical Paths, Verification Matrix), `docs/agents/verification-matrix.md`, decision records under `docs/decisions/`, and Plan 3 itself (new Ledger entries and the rows this change corrects), which this change's own PR edits.
- **Source of truth**: Plan 3 § Design 0 to 2, § 会碰到的超限文件, § 工作包与依赖 (row WP2), issue (#1059), and the owner's decisions of 2026-12-09 recorded in `design.md`.

## Triage

One change, one epic and one sub-issue per task group of `tasks.md`. Each group's fixture level, risk packs and evidence floor are in `tasks.md` under that group.

```text
Issue type: feature (groups 1-9, 12, 15-18, 20-30), refactor (19, 33), test (10, 11, 14, 31, 32), docs (13)
Fixture level: per group in tasks.md
Blast radius: every write of a model row (publish rules), every employee's model list (bypass removal), the agents tab of the Workspace
Selected risk packs: per group in tasks.md
Evidence floor: the "Verify with" commands of each group, plus its browser spec where the group changes what the user sees
```
