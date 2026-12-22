# Tasks

## 1. Red first

- [x] 1.1 `e2e/chat-send-fixtures.ts`: a helper that routes the page's socket through the test and sends one `events` frame to the page; it is installed before the page opens. Move `sendNow`, the console-error check of G1–G3 and the send-log `afterEach` body from `e2e/stop-before-answer.e2e.ts` into the fixtures file and use them from both specs. Do not copy: `make anti-drift` is at 2.92% against a 3% gate.
- [x] 1.2 Add `e2e/queue-order.e2e.ts` with Q1–Q6 of `design.md`. For Q6, give `createChat` an optional turn argument (default `finishedTurn(model)`) and seed a turn whose reply has `error: { content: … }` and `content: ''`; do not copy its body. Q6 waits for the failed reply's error text to show before its no-toast check and its send. Q1–Q3 share one setup helper; Q4 and Q5 are one body. Q3 installs the socket routing before `stubSend`.
- [x] 1.3 Run Q1–Q6 on unchanged product code and save `.run/queue/1243/e2e-red.log`. Q1–Q5 must fail at the assertions `design.md` names; Q6 must pass. If a case behaves otherwise, fails at an assertion `design.md` does not name, or a step cannot be driven as written, stop and report what the page does.
- [x] 1.4 (added during implementation) `uiSettings` in `e2e/chat-send-fixtures.ts` answers the page's `settings/update` POST itself and still records it; see `design.md`, "Test isolation". Proof: C2 with `--repeat-each=5` three times and the five send specs twice, with the stored admin settings read after each run (`leak-*.log`).

## 2. Fix

- [x] 2.1 `Chat.svelte`: the changes of `design.md`, nothing else.
- [x] 2.2 `wc -l` of `Chat.svelte` is 4675; `make fmt-check` passes. If the count differs, stop and report.
- [x] 2.3 Green, each browser run as `SEED_EMAIL=admin@harness.local SEED_PASSWORD=harness-admin-pw npx playwright test <spec files> [--grep …] [--repeat-each=5]` against `make dev-bg`: Q1–Q6 (`e2e-green.log`); Q1–Q6 with `--repeat-each=5` (`e2e-repeat.log`); the whole `queue-order`, `stop-before-answer`, `empty-chat-id-writes`, `note-chat-draft` and `reasoning-effort` specs (`e2e-file.log`).
- [x] 2.4 The Q3 mutation of `design.md` (`q3-mutation-red.log`), then restore.
- [x] 2.5 The Q6 mutation of `design.md` (`q6-mutation-red.log`), then restore. After both mutations `git diff -- src/lib/components/chat/Chat.svelte` shows the changes of `design.md` only. The repeat run and both mutations were run again on the PR's reviewed head, after the spec and fixture reached their final form (`e2e-repeat-head.log`, `q3-mutation-red-head.log`, `q6-mutation-red-head.log`).

## 3. Verification

- [x] 3.1 Run and save under `.run/queue/1243/`: `make test-frontend`, `make typecheck` (ceiling 7569; if the count falls, report it; it fell to 7568 and the ceiling in `constraints.yaml` follows), `make lint-scoped`, `make fmt-check`, `make anti-drift`, `make doc-gate`, `make decisions-verify`.
- [x] 3.2 `make verify-ui SHARD=i/3` for every shard that holds a changed spec, and `make verify-ui-ocu` with dev-bg stopped.

## 4. Docs

- [x] 4.1 `docs/decisions/implemented/bug-fix/2026-12-21-stop-before-answer.md`: bullets for part 1 and part 2 (#1243), with the owner's choice for part 2 and its date.
- [x] 4.2 The PR body states the limits of the proposal and the review-only items of `design.md`.
- [x] 4.3 (orchestrator) Post the proposal's three limits on (#1252).

## Risk packs

- Concurrency / shared state / ordering: selected. Q1–Q3 and the Q3 mutation.
- Error handling / rollback / partial outputs: selected. Q4, Q5, Q6 and the Q6 mutation.
- Legacy compatibility / examples: selected. C1–C3b, A8; the must-preserve list.
- Documentation / migration notes: selected (light). Task 4.
- Public API, Config, File IO, Schema, Auth, Resource limits, Release: not selected. No such surface changes.
