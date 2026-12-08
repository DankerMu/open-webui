## 1. Fixture

- [x] 1.1 Proposal, tasks, spec.

## 2. Risk packs

- Concurrency / shared state: selected. `sys.modules` membership and class identity across tests in one process; evidence a (regression test) and b.
- Others: not selected (tests only).

## 3. Evidence

`T` = `env -u ALL_PROXY -u HTTP_PROXY -u HTTPS_PROXY -u all_proxy -u http_proxy -u https_proxy OCU_INTERNAL_TOKEN=test-token MCP_API_KEY=test-key uv run --no-project --with pytest --with pyyaml --with pytest-randomly --with-requirements computer-use-server/requirements.txt -- python -m pytest --import-mode=importlib -p no:cacheprovider` (env names as in `.github/workflows/build.yml:240-244`), run from the OCU root.

- a. #719, red first:
  - `T -p no:randomly "tests/orchestrator/test_docker_manager.py::TestDockerManagerEnvInjection::test_unset_or_empty_server_time_zone_adds_nothing" "tests/orchestrator/test_speech.py::test_tombstoned_chat_is_refused_and_nothing_is_written"` → today 1 failed; after 2 passed.
  - `T -p no:randomly tests/orchestrator/test_docker_manager.py tests/orchestrator/test_speech.py` → today 1 failed; after 0 failed.
  - Regression tests in `test_docker_manager.py`, in the style of #507's `tests/test_file_route_module_ownership.py` (`964742a`), one per reload site: run one case through `unittest.TestCase.run` and assert outside it.
    - Site `:166-180`: `TestDockerManagerEnvInjection::test_unset_or_empty_server_time_zone_adds_nothing` (it reaches `_create_container` → `mcp_resources` → `mcp_tools`), with `mcp_tools` and `outputs_broker` removed from `sys.modules` first. Afterwards: `docker_manager.LifecycleError` and `ChatDeleted` are the entry objects; `mcp_tools` and `outputs_broker` are not in `sys.modules`; then `import mcp_tools` and assert `mcp_tools.LifecycleError is docker_manager.LifecycleError`.
    - Sites `:396-400` and `:443-448`: one case of each class; afterwards `LifecycleError` and `ChatDeleted` are the entry objects.
    - Red today on the class-identity and membership assertions (`sys.modules["docker_manager"] is entry` passes today, since `importlib.reload` keeps the module object, so it is not the red signal). Green after.
    - The regression tests restore their own entry snapshot of `sys.modules` afterwards (the `_isolate_ambient_modules` pattern, `tests/test_file_route_module_ownership.py:72-87`), so they do not become another leaking site.
- b. `T -p randomly --randomly-seed=<n> tests/orchestrator/test_docker_manager.py tests/orchestrator/test_speech.py` for n = 1, 2, 3, 4, 5: 0 failed each (required).
- c. #723: the 4 cases red today, deleted after. Mutation in a throwaway `git worktree` of the OCU checkout (removed afterwards; `git -C <ocu> diff --stat` clean): make `view` return the old dict shape → `test_mcp_tools.py::TestViewOverMcp::test_png_returns_path_text_and_jpeg_image_block` fails.
- d. `T tests/orchestrator/` (default order): 0 failed (today 4 failed, all #723). Report counts.

## 4. Implement

- [ ] 4.1 Delete the stale view tests; re-import through `isolated_modules` at the three reload sites (#723, #719).
- [ ] 4.2 Follow-up issue for the other reload sites (orchestrator, issue-scribe).
