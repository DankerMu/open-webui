# Tasks

## 1. Red first

- [x] 1.1 Add `e2e/note-chat-draft.e2e.ts` with the cases N1, N2 and N3 of `design.md` (Required evidence).
  - Reuse `e2e/chat-send-fixtures.ts` (`hold`, `stubSend`, `sendText`, `MODEL`, `token`). If the spec needs a helper that lives in `e2e/stop-before-answer.e2e.ts` (`uiSettings`, `queueOff`, `carrying`), move it to `chat-send-fixtures.ts` and import it from both specs. Do not copy it: `make anti-drift` is at 2.96% against a 3% gate.
  - Write N1 and N2 as one parametrised case body. N3 shares the setup helper.
  - Seed C with `models: [MODEL]`.
  - In every case, assert before New Chat that no `POST /api/v1/notes/{id}/chat` has gone out (the 10 s setup bound, `design.md`).
  - N3: use a small, non-empty, non-image file (an empty file is rejected at `MessageInput.svelte:929`, and `image/*` takes another branch at `:1105`). Match the upload route on the pathname, because the URL carries `?process=true`. Before the settle window starts, assert that the status route was requested, so that a green N3 has run the upload's `onUpdate`.
  - Use one settle window for "nothing more is sent", at least as long as the one the existing send specs use, and name its length in the spec.
  - N3: attach the file through the composer's file input. Answer the upload and its status stream from the case, as `design.md` describes; `hold` falls back to the backend, so N3 needs its own route that fulfils after the release.
  - Count note chat creations with an exact filter: a POST whose pathname equals `/api/v1/notes/{id}/chat`.
  - Assert the queue through what the composer shows (the queued item's text), not through the store.
  - Delete the note and its chats at the end of each case, after closing the page (`openspec/specs/e2e-chat-cleanup`).
  - If a step cannot be driven as written (for example the held request does not keep `setDefaults` in flight in a note chat), stop and report what the page does. Do not swap in another trigger without saying so.
- [x] 1.2 Run N1, N2 and N3 on unchanged `main` and save the output as `.run/queue/1242/e2e-red.log`.
  - N1 and N2 must fail at "D2's queue is empty" or at "no completion carries S2". N3 must fail at "D2's queue is empty" or at "no completion and no note chat creation".
  - If one passes, or fails for another reason, stop and report.

## 2. Fix

- [x] 2.1 In `Chat.svelte` `initEmbeddedDraft`, call `workspaceChat.retire();` as the first statement of the callback. Pay the line back in the same function by writing the `history` literal on one line. `Chat.svelte` stays at 4673 lines or fewer. Run `npx prettier --check` on it.
- [x] 2.2 Get these green:
  - N1, N2 and N3 (`e2e-green.log`);
  - N1, N2 and N3 with `--repeat-each=5` (`e2e-repeat.log`);
  - `stop-before-answer.e2e.ts` whole, if a helper moved out of it (`e2e-file.log`).

## 3. Verification

- [x] 3.1 Run these and save the logs under `.run/queue/1242/`:
  - `make test-frontend`
  - `make typecheck` (ceiling 7570)
  - `make lint-scoped`
  - `make fmt-check`
  - `make anti-drift`
  - `make doc-gate`
  - `make decisions-verify`
  - `make verify-ui SHARD=i/3` for the shard that holds the new spec
  - `make verify-ui-ocu`
- [x] 3.2 Add a bullet to `docs/decisions/implemented/bug-fix/2026-12-21-first-send-setup-gate.md`: the note chat's New Chat retires too (#1242), and why `workspaceReconciliation.retire()` is not called there.

## 4. Fix pass 1 (review round 1)

- [x] 4.1 Add case N4 of `design.md` to `e2e/note-chat-draft.e2e.ts`. Run it on the reviewed head `dd4ed9f941` and save the output as `.run/queue/1242/n4-red.log`. It must fail at "Q is sent in C after the return".
- [x] 4.2 Move `workspaceChat.retire();` from the top of the `initEmbeddedDraft` callback to the line directly above `history = { messages: {}, currentId: null };`. No other change. `Chat.svelte` stays at 4671 lines.
- [x] 4.3 N2 asserts that the settings response the page received has `ui.enableMessageQueue === false`, so that the case cannot pass with the patch missing.
- [x] 4.4 Get N1–N4 green, also with `--repeat-each=5`, and rerun every command of 3.1. Save the logs with the suffix `-fp1`.

## Risk packs

| Pack                                           | Selected    | Reason                                                                                                                                                                                                                       | Evidence                                                                                 |
| ---------------------------------------------- | ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| Public API / CLI / script entry                | no          | No route or script changes.                                                                                                                                                                                                  | n/a                                                                                      |
| Config / project setup                         | no          | No config changes.                                                                                                                                                                                                           | n/a                                                                                      |
| File IO / path safety / overwrite              | no          | No file handling changes.                                                                                                                                                                                                    | n/a                                                                                      |
| Schema / columns / units / field names         | no          | No data shape changes.                                                                                                                                                                                                       | n/a                                                                                      |
| Auth / permissions / secrets                   | no          | No access checks change.                                                                                                                                                                                                     | n/a                                                                                      |
| Concurrency / shared state / ordering          | yes         | The `''` queue, the epoch and the setup waiters at New Chat.                                                                                                                                                                 | N1, N2, N3                                                                               |
| Resource limits / large input / discovery      | no          | Not affected.                                                                                                                                                                                                                | n/a                                                                                      |
| Legacy compatibility / examples                | yes         | New Chat with nothing pending; a saved note chat's own queue.                                                                                                                                                                | S3 in N1 and N2; state 6 by N4; state 5b by code reading (review-only, stated in the PR) |
| Error handling / rollback / partial outputs    | no          | The dropped S1 leaves through the existing `:3312` branch. One failure path changes its leftovers: after a failed embedded create (state 5b) New Chat now clears the `''` queue. It is covered under Legacy by code reading. | n/a                                                                                      |
| Release / packaging / dependency compatibility | no          | No dependency changes.                                                                                                                                                                                                       | n/a                                                                                      |
| Documentation / migration notes                | yes (light) | Decision record bullet and spec delta.                                                                                                                                                                                       | `make doc-gate`, `make decisions-verify`                                                 |
