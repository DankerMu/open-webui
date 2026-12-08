## 1. Fixture

- [x] 1.1 Proposal, tasks, spec.

## 2. Risk packs

- Concurrency / shared state: selected. `sys.modules` membership and class identity across tests in one process; evidence a-c.
- Others: not selected (tests only).

## 3. Evidence

`T` = `env -u ALL_PROXY -u HTTP_PROXY -u HTTPS_PROXY -u all_proxy -u http_proxy -u https_proxy OCU_INTERNAL_TOKEN=test-token MCP_API_KEY=test-key uv run --no-project --with pytest --with pyyaml --with pytest-randomly --with-requirements computer-use-server/requirements.txt -- python -m pytest --import-mode=importlib -p no:cacheprovider`, from the OCU root.

- a. Red first, the issue's orders (`-p no:randomly`): `T -p no:randomly tests/orchestrator/test_passthrough_isolation.py tests/orchestrator/test_speech.py` and `T -p no:randomly tests/orchestrator/test_runtime_cli_endpoint.py tests/orchestrator/test_speech.py` → today 1 failed each; after 0 failed.
- b. Guard test red today (names every `importlib.reload` site in the listed files), its synthetic cases green; green after. Identity hook: two mutations (a reverted `docker_manager` reload; a reverted `mcp_tools` or `office.store` reload) each fail naming the test module; passes after. Per-site absent-stays-absent regression tests red against the old helpers, green after.
- c. `T -p randomly --randomly-seed=<n> tests/orchestrator/` for n = 1..5: report counts; no `LifecycleError`/`ChatDeleted` identity failure. Any other order-dependent failure found is reported with its seed and test id (out of scope unless caused by a listed site).
- d. `T -p no:randomly tests/orchestrator/` (default order) and the CI form (`build.yml:251`, default import mode): 0 failed.
- e. The deleted workarounds (`_bind_outputs_broker`, the `LifecycleError` rebinding lines in `test_lifecycle.py`, the `office.*` rebinding sites) are gone and `test_lifecycle.py`, `test_office_publish_recovery.py` pass in default order and under the 5 seeds.

## 4. Implement

- [ ] 4.1 Re-import through `isolated_modules` at every listed site; guard test; identity hook; delete workarounds (#730).
