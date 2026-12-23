# Tasks

All logs go to `.run/queue/1260/final/`. Browser runs: `SEED_EMAIL=admin@harness.local SEED_PASSWORD=harness-admin-pw npx playwright test <spec files> [--grep …] [--repeat-each=5]` against `make dev-bg`.

## Risk packs

- Error handling / rollback / partial outputs: selected. The save can fail; the send is then abandoned. Evidence: P4.
- Concurrency / shared state / ordering: selected. The save runs inside a send that owns the page; leaving, the queue and the first-send mark depend on it. Evidence: P1–P5, the six send specs unchanged.
- Legacy compatibility: selected. First sends, Q9 and Q12 must not change; accepted limit 9 is closed. Evidence: Q1–Q14 unchanged.
- Documentation: selected. Tasks 4.x.
- Auth, Public API, Config, File IO, Schema, Resource limits, Release: not selected. Not touched; the create request is the existing one.

## 1. Red first

- [x] 1.1 `e2e/unnamed-chat-send.e2e.ts`: P1–P5 of `design.md`. Reuse `e2e/chat-send-fixtures.ts`; add a helper there only if two cases need it.
- [x] 1.2 Run P1–P5 on unchanged product code (`e2e-red.log`). P1–P3 and P5 must fail at "the request carries a chat id", P4 at "no request goes out". If a case behaves otherwise, stop and report.

## 2. Change

- [x] 2.1 `Chat.svelte`: the branch of `design.md`, nothing else. `wc -l` is at most 4675 after `make fmt`.
- [x] 2.2 Green: P1–P5 (`e2e-green.log`); P1–P5 with `--repeat-each=5` (`e2e-repeat.log`); `e2e/unnamed-chat-send.e2e.ts`, `e2e/queue-order.e2e.ts`, `e2e/stop-before-answer.e2e.ts`, `e2e/empty-chat-id-writes.e2e.ts`, `e2e/note-chat-draft.e2e.ts`, `e2e/reasoning-effort.e2e.ts` and `e2e/draft-restore.e2e.ts` in one run (`e2e-file.log`).

## 3. Verification

- [x] 3.1 Run and save: `make test-frontend`, `make typecheck` (ceiling 7568; if the count falls, report it), `make lint-scoped`, `make fmt-check`, `make anti-drift`, `make doc-gate`, `make decisions-verify`.
- [x] 3.2 `make verify-ui SHARD=i/3` for every shard that holds a new or changed spec, and `make verify-ui-ocu`, with dev-bg stopped.

## 4. Docs

- [x] 4.1 The new decision record, and in the stop-before-answer record both the "Send now" bullet and accepted entry 9, as `design.md`, "Docs".
- [x] 4.2 The orchestrator archives this change in the PR and applies the spec delta.
