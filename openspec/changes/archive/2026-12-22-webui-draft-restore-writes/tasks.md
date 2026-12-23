# Tasks

All logs go to `.run/queue/1259/final/`. Browser runs: `SEED_EMAIL=admin@harness.local SEED_PASSWORD=harness-admin-pw npx playwright test <spec files> [--grep …] [--repeat-each=5 --workers=5]` against `make dev-bg`.

## Risk packs

- Concurrency / shared state / ordering: selected. The write is to state shared across tabs and cases; the restore's await was a hold point of two cases and gave the order of the two restores. Evidence: R1–R3, T1, T2, the C2 repeats.
- Auth / permissions / secrets: selected. The tool permission mode gates tool execution. Evidence: R1–R3 assert the mode of the request and the stored params; R4 asserts the menu still saves it. Explicit non-goals: a case for the approval branch that no longer runs on a restore; a case that a tool runs with or without approval.
- Legacy compatibility: selected. A new chat keeps the draft's mode (R1). The draft's shape does not change. T1 and T2 change by name.
- Documentation: selected. Tasks 4.x.
- Error handling / rollback / partial outputs: not selected. No new failure path: the restore no longer makes a request.
- Public API, Config, File IO, Schema, Resource limits, Release: not selected. Not touched.

## 1. Red first

- [x] 1.1 `e2e/draft-restore.e2e.ts`: R1–R4 of `design.md`.
- [x] 1.2 Run R1–R4 on unchanged product code (`e2e-red.log`). R1–R3 must fail at the writes on open, R2 and R3 also at the request's mode; R4 must pass. If a case behaves otherwise, stop and report.

## 2. Change

- [x] 2.1 `Chat.svelte`: the change of `design.md`, nothing else. `wc -l` of `Chat.svelte` is at most 4675.
- [x] 2.2 `e2e/reasoning-effort.e2e.ts`: T1 and T2 as `design.md` says. No other case changes; the file stays under 800 lines.
- [x] 2.3 Green: R1–R4 (`e2e-green.log`); the whole `e2e/reasoning-effort.e2e.ts` (`e2e-reasoning.log`); T2 with `--repeat-each=10 --workers=5` (`t2-repeat.log`); C2 with `--repeat-each=5 --workers=5` three times (`c2-repeat-{1,2,3}.log`); `e2e/queue-order.e2e.ts`, `e2e/stop-before-answer.e2e.ts`, `e2e/empty-chat-id-writes.e2e.ts`, `e2e/note-chat-draft.e2e.ts`, `e2e/reasoning-effort.e2e.ts` and `e2e/draft-restore.e2e.ts` in one run (`e2e-file.log`).

## 3. Verification

- [x] 3.1 Run and save: `make test-frontend`, `make typecheck` (ceiling 7568; if the count falls, report it), `make lint-scoped`, `make fmt-check`, `make anti-drift`, `make doc-gate`, `make decisions-verify`.
- [x] 3.2 `make verify-ui SHARD=i/3` for every shard that holds a changed or new spec, and `make verify-ui-ocu`, with dev-bg stopped.

## 4. Docs

- [x] 4.1 The new decision record and the two edits of the setup-gate record, as `design.md`, "Docs".
- [x] 4.2 The orchestrator archives this change in the PR and applies the spec deltas.

## 5. Fix pass 1 (PR review round 1)

Logs go to `.run/queue/1259/final/fix1/`.

- [x] 5.1 `e2e/note-chat-draft.e2e.ts`: case N8 of `design.md`, "Fix pass 1". Run it on the round-1 head (`n8-red.log`): it must fail at the menu's label.
- [x] 5.2 `Chat.svelte`: the restore skips the mode in the note chat panel. `wc -l` is at most 4675.
- [x] 5.3 Green: N8 (`n8-green.log`); `e2e/note-chat-draft.e2e.ts` and `e2e/draft-restore.e2e.ts` whole (`e2e-green.log`); the six send specs of task 2.3 in one run (`e2e-file.log`).
- [x] 5.4 `make typecheck`, `make lint-scoped`, `make fmt-check`, `make anti-drift`, `make doc-gate`, `make decisions-verify`; `make verify-ui SHARD=i/3` for the shard that holds `e2e/note-chat-draft.e2e.ts`.
- [x] 5.5 The decision record, as "Fix pass 1", "Docs".
