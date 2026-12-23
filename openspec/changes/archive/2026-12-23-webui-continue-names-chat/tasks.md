# Tasks

All logs go to `.run/queue/1264/final/`. Browser runs: `SEED_EMAIL=admin@harness.local SEED_PASSWORD=harness-admin-pw npx playwright test <spec files> [--grep …] [--repeat-each=5]` against `make dev-bg`.

## Risk packs

- Error handling / rollback / partial outputs: selected. The save can fail; nothing is sent and the reply stays as it was. Evidence: U5, C2.
- Concurrency / shared state / ordering: selected. The save runs in a continuation that does not own the page: leaving, a changed current reply and a second click must end silently. Evidence: U6, U7, U8, C3 (red by removal), C5.
- Legacy compatibility: selected. A continuation in a named chat and of a reply to a first message, and `persistGeneratedMessages`, must not change. Evidence: U1, U3, C4, the existing unit cases and the seven send specs unchanged.
- Documentation: selected. Tasks 4.x.
- Auth, Public API, Config, File IO, Schema, Resource limits, Release: not selected. Not touched; the create request is the existing one.

## 1. Red first

- [x] 1.1 `workspace-chat-persistence.test.ts`: U1–U9 of `design.md`, built as its "Evidence" says (the owner, an injected `save`, no module mock). Run them before the method exists (`unit-red.log`).
- [x] 1.2 `e2e/unnamed-chat-send.e2e.ts`: C1–C5 of `design.md`, with its assertion order.
- [x] 1.3 Run C1–C5 on unchanged product code (`e2e-red.log`). C1 must fail at "it carries a chat id", C2 at "no completion goes out", C3 and C5 waiting for the held create; C4 must pass. If a case behaves otherwise, stop and report.

## 2. Change

- [x] 2.1 `workspace-chat-persistence.ts` and `Chat.svelte`: the change of `design.md`, nothing else. After `make fmt`: `wc -l` of `Chat.svelte` is at most 4675; the persistence module stays under 800.
- [x] 2.2 Red by removal, one line at a time, each put back afterwards: without the guard check, C3 fails at "the failure message does not show" (`e2e-red-leave.log`) and U6 and U7 fail; without the in-flight check U8 fails; without the failure report U5 fails (`unit-red-removal.log`).
- [x] 2.3 Green: the unit suite (`unit-green.log`); C1–C5 (`e2e-green.log`); the whole file with `--repeat-each=5` (`e2e-repeat.log`); `e2e/unnamed-chat-send.e2e.ts`, `e2e/queue-order.e2e.ts`, `e2e/stop-before-answer.e2e.ts`, `e2e/empty-chat-id-writes.e2e.ts`, `e2e/note-chat-draft.e2e.ts`, `e2e/reasoning-effort.e2e.ts` and `e2e/draft-restore.e2e.ts` in one run (`e2e-file.log`).

## 3. Verification

- [x] 3.1 Run and save: `make test-frontend`, `make coverage-gate PART=frontend`, `make typecheck` (ceiling 7568; if the count falls, report it), `make lint-scoped`, `make fmt-check`, `make anti-drift`, `make doc-gate`, `make decisions-verify`.
- [x] 3.2 `make verify-ui SHARD=i/3` for the shard that holds the changed spec, and `make verify-ui-ocu`, with dev-bg stopped.
- [x] 3.3 The PR diff by the repository's formula stays at or under 400 lines; report the count.

## 4. Docs

- [x] 4.1 The new decision record, the cross-link in the record of (#1260), and accepted entry 9, as `design.md`, "Docs".
- [x] 4.2 The orchestrator archives this change in the PR and applies the spec delta.
