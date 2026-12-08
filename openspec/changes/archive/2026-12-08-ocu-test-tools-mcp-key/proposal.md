## Why

#731 (OCU `main` 749ad8b): `tests/test_tools.py` depends on whether `MCP_API_KEY` is set in the process environment. `_image_env` (`:1826-1828`) sets only `OCU_INTERNAL_TOKEN`; the client valve is the constant `MCP_API_KEY = "test-mcp-key"` (`:73`, set at `:127`); the guard (`computer-use-server/auth_guard.py:282-284`) compares the bearer with `os.environ["MCP_API_KEY"]` at call time. With any other value in the environment the preflight gets 401: 27 failed / 111 passed with `MCP_API_KEY=test-key`, 138 passed without. `build.yml:248-249` sets `MCP_API_KEY: ci-mcp-token`, so that step would be red if the (currently disabled) workflow ran, and its `bash -e` would skip the later lines.

## What Changes

- `_image_env` also does `monkeypatch.setenv("MCP_API_KEY", MCP_API_KEY)`, as the earlier guarded tests do (`:703`, `:757`, `:1133`), so these tests start exercising the bearer check with a known key whatever the environment holds (unset, the guard skips the check, `auth_guard.py:282-283`). The tests that remove the key on purpose (`:1214`, `:1311`) are unchanged.
- Test-only; no product code; no assertion relaxed. CHANGELOG `main` Unreleased › Fixed one line.

## Triage

```text
Issue type: test
Fixture level: compact
Upstream suggested level: absent
Blast radius: test results only
Selected risk packs: none beyond Concurrency / shared state (process environment)
Evidence floor: the 27 failures red with MCP_API_KEY set, green after; green without it too
```

`design.md` omitted (compact).

## Capabilities

### New Capabilities

- `ocu-test-tools-mcp-key`

## Impact

OCU `tests/test_tools.py`, `CHANGELOG.md`.
