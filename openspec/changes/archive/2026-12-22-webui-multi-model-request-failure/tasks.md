# Tasks

All logs go to `.run/queue/1258/final/`. Browser runs: `SEED_EMAIL=admin@harness.local SEED_PASSWORD=harness-admin-pw npx playwright test <spec files> [--grep …] [--repeat-each=5]` against `make dev-bg`.

## Risk packs

- Error handling / rollback / partial outputs: selected. The change is the failure branch of a request with several outputs. Evidence: U13, Q13, Q14.
- Concurrency / shared state / ordering: selected. Another request's pending reply must not be failed; the queue and its exits depend on the result. Evidence: U13 (third row), Q13 and Q14 (the queue, "Send now", the Regenerate exit), G2 and G3 unchanged.
- Legacy compatibility: selected. Q13 changes by name; accepted limit 8 is closed; a single-model send behaves as before (Q1–Q12, U13 second row).
- Documentation: selected. Tasks 4.x.
- Auth, Public API, Config, File IO, Schema, Resource limits, Release: not selected. Not touched.

## 1. Red first

- [x] 1.1 `early-stop.test.ts`: U13 of `design.md`. Run it before the helper exists and save `unit-red.log`.
- [x] 1.2 `e2e/queue-order.e2e.ts`: Q13 and Q14 of `design.md`, steps 1–5, reusing `refusedNow` and `regenerateExit` (which gets a parameter for the Regenerate button to click; Q4, Q5, Q7 and Q8 keep the first).
- [x] 1.3 Run Q13 and Q14 on unchanged product code (`e2e-red.log`). Both must fail at step 2, "both replies show the failure". If a case behaves otherwise, stop and report.

## 2. Change

- [x] 2.1 `early-stop.ts` and `Chat.svelte`: the changes of `design.md`, nothing else. `wc -l` of `Chat.svelte` is at most 4675.
- [x] 2.2 Green: the unit suite (`unit-green.log`); Q1–Q14 (`e2e-green.log`); Q13 and Q14 with `--repeat-each=5` (`e2e-repeat.log`); `e2e/queue-order.e2e.ts`, `e2e/stop-before-answer.e2e.ts`, `e2e/empty-chat-id-writes.e2e.ts`, `e2e/note-chat-draft.e2e.ts`, `e2e/reasoning-effort.e2e.ts` and `e2e/draft-restore.e2e.ts` in one run (`e2e-file.log`).

## 3. Verification

- [x] 3.1 Run and save: `make test-frontend`, `make coverage-gate PART=frontend`, `make typecheck` (ceiling 7568; if the count falls, report it), `make lint-scoped`, `make fmt-check`, `make anti-drift`, `make doc-gate`, `make decisions-verify`.
- [x] 3.2 `make verify-ui SHARD=i/3` for every shard that holds a changed spec, and `make verify-ui-ocu`, with dev-bg stopped.

## 4. Docs

- [x] 4.1 The new decision record and the two entries of the stop-before-answer record, as `design.md`, "Docs".
- [x] 4.2 The orchestrator archives this change in the PR and applies the spec deltas.
