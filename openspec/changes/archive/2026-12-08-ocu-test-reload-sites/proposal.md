## Why

#730 (OCU `main` 2afb6bd): ten orchestrator test files re-execute server modules with `importlib.reload` and never restore them. `docker_manager` gets a new `LifecycleError`/`ChatDeleted` while modules imported earlier keep the old class (`mcp_tools.py:173`, caught at `:898`), so tests depend on order. Reproduced by the issue: `test_speech.py::test_tombstoned_chat_is_refused_and_nothing_is_written` fails every time after `test_passthrough_isolation.py` or `test_runtime_cli_endpoint.py`, and passes only when `test_single_user_mode.py` happens to run in between. PR #213 fixed the same defect in `test_docker_manager.py` with #507's `isolated_modules` (`tests/file_route_module_ownership.py`).

Sites: `test_outputs_broker.py:48-51`, `_office_store.py:227-230`, `test_passthrough_isolation.py:190`, `test_runtime_cli_endpoint.py:51-58`, `test_subagent_gateway.py:129,267`, `test_sub_agent_dispatch.py:104`, `test_single_user_mode.py:41-199`, `test_mcp_resources.py:41-45`, `test_lifecycle.py:62` (`_bind_outputs_broker`, imported by `test_office_publish_recovery.py:22`), `test_office_publish_recovery.py:36`. Same defect, beyond the issue's ten files (scope extended on purpose, same class): `test_office_publish.py:33-36` (autouse `_reload_publish`, five `office.*`, imported by name in `test_office_publish_fence.py:24` and `test_office_publish_recovery.py:24`), `test_office_lookup_admission.py:26-29`, `test_lifecycle_lock.py:35` (these exist only to rebind after `_office_store.world` reloads `office.store`), and `test_subagent_claude_compat.py:162-163,248-249,307-308` (`sys.modules.pop` of `cli_runtime`/`docker_manager`/`outputs_broker`, never restored). Workarounds that exist only because of this: `test_lifecycle.py:294-321` (rebinds `app.LifecycleError`), the comment at `test_sandbox_addressing.py:154`.

## What Changes

- Every listed site stops calling `importlib.reload` (or popping without restore). It re-imports inside `isolated_modules(...)`, held open for exactly the scope that uses the fresh modules: test body (`self.enterContext`), class (`cls.enterClassContext`), or a pytest fixture's `yield`. Per-site scope and set are in `design.md`. The `office.*` rebinding sites (two autouse fixtures, the reload in `test_lifecycle_lock.py`, the loop in `test_office_publish_recovery.py`) are deleted once `_office_store.world` isolates fully.
- Default isolated set at a site: the full `_SERVER_MODULES` + `_SERVER_PREFIXES` minus justified exclusions (`context_vars`, bound at test-module top level). A narrower set is allowed only where design.md says why (`test_lifecycle.py`'s `app_module` keeps `docker_manager` shared with the same file's `world`).
- One helper only: `isolated_modules` (extend in place if needed). Deleted workarounds: `_bind_outputs_broker`; in `test_lifecycle.py` only the `LifecycleError` rebinding (comment part of `:294-299`, the `saved` entry `:316`, the assignment `:323`, its check `:343`) — the FastMCP single-use re-import of `app`/`mcp_tools`/`mcp_resources` and the startup stubs stay, and its hand-written pop/restore (`:304-310`, `:344-348`) becomes `isolated_modules({app, mcp_tools, file_response}, ("mcp_resources",))`. The `test_sandbox_addressing.py:154` comment is updated to match.
- Guard test `tests/orchestrator/test_no_bare_reload.py`: an AST scan of `tests/orchestrator/**/*.py` and `tests/file_route_module_ownership.py` that flags every call resolving through import bindings to `importlib.reload` (`import importlib [as m]` → `m.reload(...)`; `from importlib import reload [as r]` → `r(...)`), whatever the argument; no allowlist. It does not flag other `reload` names (`container.reload()`, a local `def reload():`). It ships with synthetic-source cases for both.
- Identity hook: a module-scoped autouse fixture in `tests/orchestrator/conftest.py` that tracks `_SERVER_MODULES` + `_SERVER_PREFIXES` and asserts at each test module's teardown (i) every tracked module present on entry is the same object, and the classes and functions it defines (`__module__ == name`) are the same objects; (ii) cross-module identity holds at exit: `sys.modules["mcp_tools"].LifecycleError`, `app.LifecycleError` and `outputs_broker.docker_manager` (when present) match the current `docker_manager`. It does not assert "absent on entry → absent on exit" (lazy first imports inside tests, e.g. `test_speech.py:89-91`, are legitimate). Per-site "absent stays absent" checks are regression tests in the #213 style (`TestFreshImportRestoresModules`) for the listed files.
- Test-only; no product code; no assertion is relaxed.

## Triage

```text
Issue type: test
Fixture level: standard
Upstream suggested level: absent
Blast radius: test results only (OCU tests/orchestrator)
Selected risk packs: Concurrency / shared state (process-level module state across tests)
Evidence floor: the issue's two failing orders red then green; guard test red then green; identity check per module; 5 pytest-randomly seeds over tests/orchestrator; full default-order run
```

## Capabilities

### New Capabilities

- `ocu-test-reload-sites`

## Impact

OCU tests only: the ten listed files, `test_office_publish.py`, `test_office_publish_fence.py`, `test_office_lookup_admission.py`, `test_lifecycle_lock.py`, `test_subagent_claude_compat.py`, `tests/orchestrator/test_sandbox_addressing.py` (comment), `tests/orchestrator/conftest.py` (identity hook), new `tests/orchestrator/test_no_bare_reload.py`, possibly `tests/file_route_module_ownership.py` (in-place extension), `tests/README.md` (owners list), `CHANGELOG.md` `main` Unreleased.
