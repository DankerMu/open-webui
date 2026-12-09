---
id: 2026-12-09-router-registry
title: Routers are registered by register_routers in routers/registry.py, not in main.py
kind: architecture
status: implemented
date: 2026-12-09
supersedes: none
references: docs/plans/2026-12-08-agent-platform.md, webui-agent-platform-foundation, DankerMu/open-webui#1036, DankerMu/open-webui#1042, DankerMu/open-webui#1043
---

# Routers are registered by register_routers in routers/registry.py, not in main.py

## Problem

`backend/open_webui/main.py` registered 33 routers in one block of 44 lines, two of them under a start-time flag: the analytics router under `ENABLE_ADMIN_ANALYTICS` and the SCIM router under `ENABLE_SCIM`. The file stood at 3043 lines, its count at the baseline revision, and the per-file ratchet of `make lint-scoped` fails a file over 800 lines that gains a line. Plan 3 ([智能体平台](../../../plans/2026-12-08-agent-platform.md), § 会碰到的超限文件, row `main.py`) registers four new routers and makes several other small changes in `main.py`; none of them fits in a file with no spare line. The OpenSpec change is `webui-agent-platform-foundation`, task 6.2; its `design.md` § Decisions → Router registry holds the detail.

## Decision

- `backend/open_webui/routers/registry.py` exports `register_routers(app)`. Its body is the old block, line for line: the 33 registrations in their old order, with the same prefixes and tags.
- The two flags are read in `registry.py` as module globals, imported from where `main.py` imports them: `ENABLE_ADMIN_ANALYTICS` from `open_webui.config`, `ENABLE_SCIM` from `open_webui.env`. A test patches the names the function reads.
- `main.py` calls `register_routers(app)` once, at the place of the old block: after `app.mount('/ws', socket_app)` and before `get_models`, the first route `main.py` defines itself. `main.py` holds no `include_router` call.
- The router imports that only the block used moved with it. `main.py` keeps `openai` and `ocu_workspaces`, which it still uses elsewhere, and `ENABLE_SCIM` and `ENABLE_ADMIN_ANALYTICS`, which it still reads for `app.state` and the config response. The file is 2967 lines, 76 below the baseline.
- A new router is registered in `register_routers`, not in `main.py`.

The route table is the oracle. `test/routers/test_route_table.py` (task 6.1) lists path, methods, name and tags of every route in registration order and compares the list with `test/routers/__snapshots__/routes.json`; the snapshot did not change in the move. `test/routers/test_registry.py` calls `register_routers` on a fresh `FastAPI()` with each flag patched on and off, because the snapshot only sees the default configuration, where admin analytics is on and SCIM is off.

## Alternatives considered

- **Mount the new routers under an existing router**, as `ocu_skills` is mounted under `ocu_workspaces` (from `design.md`) — Plan 3 adds four unrelated routers and none has a natural parent. `main.py` would still have no spare line for the other in-place changes Plan 3 lists for it.
- **Keep the registrations in `main.py`** (from Plan 3's oversized-file row and the line ratchet, not named in `design.md`) — every new router adds a line to a file over the 800-line limit, which `make lint-scoped` fails. Freeing lines elsewhere in `main.py` for each change would touch unrelated code every time.

## Consequences

- Registration order now lives in `registry.py`. A router that must match before another is placed by its position in `register_routers`; the route snapshot shows any change of order as a diff.
- `main.py` imports `openai` and `ocu_workspaces` before the other router modules, which `registry.py` imports during the import of `main.py`. The routers do not import `main`, so the order of module loading does not change behaviour; `make smoke` and the backend suite cover it.
- A flag read by `register_routers` is still read once at import, by value. Changing it at runtime has no effect, as before the move.
