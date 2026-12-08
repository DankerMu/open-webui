## ADDED Requirements

### Requirement: Orchestrator tests do not leak re-imported server modules

No test under `tests/orchestrator/` SHALL call `importlib.reload`, or pop a server module without restoring it. Tests that need a freshly imported server module SHALL import it inside `isolated_modules`, held open while the fresh module is used, so that after each test module every server module present on entry, and the classes and functions it defines, are the objects present on entry, and `LifecycleError` is the same class in `docker_manager`, `mcp_tools` and `app`.

#### Scenario: Speech test after a reloading module

- **WHEN** `test_passthrough_isolation.py` or `test_runtime_cli_endpoint.py` runs before `test_speech.py` in one process
- **THEN** `test_tombstoned_chat_is_refused_and_nothing_is_written` passes

#### Scenario: A new bare reload

- **WHEN** a test file adds `importlib.reload(docker_manager)`
- **THEN** the guard test fails naming the file and line

#### Scenario: An aliased reload

- **WHEN** a test file adds `from importlib import reload as r` and calls `r(mcp_tools)`
- **THEN** the guard test fails naming the file and line, while `container.reload()` is not flagged
