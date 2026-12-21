# Tasks

## 1. Red first

- [x] 1.1 Force the 304 on `main`'s assertion. Run the snow-plateau iteration right after the test that first loads that wallpaper, for example `npx playwright test e2e/skins.e2e.ts --grep "None restores the computed backgrounds of the unskinned app|skin snow-plateau"` against a running dev stack (`make dev-bg`, then `make seed` if needed). Record the command, its exit code and the `Received: 304` line in `.run/queue/1226/red.log`. Make the run show the wallpaper status it saw (prefer `--trace on` and reading the trace; a temporary `console.log` is allowed only in the working copy and must be reverted, never in a scratch copy under `e2e/`), so the log names it.
  - Fallback if the 304 cannot be forced within one cycle: record the commands tried and the status each run saw in `red.log`, cite CI run 50748176942, job 156598937313 (`Received: 304` at `e2e/skins.e2e.ts:294`) as the red evidence, and continue with 2.x and 3.x. Say so in the report.

## 2. Fix

- [x] 2.1 In the per-skin test (`e2e/skins.e2e.ts:290-294`), accept 200 or 304, for example `expect([200, 304]).toContain((await wallpaper).status())`. Keep `waitForResponse` on `/skins/<id>.webp`. Add a one-line comment: a revalidated wallpaper (304) is served too, because earlier tests in the shared context cache it.
- [x] 2.2 Do not use `response.ok()`: Playwright's `ok()` is true only for 200-299, so it fails on 304 too.
- [x] 2.3 Rerun the command from 1.1 with the fix and save it as `.run/queue/1226/green.log` (exit 0). The log (or a trace from `--trace on`) shows the actual `/skins/snow-plateau.webp` status in that run; if it was 200 because the 304 could not be forced, the report says so. No temporary logging stays in the committed diff.

## 3. Verification

- [x] 3.1 Repeat loop on the whole file: `npx playwright test e2e/skins.e2e.ts --repeat-each=<n>` (n ≥ 5), or the closest loop that runs the file's serial tests together. Save it as `.run/queue/1226/repeat.log` and state the count and that 0 tests failed (`retries: 0` in `playwright.config.ts:18`, so the exit code is reliable). `make verify-ui-ocu-repeat` covers only OCU specs, so the PR names the loop used.
- [x] 3.2 `make verify-ui` passes (`.run/queue/1226/verify-ui.log`).
- [x] 3.3 `make lint-scoped` and `make fmt-check` pass.
- [x] 3.4 `make dev-stop` at the end; leave no dev process running.

## Risk packs

- Concurrency / shared state / ordering — selected: the 304 comes from the browser cache shared by the serial tests in one context (`e2e/skins.e2e.ts:15`, `:261`, `:275`). Covered by 1.1 (forced ordering), 2.3 and 3.1 (repeat loop).
- Error handling / rollback / partial outputs — selected: a 4xx/5xx must still fail, and one failure stops the serial tests after it. Covered by 2.1: the allowed list is only 200 and 304, and `waitForResponse` stays, so a missing request still times out (checked in the diff).
- Public API / CLI / script entry — not selected: no command or entry point changes.
- Config / project setup — not selected: Playwright and Vite config unchanged.
- File IO / path safety / overwrite — not selected: no file writes beyond existing screenshots.
- Schema / columns / units / field names — not selected: no data shape.
- Auth / permissions / secrets — not selected: the sign-in flow is untouched.
- Resource limits / large input / discovery — not selected: no input size or discovery change.
- Legacy compatibility / examples — not selected: no consumer of the assertion besides the test.
- Release / packaging / dependency compatibility — not selected: no dependency change.
- Documentation / migration notes — not selected: test-only change; the comment at the check documents it.
