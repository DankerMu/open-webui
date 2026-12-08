## Why

Importing the backend runs `config.py:97-144`: it deletes every file in `STATIC_DIR` (default the tracked `backend/open_webui/static/`) and refills it from `FRONTEND_BUILD_DIR/static` (default `build/static`). `scripts/dev-env.sh` only redirects `FRONTEND_BUILD_DIR` (to `.run/frontend-build`), never `STATIC_DIR`, so `make dev-bg` and every `make verify-ui*`/smoke run still delete and refill the tracked directory (with `static/static` bytes); backend pytest entry points do it with no `FRONTEND_BUILD_DIR` at all, refilling from `build/static` or, in CI, from nothing: `make test-backend`, `scripts/coverage-gate.sh:24`, and the `cd backend && uv run pytest …` targets in `Makefile` (:91, :122-137). During #689, #690 and again #724 a test run replaced the 10 deployment branding icons under `backend/open_webui/static/` (uncommitted working-tree edits) with stale `build/static` copies, silently. A bare import also created `backend/data/webui.db` outside `.run/data` (#695).

## What Changes

- `scripts/dev-env.sh` also exports `STATIC_DIR` to an owned directory next to its `FRONTEND_BUILD_DIR` (see design.md), so dev-bg, verify-ui and smoke stop writing the tracked tree.
- A pytest `conftest.py` at the backend root (loaded before any test module imports `open_webui`) points `STATIC_DIR`, `FRONTEND_BUILD_DIR` and `DATA_DIR` and `DATABASE_URL` (always pinned to `$DATA_DIR/webui.db`, `DATABASE_*` unset, as `dev-env.sh` and `ocu_harness.py` do) at owned directories under `.run/` unless the caller already set them to owned `.run/` paths, and stages assets through the shared `scripts/dev-env.sh` staging (design.md); `DATABASE_*` handling follows dev-env/ocu_harness exactly.
- An inherited value pointing at a tracked path or outside `.run/` fails loud (AGENTS.md: misconfiguration fails loud), with the variable name in the message.
- A guardrail case in `scripts/test-guardrails.sh` proves it: with a modified file under `backend/open_webui/static/`, a backend pytest entry point leaves it byte-identical and creates no `backend/data/webui.db`.
- AGENTS.md Important Development Note 6 gains one clause naming the conftest; bare `python -c 'import open_webui'` outside pytest stays out of scope (documented).

## Triage

```text
Issue type: bugfix
Fixture level: expanded
Upstream suggested level: absent
Blast radius: every backend test run (a wrong path breaks all backend tests or, worse, keeps writing tracked files)
Selected risk packs: Config / project setup; File IO / path safety / overwrite; Concurrency / shared state; Legacy compatibility; Documentation
Evidence floor: guardrail case red before / green after; make test-backend, make coverage-gate, make test-guardrails, make doc-gate green; tracked static files byte-identical after each
```

## Capabilities

### New Capabilities

- `harness-backend-test-isolation`

## Impact

Fork harness only: a new `backend/conftest.py` (or the location pytest's rootdir needs; verify `rootdir` with `pytest --co -q` output), `scripts/test-guardrails.sh`, AGENTS.md note 6, `scripts/dev-env.sh` (`STATIC_DIR` rule and staging shared with the conftest). No upstream application code, no production behavior.
