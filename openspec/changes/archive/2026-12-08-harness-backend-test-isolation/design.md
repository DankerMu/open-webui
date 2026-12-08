## Decisions

- **Two seams, one rule.** (1) `scripts/dev-env.sh` handles `STATIC_DIR`: a caller-set value is kept when it is a non-symlink path under `<repo>/.run/` (callers today: `scripts/smoke_proxy_resources.py:189-202` short-session signer, `.run/smoke-proxy-*/short-session-*/static`; `scripts/verify-ui-ocu.py:510-512`, `<scratch>/backend-static`); any other caller-set value (outside `.run/`, the tracked tree, a symlink) is refused naming `STATIC_DIR`; when unset it is derived as `STATIC_DIR="${FRONTEND_BUILD_DIR%/frontend-build}/backend-static"` (so `.run/frontend-build` → `.run/backend-static`, `.run/workspace-ui-X/frontend-build` → `.run/workspace-ui-X/backend-static`), validated and symlink-checked like the other two, exported, and seeded by `stage_frontend_assets`: copy the tracked `backend/open_webui/static/` tree (read-only source, subdirectories `assets/`, `fonts/`, `swagger-ui/` included, since `main.py:3024` and `pdf_generator.py:30` read them at runtime) into it before `config.py` refills its top-level files from `FRONTEND_BUILD_DIR/static`. (2) `backend/conftest.py` for every backend pytest process.
- **conftest rules.**
  - Runs before any `open_webui` import; it must not import `open_webui.env`/`open_webui.config` itself (`backend/open_webui/test/ocu_harness.py:31-33` raises if `open_webui.env` is already loaded).
  - Writes `os.environ` (not monkeypatch): `ocu_office_flag_process.py:35` copies the full environment into a child that imports `open_webui.main`.
  - Defaults: `DATA_DIR=<repo>/.run/data`, `DATABASE_URL=sqlite:///<repo>/.run/data/webui.db`, `DATABASE_TYPE/USER/PASSWORD/HOST/PORT/NAME` and `UV_ENV_FILE` unset — the same rule as `dev-env.sh:9-32` and `ocu_harness.py:41-43`, so `test_harness_environment.py:411` keeps passing. `FRONTEND_BUILD_DIR=<repo>/.run/pytest/frontend-build`, `STATIC_DIR=<repo>/.run/pytest/backend-static`, staged through the same shell function as (1) (call it; do not re-implement it in Python), with `dev-env.sh`'s allowlist extended to the `.run/pytest/` pair.
  - An inherited value is kept only if it is a path `dev-env.sh` accepts (for `STATIC_DIR`: any non-symlink path under `.run/`, the same rule as above); anything else (outside `.run/`, inside the tracked tree, a symlink) fails the session before collection, naming the variable. The check applies to the pytest process's own inherited environment, not to environments tests build for children (`test_smoke_proxy_resources.py:317`, `test_harness_environment.py:420`).
  - Never `rm -rf` an inherited `FRONTEND_BUILD_DIR` or `STATIC_DIR`; only the conftest's own `.run/pytest/` directories are (re)staged, so a parallel `make dev-bg` or `verify-ui-ocu` is not disturbed.
- **Boundaries.** `static/static` has 17 files; the staged static tree is a copy of the tracked one, so no backend test or dev route loses `fonts/`, `swagger-ui/` or `assets/`. `FONTS_DIR` keeps pointing at the tracked tree (read-only). CI (`ci.yml` layer2) has no `build/`; today it deletes tracked static without refill; with the conftest it stages from `static/static` like local runs.
- **Rootdir.** Root `pyproject.toml:258-261` holds the pytest config, so rootdir is the repo root and `backend/conftest.py` is on the path of every `cd backend && pytest open_webui…` entry (`Makefile:91,122-137`, `coverage-gate.sh:24`).

## Must preserve

- `ocu_harness.py` pinning and its assertion; `test_harness_environment.py` allowlisted child envs; office-flag child processes; every existing backend test result.
- dev-bg, verify-ui, verify-ui-ocu, smoke, smoke-proxy behavior and their owned-directory checks (`make test-guardrails` cases 10x).

- **Probe safety.** The guardrail probe asserts `open_webui.__file__` resolves inside the temp worktree before importing `open_webui.config` and exits non-zero otherwise (the main venv's `_editable_impl_open_webui.pth` points at the main checkout's `backend`; a wrong resolution would wipe the main checkout's branding in the red-first step).

## Seams under test

- `scripts/test-guardrails.sh` new case (temp worktree), `backend/conftest.py`, `scripts/dev-env.sh` staging.

## Non-goals

- `Makefile:103,106,119,192` (`pytest scripts/test_*.py` from the repo root): the conftest is not on their path and they do not import `open_webui`.
- A bare `python -c 'import open_webui…'` outside pytest and outside dev-env: documented in AGENTS.md note 6, not prevented.

## Review focus

- No path where the conftest or dev-env deletes something it did not create; the refusal message; parallel-run safety.
