## Why

Two OCU test defects (OCU `main` ad207a1):

- #723: `tests/orchestrator/test_view_image.py::TestViewImageReturnsStructuredContent` has 4 cases that fail on `main` (3 with `'ImageContent' object is not subscriptable`, `test_first_item_is_text_type` with `string indices must be integers`). #205 (fe4751c) changed `view` (`computer-use-server/mcp_tools.py:790-793`) to return `[f"Image: {path}", ImageContent(type="image", data=…, mimeType="image/jpeg")]`; the cases still assert the old OpenAI dict shape (`result[0]["type"] == "text"`, `result[1]["image_url"]["url"]`).
- #719: `tests/orchestrator/test_docker_manager.py` reloads `docker_manager` (and `outputs_broker`) in three places and never restores module state: `_reload_docker_manager` (`:166-180`), `TestBuildMcpConfigBaseUrlFallback._reload_docker_manager` (`:396-400`) and `TestAnthropicBaseUrlEmptyStringHandling` (`:443-448`). Mechanism in the reproduction: `mcp_tools` is not in `sys.modules` on entry; after the first reload `_create_container` lazily imports `mcp_resources` (`docker_manager.py:1273-1274`), which imports `mcp_tools` (`mcp_resources.py:43`), binding the intermediate `LifecycleError` (L1). The second reload replaces `docker_manager`'s classes (L2/C2); `uploads.store_upload` fetches `_combined_lock` at call time (`uploads.py:700`) and raises C2 (`docker_manager.py:386`), which `mcp_tools.py:898` (catching L1) does not catch, so `test_speech.py::test_tombstoned_chat_is_refused_and_nothing_is_written` fails. Restoring `docker_manager` alone would leave `mcp_tools` bound to L1; the modules first imported inside the reload window are what must go.

## What Changes

- #723: delete the 4 stale cases (`test_view_image.py:105-146`, `TestViewImageReturnsStructuredContent`). `tests/orchestrator/test_mcp_tools.py:192-209` (`TestViewOverMcp.test_png_returns_path_text_and_jpeg_image_block`) already asserts the current shape at the MCP boundary (`"Image: <path>"` text, `type == "image"`, `mimeType == "image/jpeg"`, `data == b64`), so keeping them would duplicate it.
- #719: the three reload sites in `test_docker_manager.py` stop calling `importlib.reload`; each re-imports through #507's shared helper `isolated_modules` (`tests/file_route_module_ownership.py:26-41`, used by `test_startup_warnings.py:26,47`): pop the modules from `sys.modules`, `importlib.import_module` them, and on exit restore the `sys.modules` snapshot, which removes modules first imported inside the window (`mcp_tools`, `mcp_resources*`, `outputs_broker`, `cli_runtime`, `uploads`, …) and puts back the original objects of modules present on entry. `isolated_modules` only pops and restores the names and prefixes it is given (`:27-41`), so the isolated set is `_SERVER_MODULES` plus `_SERVER_PREFIXES` minus `context_vars` (it must cover every server module the window can first-import: `mcp_tools`, `mcp_resources*`, `outputs_broker`, `cli_runtime`, `uploads`, …); only `docker_manager` and `outputs_broker` are re-imported with `importlib.import_module`. `context_vars` stays out of the set because `test_docker_manager.py:23-32` binds its ContextVars at module top level and `test_anthropic_custom_headers_injection_regression_guard` (`:345-363`) breaks if it changes generation (so `isolated_file_route_modules()` is not used as is). No second copy of the helper; if `isolated_modules` needs a parameter, extend it in place. The window stays open for the whole test body: each helper calls `self.enterContext(isolated_modules(...))` (as `test_startup_warnings.py:47` does), never a `with` block that returns the module, because `patch("docker_manager.get_docker_client", …)` (`:198,215,239,264,286,306,350`) and `from mcp_tools import …` (`:281`) resolve through `sys.modules` and would otherwise reach the restored entry module while the fresh one calls the real Docker client. Cleanups run last in, first out, so the window closes before `restore_data_root` (`:153-157`) resets the entry module's `BASE_DATA_DIR`; the subTest loops (`:315`, `:331`) nest windows, which `isolated_modules` handles. The stale class docstring at `test_view_image.py:87` goes with the deleted cases.
- Non-goal (tracked by a follow-up issue): the other reload sites that do not restore — `test_outputs_broker.py:48-51`, `_office_store.py:227-230`, `test_passthrough_isolation.py:190`, `test_runtime_cli_endpoint.py:51-58`, `test_subagent_gateway.py:127-131,267`, `test_sub_agent_dispatch.py:103-107`, `test_single_user_mode.py:41-199`, `test_mcp_resources.py:41-45`, `test_lifecycle.py:58-63` (`_bind_outputs_broker`, also imported by `test_office_publish_recovery.py:22`), `test_office_publish_recovery.py:34-36` (seven `office.*` modules). The default-order full run passes only because `test_single_user_mode.py` sorts before `test_speech.py`; order independence is claimed for the two files of #719 only.

## Triage

```text
Issue type: test
Fixture level: compact
Upstream suggested level: absent
Blast radius: test results only; no product code changes
Selected risk packs: Concurrency / shared state (process-level module state across tests)
Evidence floor: the issue's reproduction commands red then green; identity assertion; 5 pytest-randomly seeds over the two #719 files; full tests/orchestrator 0 failed
```

`design.md` omitted (compact).

## Capabilities

### New Capabilities

- `ocu-test-isolation`

## Impact

OCU `tests/orchestrator/test_view_image.py`, `tests/orchestrator/test_docker_manager.py`, possibly `tests/file_route_module_ownership.py` (only if `isolated_modules` needs extending). No product code.
