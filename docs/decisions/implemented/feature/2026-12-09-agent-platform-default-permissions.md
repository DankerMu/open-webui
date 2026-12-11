---
id: 2026-12-09-agent-platform-default-permissions
title: Nine default permissions come from environment variables at an instance's first start, not from code defaults
kind: feature
status: implemented
date: 2026-12-09
supersedes: none
references: docs/plans/2026-12-08-agent-platform.md, webui-agent-platform-foundation, DankerMu/open-webui#1036, DankerMu/open-webui#1044
---

# Nine default permissions come from environment variables at an instance's first start, not from code defaults

## Problem

The agent platform (Plan 3, [智能体平台](../../../plans/2026-12-08-agent-platform.md), § Design 1) needs an ordinary employee to create agents, knowledge bases and Skills and to choose Public for them in the existing visibility dialog. The code defaults in `backend/open_webui/config.py` turn all of this off, so an ordinary user gets no Workspace entry, and the harness ran every check under those defaults. The dialog offers Public only when both the sharing and the public-sharing permission are on, so the three workspace-access permissions alone are not enough. The OpenSpec change is `webui-agent-platform-foundation`, task 7.1; its `design.md` § Owner decisions (rows "Permissions" and "Permissions, amended") and § Decisions → Permissions hold the detail.

## Decision

- The agent platform relies on nine default permissions being on for ordinary users:
  - `workspace.models`, `workspace.knowledge`, `workspace.skills` (`USER_PERMISSIONS_WORKSPACE_{MODELS,KNOWLEDGE,SKILLS}_ACCESS`);
  - `sharing.models`, `sharing.knowledge`, `sharing.skills` (`USER_PERMISSIONS_WORKSPACE_{MODELS,KNOWLEDGE,SKILLS}_ALLOW_SHARING`);
  - `sharing.public_models`, `sharing.public_knowledge`, `sharing.public_skills` (`USER_PERMISSIONS_WORKSPACE_{MODELS,KNOWLEDGE,SKILLS}_ALLOW_PUBLIC_SHARING`).
- `workspace.tools` and `workspace.prompts` stay off, and `access_grants.allow_users` and `access_grants.allow_groups` keep their code default, on.
- The code defaults in `config.py` stay off. The variables are set where an installation is started: `scripts/dev-env.sh` exports the nine as `true` for the harness, and the OCU deployment overlay `deploy/production-like-test/compose.webui.override.yml` sets them for the LAN stack (task 9.1, DankerMu/open-webui#1046, done in DankerMu/open-computer-use#308). `.env.example` lists them, commented out, so that copying it changes no installation.
- A stored default-permission record wins over the variables whenever persistent configuration is on, which is the default. Every start stores the record when it is missing (`main.py` → `seed_registered_defaults()` → `Config.seed_defaults`), from the variables at that start. The variables therefore decide the default permissions only at an instance's first start. Observed while implementing this task: `make db-reset` leaves no `user.permissions` row, and the first `make dev-bg` stores it; a start without the nine variables stored it with the nine off.
- An instance that has already started, the LAN instance included, needs a one-time save in the admin panel's default permissions. The operator document [智能体平台的员工权限](../../../agent-platform-permissions.md) (task 10.1, DankerMu/open-webui#1047) states the step and the check.
- Proof is `smoke/agent-platform-permissions.hurl` under `make smoke`. The seeded admin creates a role-`user` account under a generated address, which belongs to no group. That account reads `GET /api/v1/users/permissions`, and the file asserts the nine on, `workspace.tools` and `workspace.prompts` off and the two access-grants keys on. The admin then deletes the account. The file saves no default permissions, so it passes on a second run against the same database.

## Alternatives considered

- **Turn the nine on in the code defaults of `config.py`** (from `design.md` § Non-Goals and Plan 3 Ledger 23) — the owner chose deployment configuration over a code change, and `design.md` keeps a code default out until a second installation appears that does not go through the OCU overlay. Own reasoning: it would also not reach the LAN instance, whose stored record wins over any default.
- **Force a database write: an Alembic migration or a start-time write of the record** (from `design.md` § Non-Goals and § Owner decisions, rows "Permissions" and "Permissions, amended") — the owner kept "no database write" after the stored-record finding and made the one-time admin-UI save the required step on an instance that has already started. Own reasoning: a forced write would also overwrite default permissions an administrator saved on purpose.
- **Six permissions, without the three `sharing.*` keys** (Plan 3's earlier draft; Ledger 23 and `design.md` § Owner decisions, row "Permissions") — the visibility dialog then never offers Public, because it needs the sharing permission as well as the public-sharing one. Review found this and the owner raised the count to nine.

## Consequences

- A `.run/data` created before the nine exports keeps its record with the nine off. Such a database needs `make db-reset` once; CI starts from an empty database.
- Every ordinary harness user, including those the browser checks create through the API, now has the nine permissions. `make verify-ui` (baseline and OCU run) and `make smoke-proxy` stayed green under the new environment; `e2e/workspace-tabs.e2e.ts` still sees a role-`user` account refused `/workspace/prompts`.
- The sharing permissions also open per-person sharing of knowledge bases, and of agents and Skills until later work packages replace their dialogs. The owner accepted this side effect.
- The agent editor's dialog is not replaced: see [The agent editor keeps the access dialog for every caller](2026-12-11-agent-editor-keeps-access-dialog.md).
- The overlay also sets `BYPASS_MODEL_ACCESS_CONTROL: "true"`, so once the nine are on, an agent an employee leaves Private is still listed for and usable by every employee. The owner accepted this for WP1 on 2026-12-09, because production deploys only after all ten work packages; WP2 removes the bypass (DankerMu/open-webui#1059).
- The bypass is removed: see [Model access control is no longer bypassed](2026-12-10-model-access-without-bypass.md).
- `make smoke` proves the variable names reach an ordinary user's effective permissions on a stack whose database was created under them. It does not prove the state of an instance that has already started with a stored record, nor that a group permission is not masking a default that is still off.
