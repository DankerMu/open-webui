# Tasks

All logs go to `.run/queue/1266/final/`. Browser runs: `SEED_EMAIL=admin@harness.local SEED_PASSWORD=harness-admin-pw npx playwright test <spec files> [--grep …] [--repeat-each=5]` against `make dev-bg`.

## Risk packs

- Legacy compatibility: selected. Every chat load passes through the changed lines; a chat with an active task, a pending ask-user and the current reply's ending must not change. Evidence: R2, U14 rows a, e and h, the seven send specs unchanged, the three `verify-ui` shards, `make verify-ui-ocu`. A reply paused for a tool approval: a stated decision, by code reading.
- Concurrency / shared state / ordering: selected. The call sits after the task read and the stale-load check. Evidence: R2, code reading (must preserve 6).
- Error handling / partial outputs: selected. The rule repairs a row left by an interrupted send. Evidence: R1, U14.
- Documentation: selected. Tasks 4.x.
- Auth, Public API, Config, File IO, Schema, Resource limits, Release: not selected. `constraints.yaml` changes by one ratchet number, flagged in the PR.

## 1. Red first

- [x] 1.1 `early-stop.test.ts`: U14 of `design.md`. Run it before the function exists (`unit-red.log`).
- [x] 1.2 `e2e/unnamed-chat-send.e2e.ts`: R1 and R2 of `design.md`.
- [x] 1.3 Run R1 and R2 on unchanged product code (`e2e-red.log`). R1 must fail at "the other column has ended"; R2 must pass. If a case behaves otherwise, stop and report.

## 2. Change

- [x] 2.1 `early-stop.ts` and `Chat.svelte`: the change of `design.md`, nothing else. After `make fmt`, `wc -l` of `Chat.svelte` is at most 4675.
- [x] 2.2 `constraints.yaml`: the typecheck ceiling to the count `make typecheck` reports (7565 measured).
- [x] 2.3 Green: the unit suite (`unit-green.log`); R1 and R2 (`e2e-green.log`); the whole spec with `--repeat-each=5` (`e2e-repeat.log`); `e2e/unnamed-chat-send.e2e.ts`, `e2e/queue-order.e2e.ts`, `e2e/stop-before-answer.e2e.ts`, `e2e/empty-chat-id-writes.e2e.ts`, `e2e/note-chat-draft.e2e.ts`, `e2e/reasoning-effort.e2e.ts` and `e2e/draft-restore.e2e.ts` in one run (`e2e-file.log`).

## 3. Verification

- [x] 3.1 Run and save: `make test-frontend`, `make coverage-gate PART=frontend`, `make typecheck`, `make lint-scoped`, `make fmt-check`, `make anti-drift`, `make doc-gate`, `make decisions-verify`.
- [x] 3.2 `make verify-ui SHARD=i/3` for all three shards (every chat load passes through the changed lines) and `make verify-ui-ocu`, with dev-bg stopped.
- [x] 3.3 The PR diff by the repository's formula stays at or under 400 lines; report the count.

## 4. Docs

- [x] 4.1 The new decision record and the cross-link, as `design.md`, "Docs".
- [x] 4.2 The orchestrator archives this change in the PR and applies the spec delta.
