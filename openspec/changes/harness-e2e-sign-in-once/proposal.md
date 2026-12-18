## Why

Under `make verify-ui-ocu-repeat`, every repeat signs the harness owner in again through the browser. Once more than 15 attempts fall inside the backend's sign-in limiter window (15 per 3 min per email, `backend/open_webui/routers/auths.py:91`), the backend answers 429. The sign-in page then never navigates, and the worker fixture times out at `e2e/ocu-auth.ts:87` (#1189).

- **Why every repeat signs in.**
  - `ownerState` is a worker-scoped fixture (`e2e/ocu-auth.ts:11-26`).
  - Playwright 1.63 puts the repeat index into the worker hash (`node_modules/playwright/lib/common/index.js:2067`), so each `--repeat-each` repetition runs in a new worker. This holds even with `workers: 1` (`playwright.ocu.config.ts:11`).
  - Playwright also starts a new worker after every failure.
- **What it breaks.** With repeats of about 13 s, any `REPEAT` above about 15 fails for harness reasons, and the failure is reported under the name of the case under test. On 2026-12-17, 3 of the 20 repeats of the (#1132) measurement failed this way, at sign-in.

## What Changes

- **One browser sign-in per Playwright run, for both browser configurations.** A new global setup, `e2e/owner-sign-in.ts`, signs the owner in once. It uses the same sign-in page steps as today, moved out of `e2e/ocu-auth.ts`, and keeps the resulting storage state.
  - **Registration.**
    - `playwright.ocu.config.ts` registers it as its global setup.
    - `playwright.config.ts` registers it after `e2e/dev-warm-up.ts`. Playwright 1.63 accepts an array.
    - The baseline configuration needs it because five of its specs also import `test` from `./ocu-auth`: `auth-bootstrap`, `reasoning-effort`, `agent-center`, `agent-publish` and `workspace-tabs`.
  - **Handing the state to the workers.** It hands the state over in one process environment variable. Global setup runs in the runner process before any worker is forked, and each worker is forked with `process.env`.
  - **No token on disk.** The harness writes the state to no file and keeps it in no log or evidence, so the session token cannot reach the evidence directory that CI uploads.
- **The worker fixture reads it.** `ownerState` reads the state through a side-effect-free helper, `e2e/owner-state.ts`, and no longer signs in.
  - A missing or unparsable value throws an error that names the variable and never quotes the value.
  - The reader runs inside the fixture body, never at import, because `--list` loads the specs without running global setup.
- **A decision record** for the credential channel: environment variable, file, setup project or configurable limiter.
- **Unchanged:**
  - the sign-in steps;
  - the production limiter and the backend;
  - the harness's own proxy sign-in in `scripts/verify-ui-ocu.py`.

## Triage

- **Issue type**: harness reliability.
- **Fixture level**: compact. The change covers the e2e auth fixture, one global-setup module, one pure helper with its test, two config lines and a decision record. No product code changes.
- **Upstream suggested level**: S, implementation-ready (#1189). The recommended direction there is "sign in at most once per run on the harness side".
- **Selected risk packs**: auth and credentials, in the harness only. The session token now passes through the worker environment. It must not be logged, written by the harness, or appear in an error message or in evidence.
- **Must preserve**:
  - every spec that uses `./ocu-auth` runs as its configuration's owner: the run's random owner under the OCU harness, the seeded admin under the baseline;
  - one context's cookie or local-storage changes never reach another;
  - `make verify-ui`, `make e2e`, `make e2e-auth-bootstrap`, `make verify-ui-ocu`, `make verify-ui-ocu-repeat` and `make test-verify-ui-ocu-repeat` keep working;
  - the credential redaction of the browser output.

## Impact

- `e2e/ocu-auth.ts`: the `signIn` steps move into `e2e/owner-sign-in.ts`, and `ownerState` reads the helper.
- New files: `e2e/owner-sign-in.ts`, `e2e/owner-state.ts` and `e2e/owner-state.test.ts`.
- One `globalSetup` change each in `playwright.ocu.config.ts` and `playwright.config.ts`.
- A testing decision record under `docs/decisions/implemented/testing/`.
- A new capability spec, `e2e-owner-sign-in`.
