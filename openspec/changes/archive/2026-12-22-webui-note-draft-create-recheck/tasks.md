# Tasks

## 1. Red first

- [x] 1.1 Add U11 of `design.md` to `src/lib/components/chat/early-stop.test.ts`. Run the file on the unchanged `early-stop.ts` and save `.run/queue/1250/unit-red.log`. U11 must fail on the unmarked replies; every other test passes.
- [x] 1.2 Add N5, N6 and N7 of `design.md` to `e2e/note-chat-draft.e2e.ts`, on one shared helper. Reuse `withNote`, `openDraft`, `noteChatCreations`, `noteChats`, `historyMenu`, `newChat`, `hold`, `sendText`, `carrying`, `stopButton`, `SETTLE_MS`. Do not copy blocks: `make anti-drift` is at 2.93% against a 3% gate.
  - Read S1's chat id from the response of the held `POST`.
  - Send S3 only after the list `GET /api/v1/notes/{id}/chats` that follows the `POST` has answered.
  - N5: before "no chat is marked Current", assert that the menu lists both chats, so the check is not vacuous. Count the rows whatever their label: the current row's accessible name is "Chat Current". Close the menu before S3.
  - N7: close the panel with its Close button (`aria-label` "Close", scoped to the panel). Assert "no completion carries S1" after step 5 as well as in step 7.
  - Find S3's request by its text (as N1 does), not by index.
  - Register the waits for the `POST` response and the list `GET` before releasing the hold.
  - N6: pick C through the history menu's row, scoped to the menu (the page has another button named "Chat").
  - Use soft assertions with the names of `design.md`.
  - Run the browser cases as task 2.3 names.
- [x] 1.3 Run N5, N6 and N7 on unchanged product code and save `.run/queue/1250/e2e-red.log`. N5 and N6 must fail at the assertions `design.md` names and at no other. N7 must fail at "no completion carries S1"; it may fail at later steps too: report which. If a case passes, N5 or N6 fails elsewhere, or a step cannot be driven as written, stop and report what the page does.

## 2. Fix

- [x] 2.1 `early-stop.ts`: `drop(ids, messages?)` as in `design.md`; update its doc comment.
- [x] 2.2 `Chat.svelte` `sendMessage`: the `abandon` closure, the exit before the create through it, and the re-check after `await onCreateEmbeddedChat()`, exactly as in `design.md`. Nothing else in the file changes. `wc -l` is 4675 and `make fmt-check` passes. If the count differs, stop and report.
- [x] 2.3 Green, each browser run as `SEED_EMAIL=admin@harness.local SEED_PASSWORD=harness-admin-pw npx playwright test <spec files> [--grep …] [--repeat-each=5]` against `make dev-bg`: the unit file (`unit-green.log`); N5–N7 (`e2e-green.log`); N5–N7 with `--repeat-each=5` (`e2e-repeat.log`); the whole `note-chat-draft`, `stop-before-answer`, `empty-chat-id-writes` and `reasoning-effort` specs (`e2e-file.log`).

## 3. Verification

- [x] 3.1 Run and save under `.run/queue/1250/`: `make test-frontend`, `make coverage-gate PART=frontend`, `make typecheck` (ceiling 7570; the count fell to 7569 and the ceiling follows in this PR), `make lint-scoped`, `make fmt-check`, `make anti-drift`, `make doc-gate`, `make decisions-verify`.
- [x] 3.2 `make verify-ui SHARD=i/3` for the shard that holds `note-chat-draft.e2e.ts`, and `make verify-ui-ocu` with dev-bg stopped.

## 4. Docs

- [x] 4.1 `docs/decisions/implemented/bug-fix/2026-12-21-first-send-setup-gate.md`: under the note chat bullet (#1242), add a sub-bullet: the first send re-checks its context after the create (#1250); what an abandoned send leaves (an empty chat in the list); the shared exit.
- [x] 4.2 The PR body states the limits of the proposal and the rows of `design.md` that are covered by code reading only.

## Risk packs

- Concurrency / shared state / ordering: selected. N5, N6, N7; the states table.
- Error handling / rollback / partial outputs: selected. The empty chat left by an abandoned create is asserted and stated; row 7 by code reading.
- Legacy compatibility / examples: selected. The exit before the create is unchanged in behaviour: U11, N1–N4 and the send specs.
- Documentation / migration notes: selected (light). Task 4.
- Public API, Config, File IO, Schema, Auth, Resource limits, Release: not selected. No such surface changes.
