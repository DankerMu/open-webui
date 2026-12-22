# Tasks

All logs go to `.run/queue/1252/final/`.

## 1. Red first

- [x] 1.1 `early-stop.test.ts`: U12 of `design.md`. Run it before the predicate exists and save `unit-red.log`.
- [x] 1.2 Move `heldUpload` and `FILE_ID` from `e2e/note-chat-draft.e2e.ts` to `e2e/chat-send-fixtures.ts` (exported, file name as a parameter); N3 uses the moved helper.
- [x] 1.3 `e2e/queue-order.e2e.ts`: Q7–Q11 of `design.md`. The exit steps of Q4 and Q5 move into one helper used by Q4, Q5, Q7 and Q8; Q9 and Q11 share their first steps.
- [x] 1.4 Run Q4–Q11 and N3 on unchanged product code and save `e2e-red.log`. Q7, Q8, Q10 and Q11 must fail at "no completion goes out" with a request that has no chat id and the failed reply as its parent; Q4, Q5, Q9 and N3 must pass. If a case behaves otherwise, or a step cannot be driven as written, stop and report what the page does.
- [x] 1.5 Stop-order control: with only the mutation of `design.md` part 2 applied (`await stopChat` → `void stopChat` at the answer-time stop) and `e2e/stop-before-answer.e2e.ts` unchanged, run F3 and F4: they must pass (`f-mutation-control.log`). Restore.

## 2. Change

- [x] 2.1 `early-stop.ts` and `Chat.svelte`: the changes of `design.md`, nothing else.
- [x] 2.2 `wc -l` of `Chat.svelte` is 4675; `make fmt-check` passes. If the count differs, stop and report.
- [x] 2.3 `e2e/stop-before-answer.e2e.ts`: split `answerStopped` and tighten `queuedWaits` as `design.md` says. `e2e/chat-send-fixtures.ts`: push the `answer` entry before the fulfil; `release()` resolves after the fulfil as before. The spec stays under 800 lines.
- [x] 2.4 Stop-order mutation again, now with the tightened spec: F3 and F4 must fail at the new assertion (`f-mutation-red.log`). Restore.
- [x] 2.5 The two delay runs of `design.md` (`answer-delay-red.log`, `answer-delay-green.log`). The red run must fail at the wait for the stop's status ("the answer-time stop by chat id is answered"). Remove both delays.
- [x] 2.6 Q9 mutation of `design.md` (`q9-mutation-red.log`), then restore. After all mutations `git diff -- src/lib/components/chat` shows the changes of `design.md` only, and the stub holds no delay.
- [x] 2.7 Green, each browser run as `SEED_EMAIL=admin@harness.local SEED_PASSWORD=harness-admin-pw npx playwright test <spec files> [--grep …] [--repeat-each=5]` against `make dev-bg`: the unit suite (`unit-green.log`); Q1–Q11 (`e2e-green.log`); Q7–Q11, F3 and F4 with `--repeat-each=5` (`e2e-repeat.log`); the whole `queue-order`, `stop-before-answer`, `empty-chat-id-writes`, `note-chat-draft` and `reasoning-effort` specs (`e2e-file.log`). Run these after the last change to any spec or fixture file.

## 3. Verification

- [x] 3.1 Run and save: `make test-frontend`, `make coverage-gate PART=frontend`, `make typecheck` (ceiling 7568; if the count falls, report it), `make lint-scoped`, `make fmt-check`, `make anti-drift`, `make doc-gate`, `make decisions-verify`.
- [x] 3.2 `make verify-ui SHARD=i/3` for every shard that holds a changed spec, and `make verify-ui-ocu` with dev-bg stopped.

## 4. Docs

- [x] 4.1 `docs/decisions/implemented/bug-fix/2026-12-21-stop-before-answer.md`: the four items of `design.md`, "Docs" (the part 1 bullet, the narrowed "Send now" bullet, the re-entry sentence scoped to a chat with an id (the (A8) bullet's sentence about the re-entry as well, found by the implementer), the "Accepted limits (#1252)" list with the date and who decided).
- [x] 4.2 The PR body states the proposal's limits and each decision the orchestrator took with its reason.

## Risk packs

- Concurrency / shared state / ordering: selected. Q7–Q11, the tightened F3 and F4, the mutations and the delay runs.
- Error handling / rollback / partial outputs: selected. Q7, Q8 (both failure kinds), Q10, Q11 and the exit.
- Legacy compatibility / examples: selected. Q9, Q4, Q5, N3, the must-preserve list; the narrowed "Send now" states (rows 2a and 9) are by code reading.
- Documentation / migration notes: selected. Task 4: the accepted list closes the issue's third criterion.
- Public API, Config, File IO, Schema, Auth, Resource limits, Release: not selected. No such surface changes.

## 5. Fix pass 1 (PR #1257, review round 1)

- [x] 5.1 Red first, on the reviewed head's product code: U12 rewritten and the `persistWebUIChat` unit case (`fix1/unit-red.log`); Q12 and Q13 (`fix1/e2e-red.log`).
- [x] 5.2 `early-stop.ts` and `workspace-chat-persistence.ts`: the changes of `design.md`, "Fix pass 1". `Chat.svelte` is not edited and stays at 4675 lines.
- [x] 5.3 Green and the Q9 mutation, as `design.md` "Fix pass 1, Required evidence" lists them, after the last change to any spec, fixture or source file.
- [x] 5.4 Gates: `make test-frontend`, `make coverage-gate PART=frontend`, `make typecheck`, `make lint-scoped`, `make fmt-check`, `make anti-drift`, `make doc-gate`, `make decisions-verify`; `make verify-ui SHARD=i/3` for the shards with changed specs; `make verify-ui-ocu`.
- [x] 5.5 The decision record changes of `design.md`, "Fix pass 1, Docs".
