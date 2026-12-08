## ADDED Requirements

### Requirement: OCU orchestrator tests are order-independent and match the product

The tests in `test_docker_manager.py` that re-import `docker_manager` SHALL keep the fresh modules in `sys.modules` for the whole test body and restore `sys.modules` afterwards (original objects back, modules first imported meanwhile removed), and no test SHALL assert the pre-#205 `view` image shape.

#### Scenario: Speech test after the time zone reload cases

- **WHEN** `test_speech.py::test_tombstoned_chat_is_refused_and_nothing_is_written` runs after `TestDockerManagerEnvInjection`'s time zone cases in one process
- **THEN** it passes, and the full `tests/orchestrator/` run has no failures

#### Scenario: Module state after a re-import case

- **WHEN** a time zone case of `TestDockerManagerEnvInjection` runs with `mcp_tools` not yet imported
- **THEN** afterwards `LifecycleError` and `ChatDeleted` are the entry objects, `mcp_tools` is not in `sys.modules`, and a later `import mcp_tools` binds the entry `LifecycleError`
