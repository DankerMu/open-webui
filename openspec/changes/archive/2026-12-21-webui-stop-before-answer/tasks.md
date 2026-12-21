# Tasks

## 1. Diagnosis (no fix; report and stop)

- [x] 1.1 New e2e spec `e2e/stop-before-answer.e2e.ts`. `reasoning-effort.e2e.ts` is at 799 of 800 lines. Reuse `ocu-auth` helpers (`openAuthenticatedPage`, `test`) and the stub patterns from `reasoning-effort.e2e.ts`. If a helper must be shared, move it into a small module rather than copying it.
  - Stub `**/api/chat/completions` with a held answer: the request is recorded and answered only when the test releases it.
  - The answer carries the `chat_id` that the backend would return: a real chat for a new saved chat, created with the existing `createChat` pattern, or the temporary id itself. Include a `task_id` in the answer, so a regression that keeps task ids would show. The one exception is (B2), which copies case (e)'s answer of `{ chat_id }` only.
  - Record every `POST /api/tasks/chat/*/stop` and `POST /api/tasks/stop/*` request.
- [x] 1.2 Write the cases. Each case records every completion request, every `POST /api/tasks/chat/*/stop` and every `POST /api/tasks/stop/*`.
  - **(A) New saved chat.** Send on `/`, press Stop while the completion request is held, then release the answer. The answer carries a real `chat_id` and a `task_id`. Expected after the fix:
    - Stop is hidden at once.
    - Stop is still hidden 1 s after the answer.
    - Exactly one stop by chat id is requested, for the adopted chat id.
    - No `POST /api/tasks/stop/*` is made.
  - **(A2) New saved chat with a queued second message.** Send S1. While its request is held, queue S2 by sending it, then press Stop, then release the answer. Expected after the fix:
    - Stop is hidden at once.
    - `createChat` runs exactly once.
    - S2 is not sent before the answer.
    - S2 is sent after adoption, and its request carries the adopted `chat_id`.
  - **(A5) A message sent after an early Stop.** Send S1, press Stop while its answer is held, send S2 while the answer is still held, then release. Expected after the fix:
    - `createChat` runs exactly once.
    - S2 is not sent before the answer.
    - S2 is sent after adoption, and its request carries the adopted `chat_id`.

    Diagnosis result: on `main` this case is red at "S2 is sent after adoption". S2 is queued under `''` and moves to the adopted id, but the stub emits no done event, so nothing advances the queue. With the fix, the queue advances under the adopted id after the recorded stop. The guard role is carried by "S2 is not sent before the answer", "S2 carries the adopted chat id" and "no request after S1 goes without a chat id" (`mutant-busy.log`). Under the corrected stub, "createChat once" cannot fail: a second message always has a parent_id. It is a secondary assertion only.

  - **(A3) Early Stop, then New Chat.** Send, press Stop while held, click New Chat in place, then release the answer. Expected after the fix: a stop by chat id is still requested for the answered chat id. A retirement must not lose a Stop the user pressed.
  - **(A4) Stop during the setup wait.** Hold the setup the way the #1219 cases do (`freshLoadHeld` in `reasoning-effort.e2e.ts`; move that helper to a shared module if needed). Send, press Stop while the send waits, release the setup, then release the answer. Expected after the fix:
    - Stop is hidden at once.
    - The completion request is still made (#1219).
    - A stop by chat id is requested for the adopted chat after the answer.
  - **(B) Temporary chat, answer with a `task_id`** (the issue's mechanism 2). Same steps with temporary chat on. Expected after the fix:
    - Stop is hidden at once and stays hidden after the answer.
    - After the answer, a stop by chat id is requested for the `temporary:` id.
    - No `POST /api/tasks/stop/*` is made.
  - **(B2) Temporary chat, answer without task ids,** exactly like case (e)'s stub, which answers `{ chat_id }` only. Same steps and expectations as (B). The stop by chat id after the answer is unconditional, because the frontend cannot know whether a task exists. Record what happens on `main`.
  - **(E) Case (e) as it was before its workaround.** Copy case (e) from `git show 1bd8170f5c^:e2e/reasoning-effort.e2e.ts` (around `:589`): press Stop as soon as `requests.length === 1`, without waiting for the answer. Run it on `main` with `--repeat-each=10` (`diag-e.log`). It may live only in a scratch copy for the diagnosis and does not need to be committed.

- [x] 1.3 Run (A), (A2), (A3), (A4), (A5), (B) and (B2) on `main` and save the run as `.run/queue/1229/diag-red.log`. Name the failing assertion for each one, or say that it passed. (A) is expected to fail at "Stop hidden at once". (A2) may fail there too. If it passes on `main`, that is because S2 stays queued until the reply finishes; record that.
- [x] 1.4 Explain case (e)'s mechanism, using (E) and (B2).
  - Method: `--trace on` and/or temporary instrumentation. Instrumentation stays in the working copy only and is reverted before the report.
  - Candidates to rule in or out:
    - `hasPendingAssistantResponse`;
    - a toast or console error from `stopTasksByChatId` on a temporary id;
    - `sendMessageSocket`'s cloned `responseMessage` written back;
    - `releaseFirstSendEvents` or socket events, such as `chat:reload` or `chat:active` false calling `loadChat()` (`:1235-1263`), which replaces `history` and `taskIds`;
    - `history` reassigned on adoption;
    - `isActive` in `MessageInput.svelte:167-171`;
    - the toggle's own retirement path.
  - Report the confirmed cause with evidence lines: trace step, log line or code line.
  - If (E) and (B2) are green on `main` across the repeat run, the allowed conclusion is "case (e) not reproduced", with the evidence. Then stop and report. Do not invent a cause.
- [x] 1.5 Report and stop. Report:
  - the failing assertions;
  - the confirmed cause for (A) and for (B);
  - any cause that the frontend cannot close;
  - a ranked fix sketch.

  Do not change product code in this pass. The e2e spec file stays as written; it is the red test.

## 2. Fix (separate pass, after the orchestrator accepts the diagnosis)

- [x] 2.1 Extract the early-stop state into a small module with a paired unit test, written first and red. Cover:
  - a stop is recorded only for an id marked pending; a stop for an unmarked id records nothing;
  - the answer, an error answer and an early return after the mark each consume both sets for the send, and a consumed id reports no stop;
  - a multi-model send with several ids;
  - no `clear()` or other export without a real caller (knip in `make anti-drift`).
- [x] 2.2 The pending mark is set by the send side.
  - `sendMessage` marks the response ids as pending when it creates the response messages, before the setup-gate wait.
  - The mark is consumed by the setup-wait drop branch, on the answer, on an error answer, or on any other early return after it was set.
  - `stopResponse` decides "pending" from this mark only, never by inferring it from `done` or `taskIds`.
  - A Stop during the wait is recorded. The send still goes out, per the #1219 rule, and the stop follows its answer.
- [x] 2.3 `stopResponse` on a pending send:
  - record the stop;
  - mark the reply done whatever `$chatId` is;
  - do not advance the `''` queue (`processNextInQueue('')`) before the send is adopted;
  - in the submit handler's queue decision (`Chat.svelte:3176-3180`, today `!lastMessage.done`; `submitHandler` at `:3080`), read the pending mark as well. While a send is pending or not yet adopted, a new message queues even though its reply is done (case A5);
  - read the pending mark in `processNextInQueue`'s own `!lastMessage.done` guard (`:2488`), so that a Stop or a finished upload (`:1898`) cannot drain the `''` queue before adoption.
  - Out of scope, filed separately: "send now" (`sendQueuedMessageNow`, `:2527-2541`) and the `enableMessageQueue === false` branch (`:3193-3196`). Both send at once after `stopResponse`, and this is already the behaviour on `main`.

  Leave the other branches unchanged.

- [x] 2.4 The answer, on a recorded stop:
  - call `stopTasksByChatId(res.chat_id ?? _chatId)`;
  - skip `onToolCallResolved` for the send;
  - keep the reply done;
  - let adoption proceed, then advance the queue under the adopted id.

  An error answer consumes the entry, and the queue then advances as it does today on an error.

- [x] 2.5 Case (e): the diagnosis did not reproduce it. In (E) the Stop always landed after the answer, and the held variant passed 10 of 10. Nothing to close. The workaround waits may stay (AC 3). The PR states this.
- [x] 2.6 Retirement does not drop a recorded stop. Entries are consumed only at the consumption points in 2.2: the drop branch, the answer, an error answer, and any other early return after the mark (case A3). Response ids are fresh uuids, so a stale entry cannot match a later send; `continueResponse` reuses an id, but only after its answer.
- [x] 2.7 `Chat.svelte` stays at or below 4673 lines. The typecheck ceiling of 7599 must not rise.
- [x] 2.8 Green:
  - (A), (A2), (A3), (A4), (A5), (B), (B2) (`e2e-green.log`), plus a `--repeat-each=5` run (`e2e-repeat.log`);
  - the whole `e2e/reasoning-effort.e2e.ts` (`e2e-reasoning.log`);
  - unit (`unit-green.log`).
  - Stub correction (2026-12-21): the completion stub creates a chat only for a root request (`parent_id` null) without a `chat_id`, as `main.py` `is_new_chat` does. A follow-up without one gets the legacy direct answer. (A2) and (A5) assert that no request after S1 goes out without a `chat_id`. All 7 cases were red on `main` again with the corrected stub (`diag-red-2.log`).

## 3. Docs and verification

- [x] 3.1 Add a decision record `docs/decisions/implemented/bug-fix/2026-12-21-stop-before-answer.md`. It covers:
  - the per-send stop flag;
  - why stop by chat id is used (the per-task route is admin-only);
  - case (e)'s cause and its fix;
  - the rejected backend cancel-marker alternative.
- [x] 3.2 Run `make test-frontend`, `make typecheck`, `make lint-scoped`, `make fmt-check`, `make doc-gate`, `make decisions-verify`, `make verify-ui SHARD=i/3` for the shard that runs the new spec (find it with `npx playwright test --list --shard=i/3`), and `make verify-ui-ocu`. The OCU specs drive adoption and `releaseFirstSendEvents`, which this change touches. Run `make dev-stop` at the end.

## Risk packs

- **Concurrency / shared state / ordering (selected).** Stop, answer, adoption and socket events interleave. Covered by 1.2 (A, A2, A3, A4, A5, B, B2), 2.1–2.4 and 2.8.
- **Error handling / rollback / partial outputs (selected).** An error answer and an abandoned send must not leave a stale stop. Covered by 2.1, 2.2 (every exit consumes the mark), 2.4 and 2.6 (case A3).
- **Auth / permissions / secrets (selected).** The fix must use the employee-safe stop by chat id, never the admin-only per-task route. Covered by 1.2 (A, B), which assert no `POST /api/tasks/stop/*`, and by design.md.
- **Legacy compatibility / examples (selected).** Stop after the answer, the queue, and the existing Stop-using cases must stay as they are. Covered by 2.8 (the whole reasoning-effort file) and 3.2 (`verify-ui` shard and `verify-ui-ocu`). The #1219 rule that a Stop during the setup wait does not cancel the send stays: the send still goes out, and the recorded stop follows its answer (2.2).
- **Documentation / migration notes (selected).** Covered by 3.1.
- **Public API / CLI / script entry (not selected).** No route or signature change. The backend is unchanged.
- **Config / project setup (not selected).** No config.
- **File IO / path safety / overwrite (not selected).** Not touched.
- **Schema / columns / units / field names (not selected).** No data shape. The stub answer shape matches the backend's `{chat_id, task_id(s)}`.
- **Resource limits / large input / discovery (not selected).** Not touched.
- **Release / packaging / dependency compatibility (not selected).** No dependency.
