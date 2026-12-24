# Tasks

## Risk packs

- Selected concurrency and shared state. Test S1, S2, R3 and same-chat overlap in 1.1–2.1.
- Selected error handling. Test a late rejection and current failure in 1.2.
- Selected legacy compatibility. Verify the existing interrupted-reply, home-page, embedded and navigation behavior in 2.1–3.1.
- Selected documentation. Record rationale and evidence limits in 2.2.
- Public API, config, file IO, schema, release and permissions excluded. No interface, storage, build, policy or dependency changes. Preserve model filtering.
- Resource limits excluded. No added queue, long-lived cache or retries.

## 1. Regression evidence

- [x] 1.1 In e2e/unnamed-chat-send.e2e.ts reuse the existing chat fixtures. Red then green for S1 (release X tasks after active Y) and S2 (release X row after finished Y). Assert Y URL/title/text and generating or finished state after delivery. Replace R3's dependence on the erroneous read marker with positive synchronization and prove no premature read while Y waits. No fixed sleeps as proof.
- [x] 1.2 Cover delayed tags, stale rejection, current failure and same-chat overlap with meaningful browser or unit cases. Verify a stale load has no tail, an event reload stays eligible and newer task IDs survive. Keep current error behavior.

## 2. Implementation

- [x] 2.1 Guard loadChat and navigateHandler in Chat.svelte as designed. Audit every caller and asynchronous boundary. Pair any new helper with tests. Confirm wc -l at most 4675.
- [x] 2.2 Add a bug-fix decision record covering the race, choice, limitations and evidence. Keep the CI diff within 400 lines.

## 3. Verification

- [x] 3.1 Run make test-frontend, make typecheck, make lint-scoped, make coverage-gate PART=frontend for new modules, make verify-ui including the OCU suite. Check screenshots and console errors. For focused runs use the baseline Playwright command from make e2e with e2e/unnamed-chat-send.e2e.ts against make dev-bg after make dev-status and make seed. Stop owned services.
- [x] 3.2 Validate OpenSpec strictly, archive in the protected-branch PR, run make doc-gate and make decisions-verify, format and duplicate checks.
