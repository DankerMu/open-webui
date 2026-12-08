## 1. Fixture

- [x] 1.1 Proposal, design, tasks, spec.

## 2. Risk packs

- Config / project setup: selected. Every backend pytest entry (`grep -n pytest Makefile scripts/*.sh`) and every dev-env caller goes through the new paths; evidence b/c.
- File IO / path safety / overwrite: selected. Writes only under owned `.run/` paths; inherited values outside are refused (evidence a).
- Concurrency / shared state: selected. The conftest stages only `.run/pytest/`; dev-env owners stage only their own `backend-static`; `.run/data` sharing is unchanged from today (`ocu_harness.py:41`).
- Legacy compatibility: selected. Existing callers that pin `DATA_DIR`/`DATABASE_URL` keep their values (design.md Must preserve); full `make test-backend` and `make test-guardrails` green.
- Documentation: selected. AGENTS.md note 6: setting `FRONTEND_BUILD_DIR` alone does not protect the tracked tree; name the conftest and the dev-env `STATIC_DIR`; `make doc-gate`.
- Others: not selected (no auth, schema, release or API change).

## 3. Evidence

- a. Guardrail case in `scripts/test-guardrails.sh`, red first:
  - copy the working-tree `backend/conftest.py`, `scripts/dev-env.sh` and a probe test into the temp worktree (the script copies only `.git-hooks`, `constraints.yaml`, `Makefile`, `AGENTS.md`, `CONTEXT.md`, `scripts/`, `docs/` today, `test-guardrails.sh:26-31`);
  - run pytest with the main checkout's interpreter (`$repo_root/.venv/bin/python -m pytest`, never a bare `uv run` that would sync and build in the worktree, `ci.yml:20-27`);
  - the probe first asserts `open_webui.__file__` is inside the temp worktree (exit non-zero before any config import otherwise), then imports `open_webui.config` directly (not through `ocu_harness`);
  - modify a tracked file under `backend/open_webui/static/`, delete `backend/data/webui.db` if present, run the probe: the file is byte-identical and `backend/data/webui.db` does not exist; red on the current tree;
  - run again with `STATIC_DIR=/tmp/x` inherited: non-zero before collection, stderr names `STATIC_DIR`, tracked file unchanged;
  - dev-env cases: unset `STATIC_DIR` → derived owned `backend-static`, tracked tree untouched; caller-set `.run/x/static` → kept; caller-set `/tmp/x` → refused naming `STATIC_DIR`.
- b. This checkout (10 modified files under `backend/open_webui/static/`): `shasum` of `backend/open_webui/static/*` before; move `backend/data/webui.db` aside (it exists from Nov 2); run `make test-backend` and `make coverage-gate` (output must contain `--- backend coverage (pytest --cov)`); `shasum` after identical; `backend/data/webui.db` absent; restore the moved db.
- c. Rootdir proof: `cd backend && uv run --no-sync pytest --co -q open_webui/test/test_coverage_gate.py` shows `rootdir: <repo>` and `configfile: pyproject.toml`, and a print or `-p` trace shows `backend/conftest.py` loaded.
- d. `make dev-bg` then `make dev-status` OK and `make dev-stop`: tracked static unchanged, `/static/favicon.png` served from the owned copy; `make verify-ui` still passes.
- e. Mutation: remove the conftest → guardrail case red; drop the dev-env `STATIC_DIR` export → dev-env case red.
- f. Gates: `make test-guardrails`, `make test-backend`, `make coverage-gate`, `make lint-scoped`, `make doc-gate`, `make test-harness-env` (Makefile:121-122, runs `test_harness_environment.py`), `make smoke-proxy`, `make verify-ui-ocu` (direct dev-env callers; tracked static checked byte-identical after each).

## 4. Implement

- [ ] 4.1 Backend test and dev-env static isolation + guardrail + note (#695).
