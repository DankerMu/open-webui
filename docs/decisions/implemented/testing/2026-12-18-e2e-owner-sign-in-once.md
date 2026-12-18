---
id: 2026-12-18-e2e-owner-sign-in-once
title: The browser owner signs in once per Playwright run and reaches the workers in an environment variable
kind: testing
status: implemented
date: 2026-12-18
supersedes: none
references: issue-1189, 2026-10-17-harness-seed-credential-transport, 2026-10-22-browser-failure-evidence-redaction
---

# The browser owner signs in once per Playwright run and reaches the workers in an environment variable

## Problem

The worker-scoped `ownerState` fixture in `e2e/ocu-auth.ts` signed the owner in through the browser once per worker. Playwright 1.63 puts the repeat index into the worker hash, so each `--repeat-each` repetition runs in a new worker, even with `workers: 1`. It also starts a new worker after every failure. The backend's sign-in limiter allows 15 attempts per 3 minutes per email (`backend/open_webui/routers/auths.py:91`). With repeats of about 13 s, any `make verify-ui-ocu-repeat` with `REPEAT` above about 15 failed at sign-in with a 429. The failure was then reported under the name of the case under test (#1189).

## Decision

A global setup, `e2e/owner-sign-in.ts`, signs the owner in once per run, with the sign-in page steps moved out of `e2e/ocu-auth.ts`. Both browser configurations register it: `playwright.ocu.config.ts` alone, and `playwright.config.ts` after `e2e/dev-warm-up.ts`, because five baseline specs also use `./ocu-auth`.

The setup stores `JSON.stringify(context.storageState())` in the runner's `E2E_OWNER_STATE` environment variable. Global setup runs in the runner process before any worker starts, and Playwright forks each worker with the runner's environment. The fixture reads the variable through `e2e/owner-state.ts`. A missing or unparsable value throws an error that names the variable and quotes no part of the value, and the parse error is not attached as `cause`. The reader runs inside the fixture body, because `playwright test --list` loads the specs without running global setup.

The session stays valid for the run: `JWT_EXPIRES_IN` defaults to four weeks, revocation needs Redis, which the harness does not configure, and no spec that uses `./ocu-auth` signs out.

## Alternatives considered

- **The environment variable** (chosen): no file holds the token, and the harness already passes the owner's password to the browser run the same way (`scripts/verify-ui-ocu.py`).
- **A file**, such as a Playwright `storageState` JSON: rejected. The token would sit on disk next to the evidence that CI uploads.
- **A setup project**: rejected for two reasons. `--repeat-each` applies to every project, so the sign-in would rerun once per repeat. Its trace would also hold the token, and traces are never redacted ([browser failure evidence](2026-10-22-browser-failure-evidence-redaction.md)).
- **A configurable limiter**: rejected for two reasons. It would touch `routers/auths.py`, a critical path. It would also add a production-visible setting only for the harness.

## Consequences

- One browser sign-in per run, whatever the number of repeats and worker restarts. A failed sign-in fails the whole run in global setup, before any case starts, instead of failing one case under its own name.
- The session token is in the environment of the runner and of every worker. The harness's own child processes, such as the session mint, are spawned with an explicit `PATH`/`HOME` environment and do not receive it.
- A spec that signs the shared owner out, changes the password or deletes the owner would invalidate the state for every later case in the run. No spec does this to the shared owner: `e2e/auth-bootstrap.e2e.ts` clears the cookie only in its own context, and `e2e/skins.e2e.ts` signs out an account it signed in itself. Revoking a token also needs Redis, which the harness does not configure.
- The production limiter, the backend and the harness's own proxy sign-in are unchanged.
