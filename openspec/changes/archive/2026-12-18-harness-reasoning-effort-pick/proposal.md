## Why

On 2026-12-13, locally on macOS, `make verify-ui` failed once in `e2e/reasoning-effort.e2e.ts:158` (#1166). After the case picked Off, its second request still carried the first send's `medium`. A rerun passed, and the case has not failed in CI.

The case cannot say which of two things happened, because `pick` (`:83-87`) only waits for the menu to close and never checks the selector:

1. the pick was lost, a test race;
2. the pick was applied and then overwritten, a product bug.

## What Changes

- **`pick` asserts what it picked.** After the menu closes, `pick` asserts that the trigger reads `Thinking strength: <label>`.
  - A lost pick now fails at the pick.
  - If a pick passes this assertion and the next request still carries the old level, then the pick was overwritten after it applied. That is a product defect, to be filed with the trace.
  - A failure at the pick does not by itself rule out cause 2. An overwrite that lands in the few milliseconds before the assertion's first poll also fails there. Such a failure is read from the `retain-on-failure` trace, and it is never closed out by adding a wait.
  - The case at `:204` picks XHigh right after a new chat's first send (`:201`). That is the same race window as `:171`.

  The file calls `pick` five times, and all five gain the check.

- **One stale comment.** `:8` says `ocu-auth` signs in "once per worker". Since (#1189) it signs in once per run.

## Triage

- **Issue type**: test reliability, baseline browser spec.
- **Fixture level**: compact. One assertion in one helper, one comment.
- **Upstream suggested level**: S, test-only (#1166).
- **Selected risk packs**: none. The change is test-only and touches no product code.
- **Must preserve**:
  - every existing assertion of the file;
  - the case still sends and checks each request as before.
- **Owner decision (2026-12-18): CI only.** Port 5173 is held locally by a foreign listener. `make verify-ui` would refuse to start beside it (`dev-bg`), and a direct `npx playwright test` would silently reuse it through the config's `webServer`. So this spec is verified only by CI's `make verify-ui` shards. Two acceptance items cannot be met locally, and the PR says so:
  - the issue's acceptance item "20 repeated runs against one harness stack";
  - a red demonstration. The repeat entry point (`scripts/verify-ui-ocu.py:114-134`) accepts OCU specs only.

**Issue state.** (#1166) stays open after the merge, with a comment. Its acceptance item of 20 repeated runs is not met, and the cause is not decided until a recurrence carries the new assertion's evidence (the same handling as (#1132)). The PR closes no issue.

## Impact

- `e2e/reasoning-effort.e2e.ts`: `pick` and the comment at `:8`.
- A new capability spec, `e2e-reasoning-effort-pick`.
