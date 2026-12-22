# Tasks

## 1. Red first

- [x] 1.1 Add the unit tests U1–U9 of `design.md` to `src/lib/components/chat/early-stop.test.ts`. Run them before changing `early-stop.ts` and save the output as `.run/queue/1245/unit-red.log`. They must fail on the missing behaviour, not on a type or import error alone.
- [x] 1.2 Add the cases F1–F5 of `design.md` to `e2e/stop-before-answer.e2e.ts` (549 lines; it must stay under 800).
  - Reuse `openSavedChat`, `editUserMessage`, `answerStopped`, `sentOnce`, `sendAndStop` and `carrying`. F1/F3 share the delete step and F2/F4 share the leave-and-return step: write each once.
  - If the file would pass 800 lines, move the F cases to a new spec and move the helpers they share into `e2e/chat-send-fixtures.ts`. Do not copy: `make anti-drift` is at 2.95% against a 3% gate.
  - Delete: the stub holds S1's completion, so the backend never stores S1. `DELETE /api/v1/chats/{C}/messages/{id}` then returns C unchanged, and the page takes that history (`Messages.svelte` `deleteMessage`). Assert S1's text is gone before the next step.
  - Leave and return (F2, F4): use in-app navigation only. A `page.goto` reloads the page, which drops both the module-level record and S1's in-flight request. Assert that S1's completion request is still unanswered after the return (the stub's log has no answer for it).
  - F5: send S with `sendText` and press Stop with `stopButton` (`sendAndStop` waits for a completion request that never comes here). After opening B, assert that B's messages show before releasing the held request.
  - F5: open B and return to C through their sidebar links (`a[href="/c/<id>"]`), so the `Chat` instance stays. Hold `GET /api/v1/functions/` before the page loads C, so that S waits for setup; assert that no completion request has gone out before the switch (the wait ends on its own after 10 s).
  - Regenerate (F1) may open a menu; use the entry the existing case A6 uses.
  - If a step cannot be driven as written, stop and report what the page does. Do not swap in another trigger without saying so.
- [x] 1.3 Run F1–F5 on unchanged product code and save the output as `.run/queue/1245/e2e-red.log`. F1–F4 must fail at "no completion goes out during the hold" (or at the stop that follows the second completion), and F5 at "Q is sent in C after the return". If one passes, or fails for another reason, stop and report.

## 2. Fix

- [x] 2.1 `early-stop.ts`: the module-level map and callback set, `createEarlyStop(onRelease?)`, `dispose()`, `stop` with the chat id, `held` / `busy` / `waits` with the chat id, the release in `consume`, and `drop` (`design.md`, Change surface). Update the file's doc comments to say what the record is keyed on.
- [x] 2.2 `Chat.svelte`: the call sites of `design.md`. The file stays at 4673 lines or fewer (it is at 4671). The plan is exactly 4673: one `dispose()` line and one `drop` line; the callback stays on the `:166` line, the `destroyed` check joins the existing check on `:2486`, and the `$chatId` arguments stay on their lines. `drop` is the first statement of the retire branch (`design.md`). Pay any further line back inside a function this change touches. Run `npx prettier --check` on it.
- [x] 2.3 Get these green:
  - the unit tests (`unit-green.log`);
  - F1–F5 (`e2e-green.log`) and with `--repeat-each=5` (`e2e-repeat.log`);
  - the whole `stop-before-answer.e2e.ts`, `empty-chat-id-writes.e2e.ts`, `note-chat-draft.e2e.ts` and `reasoning-effort.e2e.ts` (`e2e-file.log`).

## 3. Verification

- [x] 3.1 Run these and save the logs under `.run/queue/1245/`:
  - `make test-frontend`
  - `make coverage-gate PART=frontend` (`early-stop.ts` is a fork-added file, 80% per file)
  - `make typecheck` (ceiling 7570)
  - `make lint-scoped`
  - `make fmt-check`
  - `make anti-drift`
  - `make doc-gate`
  - `make decisions-verify`
  - `make verify-ui SHARD=i/3` for the shard that holds the changed spec
  - `make verify-ui-ocu`
- [x] 3.2 (The PR body also states the items of `design.md` Review focus that are marked "stated in the PR".) Add a bullet to `docs/decisions/implemented/bug-fix/2026-12-21-stop-before-answer.md`: the hold and its release are keyed by chat id at module level (#1245), why the per-task stop was not used, that a send leaving at the retire check drops its record without a release, and the lifetime of a hold whose request never settles.

## Risk packs

| Pack                                           | Selected    | Reason                                                                                                                   | Evidence                                                                                              |
| ---------------------------------------------- | ----------- | ------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------- |
| Public API / CLI / script entry                | no          | No route or script changes.                                                                                              | n/a                                                                                                   |
| Config / project setup                         | no          | No config changes.                                                                                                       | n/a                                                                                                   |
| File IO / path safety / overwrite              | no          | No file handling changes.                                                                                                | n/a                                                                                                   |
| Schema / columns / units / field names         | no          | No data shape changes.                                                                                                   | n/a                                                                                                   |
| Auth / permissions / secrets                   | no          | The admin-only per-task stop route is left as it is (non-goal).                                                          | n/a                                                                                                   |
| Concurrency / shared state / ordering          | yes         | A module-level record shared by instances; who drains the shared queue; release ordering; releases during a chat switch. | U1–U9, F1–F5; R5, R7 and the destroyed-instance guard by code reading (review-only, stated in the PR) |
| Resource limits / large input / discovery      | no          | The callback set holds one entry per mounted `Chat`; `dispose()` removes it.                                             | U6                                                                                                    |
| Legacy compatibility / examples                | yes         | The #1229, #1236, #1239 and #1242 cases; chats with no id; other chats; the failed-send rule.                            | The four whole spec files of 2.3; U1 (another chat), U5 (no id), U8 (failed send)                     |
| Error handling / rollback / partial outputs    | yes         | A failed request ends the hold and moves nothing on (R4); one that never settles keeps the hold (R6).                    | U8 for R4; R6 is an accepted limit stated in the PR                                                   |
| Release / packaging / dependency compatibility | no          | No dependency changes.                                                                                                   | n/a                                                                                                   |
| Documentation / migration notes                | yes (light) | Decision record bullet and spec delta.                                                                                   | `make doc-gate`, `make decisions-verify`                                                              |
