# Makefile — single command surface for humans and agents (AGENTS.md § Development Workflow).
# Docker targets (install/start/startAndBuild/stop) are upstream Open WebUI; everything
# below "Engineering harness" was added by eng-init. Scripts hold the logic; targets stay thin.

ifneq ($(shell which docker-compose 2>/dev/null),)
    DOCKER_COMPOSE := docker-compose
else
    DOCKER_COMPOSE := docker compose
endif

.PHONY: install start startAndBuild stop \
	setup dev dev-bg dev-stop dev-status logs \
	check check-fast fmt fmt-check lint lint-scoped typecheck test test-unit test-backend test-frontend test-auth-bootstrap test-verify-office test-pr-merge-guard test-harness-env test-harness-seed test-harness-script-root test-smoke-cleanup \
	test-smoke-stub-cleanup test-ocu-stub-public test-diff-size-guard pr-merge-check pr-merge coverage-gate test-coverage-gate anti-drift build clean \
	smoke smoke-stub smoke-proxy e2e e2e-auth-bootstrap verify-ui verify-ui-ocu verify-ui-ocu-repeat test-verify-ui-ocu-repeat verify-office pyodide-fetch verify-pyodide-offline db-reset seed db-verify test-guardrails doc-gate decisions-verify

default: check

# ── Upstream docker compose targets ───────────────────────────
install:
	$(DOCKER_COMPOSE) up -d

start:
	$(DOCKER_COMPOSE) start
startAndBuild:
	$(DOCKER_COMPOSE) up -d --build

stop:
	$(DOCKER_COMPOSE) stop

# ── Engineering harness ───────────────────────────────────────
# Toolchain: Node 22 (nvm use 22), Python 3.12 (uv). See .tool-versions.

# Skip onnxruntime-node's CUDA provider download: its GitHub release asset returns 404 and fails npm ci (#918).
setup: export ONNXRUNTIME_NODE_INSTALL_CUDA := skip
setup:
	uv sync --frozen --group dev
	npm ci
	uv run pre-commit install --hook-type pre-commit --hook-type commit-msg
	@echo "setup complete — run 'make check'"

dev:
	npm run dev

dev-bg:
	bash scripts/dev-bg.sh start

dev-stop:
	bash scripts/dev-bg.sh stop

dev-status:
	bash scripts/dev-bg.sh status

logs:
	bash scripts/dev-bg.sh logs

# Full gate. Order: cheap static checks first, runtime verification excluded (see smoke/verify-ui).
check: fmt-check lint typecheck lint-scoped test coverage-gate anti-drift doc-gate decisions-verify
	@echo "All checks passed."

# Changed-since-HEAD only, for the iterate loop.
check-fast:
	bash scripts/check-fast.sh

fmt:
	uv run ruff format . --exclude .venv --exclude venv
	npx prettier --plugin-search-dir --write "**/*.{js,ts,svelte,css,md,html,json}"

# The whole tree, as upstream's backend.yaml checks it, so that workflow can stay disabled.
fmt-check:
	uv run ruff format --check . --exclude .venv --exclude venv
	npx prettier --plugin-search-dir --check "**/*.{js,ts,svelte,css,md,html,json}"

# Repo-wide lint at upstream strength (what upstream CI runs). Repo-wide eslint is NOT here:
# upstream's tree crashes @typescript-eslint (upstream disabled lint-frontend); eslint runs
# per file on the change scope in lint-scoped instead.
lint:
	uv run ruff check --select=F --ignore=F401,F403,F405,F541,F811,F841 backend

# L3 lint/size/complexity on the fork's change scope with per-file ratchet vs baseline.rev.
lint-scoped:
	bash scripts/lint-scoped.sh

# svelte-check with a frozen error ceiling (upstream does not pass svelte-check). See scripts/typecheck-ratchet.sh.
typecheck:
	bash scripts/typecheck-ratchet.sh

test: test-backend test-frontend

test-unit: test

# pytest exit 5 = "no tests collected": upstream ships zero backend tests (baseline). Any other non-zero fails.
test-backend:
	cd backend && uv run pytest -q -p no:cacheprovider open_webui; rc=$$?; if [ $$rc -eq 5 ]; then echo "test-backend: no backend tests collected yet (baseline gap)"; elif [ $$rc -ne 0 ]; then exit $$rc; fi

test-frontend:
	npx vitest run --passWithNoTests

test-auth-bootstrap:
	npx vitest run src/lib/utils/auth-bootstrap.test.ts $(AUTH_BOOTSTRAP_ARGS)

test-diff-size-guard:
	npx vitest run scripts/ci-diff-size.test.js

test-verify-office:
	uv run --no-sync pytest -q -p no:cacheprovider scripts/test_verify_office*.py

test-pr-merge-guard:
	uv run --no-sync pytest -q -p no:cacheprovider scripts/test_pr_merge.py

export PR_REPO ?=
export PR_NUMBER ?=
export PR_HEAD ?=
# Set only for a head no CI ran on: the one-line reason the merge may go ahead without checks.
# $(value …) keeps a command-line reason literal: make would otherwise expand its "$".
override PR_NO_CHECKS_REASON := $(value PR_NO_CHECKS_REASON)
export PR_NO_CHECKS_REASON
PR_MERGE_GUARD = uv run --no-sync python scripts/pr-merge.py --repo "$$PR_REPO" --pr "$$PR_NUMBER" --head "$$PR_HEAD" \
	$(if $(PR_NO_CHECKS_REASON),--no-checks-reason "$$PR_NO_CHECKS_REASON",)

pr-merge-check:
	$(PR_MERGE_GUARD)

pr-merge:
	$(PR_MERGE_GUARD) --merge

test-smoke-stub-cleanup:
	uv run --no-sync pytest -q -p no:cacheprovider scripts/test_smoke_stub_office.py

test-harness-env:
	cd backend && uv run --no-sync pytest -q -p no:cacheprovider open_webui/test/test_harness_environment.py

test-ocu-stub-public:
	cd backend && uv run --no-sync pytest -q -p no:cacheprovider open_webui/test/test_ocu_stub_public.py

test-harness-seed:
	cd backend && uv run --no-sync pytest -q -p no:cacheprovider open_webui/test/test_harness_seed.py

test-harness-script-root:
	cd backend && uv run --no-sync pytest -q -p no:cacheprovider open_webui/test/test_harness_script_root.py

test-smoke-cleanup:
	cd backend && uv run --no-sync pytest -q -p no:cacheprovider open_webui/test/test_smoke_proxy_cleanup.py open_webui/test/test_smoke_proxy_office.py open_webui/test/test_smoke_proxy_resources.py open_webui/test/test_smoke_proxy_skills.py

test-coverage-gate:
	cd backend && uv run --no-sync pytest -q -p no:cacheprovider open_webui/test/test_coverage_gate.py

# PART=backend|frontend gates one half (CI runs them in parallel jobs); no PART = both.
coverage-gate:
	bash scripts/coverage-gate.sh $(if $(PART),--only "$(PART)",)

anti-drift:
	bash scripts/anti-drift.sh

build:
	npm run build

clean:
	rm -rf .run build .svelte-kit backend/.pytest_cache backend/.coverage

# ── Runtime verification (AGENTS.md § Verification Matrix) ────
# Single source for the harness seed identity: scripts/seed.sh reads these from the environment.
export SEED_EMAIL ?= admin@harness.local
export SEED_PASSWORD ?= harness-admin-pw

smoke:
	bash scripts/dev-bg.sh status >/dev/null || bash scripts/dev-bg.sh start
	bash scripts/smoke.sh

smoke-stub:
	bash scripts/smoke-stub.sh

smoke-proxy:
	bash -c 'source scripts/dev-env.sh && exec uv run --no-sync python scripts/smoke-proxy.py'

e2e:
	bash scripts/seed.sh
	npx playwright test

# Requires a running harness.
e2e-auth-bootstrap:
	bash scripts/seed.sh >/dev/null
	umask 077; npx playwright test e2e/auth-bootstrap.e2e.ts --workers=1 --output=.run/auth-bootstrap-results

# verify-ui ROUTE="/auth" runs one route's test; no ROUTE = all. SHARD=i/n runs the i-th of n
# Playwright shards of both the baseline and the OCU run (CI fan-out); the n shards together are
# the full run. A malformed SHARD fails in Playwright or verify-ui-ocu.py, never as a silent full run.
verify-ui:
	bash scripts/dev-bg.sh status >/dev/null || bash scripts/dev-bg.sh start
	bash scripts/seed.sh
	npx playwright test $(if $(ROUTE),--grep "route $(ROUTE) ",) $(if $(SHARD),--shard="$(SHARD)",)
	$(if $(SHARD),OCU_UI_SHARD="$(SHARD)",) python3 scripts/verify-ui-ocu.py

verify-ui-ocu:
	python3 scripts/verify-ui-ocu.py

# Diagnostic: one spec (required or diagnostic) repeated REPEAT times against one owned stack;
# optional GREP narrows to matching test titles (Playwright --grep). An empty SPEC/REPEAT reaches
# the script as an empty string and fails there before any service starts; an empty GREP is not exported.
verify-ui-ocu-repeat:
	OCU_UI_SPEC="$(SPEC)" OCU_UI_REPEAT="$(REPEAT)" $(if $(GREP),OCU_UI_GREP="$(GREP)",) python3 scripts/verify-ui-ocu.py

test-verify-ui-ocu-repeat:
	uv run --no-sync pytest -q -p no:cacheprovider scripts/test_verify_ui_ocu_repeat.py

verify-office:
	bash scripts/verify-office.sh $(OFFICE_ARGS)

pyodide-fetch:
	npm run pyodide:fetch

verify-pyodide-offline:
	node scripts/verify-pyodide-offline.mjs $(or $(BUNDLE),static/pyodide)

db-reset:
	bash scripts/db-reset.sh

seed:
	bash scripts/seed.sh

db-verify:
	bash scripts/db-verify.sh

test-guardrails:
	bash scripts/test-guardrails.sh

doc-gate:
	bash scripts/doc-gate.sh

decisions-verify:
	python3 scripts/decisions-verify.py
