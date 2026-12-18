## 1. Sign the browser owner in once per run (#1189)

Facts found before the work (2026-12-18), which the tasks below rest on.

- **The fixture.**
  - `e2e/ocu-auth.ts:11-26` defines a worker-scoped `ownerState`, which:
    1. opens a context at `BASE_URL`;
    2. calls `signIn` (`:69-90`);
    3. yields `context.storageState()`.

    The test-scoped `storageState` override then hands that state to every test's context.

  - `signIn` fills the inputs through native setters, so no credential reaches a Playwright call log. It then:
    1. submits the form;
    2. waits 20 s for `/` or `/c/`;
    3. checks that the Controls button is visible;
    4. runs `finishOnboarding`.
  - `ownerCredentials` (`:61-66`) reads `OCU_E2E_EMAIL ?? SEED_EMAIL` and `OCU_E2E_PASSWORD ?? SEED_PASSWORD`.

- **Who uses it.** 24 files under `e2e/` import `./ocu-auth`. Five of them run under the baseline `playwright.config.ts`: `auth-bootstrap`, `reasoning-effort`, `agent-center`, `agent-publish` and `workspace-tabs`, each importing it at `:3`/`:4`. The baseline gets `SEED_EMAIL`/`SEED_PASSWORD` from the Makefile.
- **The configurations.**
  - `playwright.config.ts` has `globalSetup: './e2e/dev-warm-up.ts'` (`:12`) and `baseURL` from `BASE_URL` or `localhost:5173`. `dev-warm-up.ts` reads `config.projects[0]?.use.baseURL`.
  - `playwright.ocu.config.ts` has no global setup, `workers: 1` and `baseURL: process.env.BASE_URL`.
- **Playwright 1.63, read from the runner** (`node_modules/playwright/lib/runner/index.js`):
  - global setup runs in the runner process, before the tasks that run tests (`:6367-6380`, `:6950-6953`);
  - workers are forked with `env: {...process.env, ...}` (`:1915-1923`), so a variable set in global setup reaches every worker;
  - `--list` does not run global setup (`:6946-6949`), and `scripts/verify-ui-ocu.py`'s `verify_test_discovery` (`:425`) loads the specs that way;
  - `globalSetup` accepts an array (`:6326`);
  - the worker hash includes `repeatEachIndex` (`node_modules/playwright/lib/common/index.js:2067`).
- **The harness.**
  - `scripts/verify-ui-ocu.py` passes `OCU_E2E_EMAIL`/`OCU_E2E_PASSWORD` in the browser environment (`:624-632`).
  - It keeps reporter output private until it redacts the values in `self.secrets` (`:634-635`, `:668`). Those values are the signup JWT, the proxy sign-in token and the password (`:259`); the browser session token was never among them. So a token in an error message would not be redacted, and Node's `JSON.parse` errors quote part of their input.
  - The harness's own proxy sign-in (`:250`) goes to the backend process that `restart_native` (`:329`) replaces. That process logs to `backend.log`, and the restarted one logs to `backend-restart.log` (`:353`).
  - Those logs reach `.run/ui-evidence/` only on failure (`:368-378`). The scratch directory is removed after every run (`scripts/smoke_proxy_support.py:577-579`). `proxy.log` carries both kinds of sign-in, so it cannot tell them apart.
- **The session stays valid for the whole run.**
  - `JWT_EXPIRES_IN` defaults to `4w` (`backend/open_webui/config.py:2479`).
  - Token revocation needs Redis (`backend/open_webui/utils/auth.py:283-310`), which the harness does not configure.
  - No spec that uses `./ocu-auth` signs out, changes the password or deletes the owner. `e2e/auth-bootstrap.e2e.ts:330` clears the cookie in its own context on purpose.
- **No state depends on a per-worker sign-in.** Dismissing the changelog writes the server-side `ui.version` as well as local storage (`src/lib/components/ChangelogModal.svelte:41-44`).
- **Tests and gates.**
  - The frontend Vitest suite includes `e2e/**/*.test.ts` (`vite.config.ts:31-35`). The precedents are side-effect-free helpers such as `e2e/ocu-wire-rows.ts` and `e2e/ocu-wall-clock.ts`.
  - `e2e/` is outside the coverage gate (`scripts/coverage-gate.sh:30-34`).
  - The decision-record precedents are `docs/decisions/implemented/testing/2026-10-17-harness-seed-credential-transport.md` and `2026-10-22-browser-failure-evidence-redaction.md`.

- [x] 1.1 **Tests first, shown red.** Add `e2e/owner-state.test.ts` for a new side-effect-free helper, `e2e/owner-state.ts`. The helper exports the variable name and the reader, and imports nothing from `@playwright/test`'s runtime. The test covers four cases:
  - a valid JSON state comes back as an equal object;
  - a missing variable throws an error naming the variable;
  - an unparsable value throws an error naming the variable, and the error's message holds no part of the value (test with a value containing a recognisable secret-like string). The reader does not attach the parse error as `cause`;
  - each call returns a fresh object.

  It is red because the helper does not exist. The red run goes to `.run/queue/1189/red.log`.

- [x] 1.2 **The global setup.** Add `e2e/owner-sign-in.ts` with Playwright's global-setup signature. It:
  1. reads `config.projects[0]?.use.baseURL`, as `dev-warm-up.ts` does;
  2. launches Chromium and opens a context at that URL;
  3. runs the sign-in steps moved from `e2e/ocu-auth.ts`;
  4. stores `JSON.stringify(await context.storageState())` in the helper's variable;
  5. closes the browser in `finally`.

  It logs nothing that holds the state. Register it in `playwright.ocu.config.ts`, and in `playwright.config.ts` as `globalSetup: ['./e2e/dev-warm-up.ts', './e2e/owner-sign-in.ts']`.

  The steps move rather than being copied: `signIn` exists once. `ownerCredentials` and `finishOnboarding` keep one implementation each, where the specs already import them from.

- [x] 1.3 **The fixture.** In its body, `ownerState` calls the 1.1 reader instead of signing in. The `storageState` override is unchanged.
- [x] 1.4 **Prove it on a real stack.**
  - Run `make verify-ui-ocu-repeat SPEC=ocu-image-placeholder.e2e.ts REPEAT=30 GREP="collapsed group"`, and the same with `REPEAT=2`. Use REPEAT 30, beyond the old limit: 15 attempts inside the window.
  - The harness deletes its scratch logs on success. While each run is going, copy every `auths/signin` line of `.run/workspace-ui-*/backend.log` and `backend-restart.log` into `.run/queue/1189/signins-<REPEAT>.log`, for example by polling with `grep` every few seconds until the run ends. Name which log each line came from.
  - The expected result for both runs:
    - `backend.log` holds the harness's one proxy sign-in;
    - `backend-restart.log` holds exactly one browser sign-in;
    - there is no 429;
    - every repeat passes.
  - Then run `make test-verify-ui-ocu-repeat`. `make e2e-auth-bootstrap` and `make verify-ui` both run the baseline configuration against port 5173. Locally a foreign listener holds that port, and the config's `webServer` with `reuseExistingServer: true` would silently reuse it, so neither runs locally (owner decision 2026-12-18: CI only). CI's `verify-ui` shards run `auth-bootstrap.e2e.ts` and the other baseline specs, and they are the evidence.
- [x] 1.5 **The decision record.** Add `docs/decisions/implemented/testing/2026-12-18-e2e-owner-sign-in-once.md`, following the precedents' frontmatter and sections. It records four channels:
  - **The environment variable** (chosen): no file holds the token, and the harness already passes the password this way.
  - **A file**: the token would sit on disk next to the evidence.
  - **A setup project**, rejected for two reasons:
    - `--repeat-each` applies to every project, so the sign-in would rerun per repeat;
    - its trace would hold the token.
  - **A configurable limiter**, rejected for two reasons:
    - it would touch `routers/auths.py`, a critical path;
    - it would add a production-visible knob only for the harness.

Verify with:

- `npx vitest run e2e/owner-state.test.ts` and `make test-frontend`;
- `make typecheck`, `make lint-scoped`, `make fmt-check`;
- `make doc-gate`, `make decisions-verify`;
- the 1.4 runs, plus `make test-verify-ui-ocu-repeat`;
- `make verify-ui-ocu`, `make verify-ui` and `make e2e-auth-bootstrap`. Locally, the first may exceed the 600 s harness limit under load, and the other two are CI-only because of the foreign listener on 5173. In each case CI's shards are the full-run evidence, and the PR says so.

Must preserve: see `proposal.md`. Estimated diff: about 140 lines (code 70, test 30, decision record 40).

Minimal mergeable slice: atomic.
