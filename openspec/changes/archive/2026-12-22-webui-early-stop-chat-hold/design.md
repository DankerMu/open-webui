# Design

## Change surface

- `src/lib/components/chat/early-stop.ts`:
  - A module-level `Map` from reply id to chat id, for stops recorded in a chat that has an id, and a module-level set of release callbacks.
  - `createEarlyStop(onRelease?)` registers the callback and returns `dispose()` to drop it.
  - `stop(messages, message, chatId)` also writes the map when `chatId` is not empty.
  - `held(messages, chatId)`: a recorded reply id is in `messages` (as today), or `chatId` is not empty and the map holds a stop for it. `busy(history, chatId)` and `waits(chatId, history)` use it.
  - `consume(ids, messages)`: same signature and return value. It also removes the ids from the map, after the instance's own sets are cleared. For each chat whose last entry went, it calls every registered callback with that chat id, unless the reply is in `messages` with an error. It iterates a copy of the callback set, because a callback starts a send synchronously.
  - `drop(ids)`: removes the ids from the instance's sets and from the map, and calls no callback.
- `src/lib/components/chat/Chat.svelte` (line numbers on `main` `f4a3a172d9`):
  - `:166` passes a callback: when the released chat is the one on screen and the page is not loading, call `processNextInQueue` for it.
  - The unmount cleanup (`:1641`) calls `earlyStop.dispose()`.
  - `processNextInQueue` returns when `destroyed`. The check joins the existing first check on `:2486`, so it adds no line.
  - The retire check of `sendMessage` (`:3310-3316`) calls `earlyStop.drop(ids)` as the first statement of its branch, before the loop that marks the replies done (`:3311-3314`). That loop can throw. `deleteMessage` removes the reply from the same `history` object, and swaps in the server's copy only after its request answers (`Messages.svelte`). A retirement during that request, or after a failed one, therefore enters the branch with `history === held` and the reply gone. A `drop` placed after the loop would be skipped, and the `finally`'s `consume` would then release in the middle of the switch.
  - `$chatId` is passed to `busy` (`:2491`, `:3176`), `stop` (`:3781`) and `held` (`:3854`, `:3885`). `waits` (`:3820`, `:4391`) already takes it.

## Governing invariant

A stop that is still to be requested at an answer holds its chat, by chat id, from the Stop until that send's `consume` (or its `drop`, when it never made a request), in every `Chat` instance of the page. When the hold ends, the instance that shows the chat moves its queue on, once.

## Which chat id is recorded

`stopResponse` records `$chatId` at the Stop (`:3781`). The late stop uses `res.chat_id || _chatId` (`:3691`). For a saved chat they are the same id: a pending reply is only found in the history of the chat that sent it. A temporary or embedded send gets its id during the send setup (`:3318-3340`); a Stop after that records that id, a Stop before it records nothing. A new chat has no id until the answer. With no id, nothing is written to the map and the reply-id match applies as today.

## State table

Saved chat C. Send S1 is stopped before its answer; its request is still in flight. "Late stop" is the stop by chat id at S1's answer.

| #   | Before the answer                            | `main`                                                      | With the change                           |
| --- | -------------------------------------------- | ----------------------------------------------------------- | ----------------------------------------- |
| 1   | Nothing else (D1, D3)                        | Held: the reply id is in `history`.                         | Held, by the reply id and by the chat id. |
| 2   | S1's user message or reply is deleted        | Not held. A new send goes out and the late stop cancels it. | Held by the chat id.                      |
| 3   | Leave C and return, same instance            | Held only if the reloaded history has the reply id.         | Held by the chat id.                      |
| 4   | Leave C and return through a remount         | Not held: the new instance has no record.                   | Held: the record is module-level.         |
| 5   | The user opens chat B and sends there        | B is not held.                                              | Same: the record is keyed by C.           |
| 6   | A chat with no id (new chat, cases A, C, D2) | Reply-id match and `unnamed`.                               | Same: nothing is written to the map.      |

## Release

| #   | How the send ends                                                    | Who moves C's queue on                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| --- | -------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| R1  | The answer arrives, the reply is still in `history`, same instance   | The release callback calls `processNextInQueue(C)`. The `finally` (`:3409`) then calls it again and returns on `processingQueueChats`. One send.                                                                                                                                                                                                                                                                                                                                                                                                         |
| R2  | The answer arrives after a delete (state 2)                          | The release callback. The `finally` does not drain: `consume` returns false, the reply is gone. On `main` nothing would drain.                                                                                                                                                                                                                                                                                                                                                                                                                           |
| R3  | The answer arrives in a destroyed instance (state 4)                 | The live instance's release callback. The destroyed instance's `processNextInQueue` returns at once.                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| R4  | The request fails: the reply has an error                            | Nobody. `consume` runs in the same `finally` and removes the record, so the hold ends, but it calls no callback and returns false. The queue stays, as on `main`: a drain would put the queued message under the errored reply, which the composer itself refuses (`:3198-3205`). Both error paths write the reply back into the `history` that `consume` reads (the `.catch` in `sendMessageSocket` and the last line of `handleOpenAIError`), so this holds after a delete, a return or a remount too.                                                 |
| R5  | The live instance is loading when the release comes                  | The callback does nothing. The load path drains when it ends (`navigateHandler`, `:883-887`), and the chat is no longer held then.                                                                                                                                                                                                                                                                                                                                                                                                                       |
| R6  | The request never settles                                            | The chat stays held until the page is reloaded. On `main` leaving the history ended the hold. Accepted: `fetch` rejects on a network failure, and a reload clears the record.                                                                                                                                                                                                                                                                                                                                                                            |
| R7  | The release comes while the live instance shows another chat or page | Nobody at that moment. C's queue stays under `C`, and the load path drains it when the user returns (`:887`).                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| R8  | The send left at the retire check before any request (`:3310-3316`)  | Nobody. `drop` removes the record without a release. The queue stays under its chat and the load path drains it on the return. On `main` the `finally` drained it there when the reply was still in `history` (#1249). Two cases keep the user in place, so no return follows: a delete during the setup wait whose request has answered (the send then leaves here with `history !== held`), and the temporary toggle in a temporary chat that already has an id. The queue then waits for the next drain; in the second case `main` drains it at once. |

`consume` clears the instance's sets and the map before it calls the callbacks, so `held` and `busy` are already false for the released chat when `processNextInQueue` runs.

With a real backend the stopped send's placeholder is stored with `done: false` (`main.py:1481-1525`). After a reload or a remount the released chat is then still busy through that reply, the callback returns, and the queue moves on through the `chat:tasks:cancel` handler (`:1270-1275`). The stub never stores the placeholder, so the browser cases do not show this order.

## Releases during a chat switch

A retirement releases a send that waits for setup (`setupGate.cancelWaiters()`), and that send resumes before the switch has replaced `history` and `$chatId`: `navigateHandler` retires, awaits `saveControls()`, and loads the new history later; `initNewChat` resets `history` at once but clears `$chatId` later. A release callback run at that moment would drain the old chat's queue into a half-switched view. So a send that leaves at the retire check drops its record without a release (R8). It never made a request, so there is no late stop to wait for.

- `navigateHandler`, with the reply still in `history` (#1249): on `main` the `finally` drains C's queue and the message it takes is dropped. With the change nothing drains; the message stays under `C` (F5).
- `navigateHandler` after a delete, and `initNewChat`: on `main` nothing drains, because the reply is not in the `history` the send sees. Same with the change. This includes a delete whose request has not answered yet, where the reply is gone from the same `history` object: `drop` runs before the done-marking loop that would throw there.
- `initEmbeddedDraft` (PR #1248, case N4 of `e2e/note-chat-draft.e2e.ts`): nothing drains on `main`, and nothing with the change. N4 must stay green.

What stays: the release callback can still run inside `navigateHandler`'s `await saveControls()`, when the answer of a stopped send arrives while the user is switching away from C. That await is a real round trip only when the controls changed; otherwise no answer can arrive inside it. The page is not loading yet and `$chatId` is still C, so the callback drains C's queue in C's still intact view. The queued message is then sent in C, as the `finally` does on `main` when the reply is in `history`. It is lost only if a setup step is in flight at that moment too: it then waits at the gate, and is dropped if `loadChat` has replaced `history` before the gate opens. `initEmbeddedDraft` opens with the same `await saveControls()` and has the same window.

This matters where the reply is missing from the history the page shows: after a delete, after a return in the same instance whose reload lacks the reply, and after a remount, where the destroyed instance's answer runs the live instance's callback. There the message is in the queue only because of the new hold. On `main` it would have gone out at once, and the late stop would have cancelled it. So in this window the outcome is a lost message in place of a cancelled reply. It needs a changed control, the stopped send's `consume` inside that request, and a setup step in flight. It is accepted and stated in the PR.

## Sibling surfaces

- `sendMessage`'s `finally` (`:3409`): unchanged. After a `drop` it finds no stop and returns false.
- The queue drain in `chatCompletionEventHandler` (`:2877`): unchanged; it reads `busy` through `processNextInQueue`.
- The late stop (`:3690-3691`): unchanged. `stopped(id)` still reads the instance's own set.
- `Messages.svelte` → `Message.svelte` → `UserMessage.svelte` `held` prop (`:4391`): unchanged; it calls `waits`.
- `sendQueuedMessageNow` (`:2525`) and the queue-off branch of `submitHandler` (`:3191-3195`): unchanged (out of scope).
- `onUpdate` (`:1880`), `stopResponse`'s own `processNextInQueue` (`:3815`), the `chat:tasks:cancel` handler (`:1270-1275`) and `navigateHandler`'s load path (`:887`): they call `processNextInQueue`, which now also reads the chat-id hold through `busy`, and returns in a destroyed instance.
- `Messages.svelte` `deleteMessage`: unchanged.

## Seams under test

- `early-stop.ts` through its unit tests (`src/lib/components/chat/early-stop.test.ts`).
- The browser, in `e2e/stop-before-answer.e2e.ts`, with its existing stub (`chat-send-fixtures.ts` `stubSend`) and helpers (`openSavedChat`, `editUserMessage`, `answerStopped`, `sentOnce`).

## Required evidence

Unit tests. The module-level state is shared by every test in the file, so each test consumes what it records.

- U1: after `stop(messages, reply, 'C')`, `held({}, 'C')` is true, `held({}, 'B')` and `held({}, '')` are false.
- U2: a second `createEarlyStop()` gives `held({}, 'C')`, `busy({ messages: {}, currentId: null }, 'C')` and `waits('C', { messages: {} })` all true.
- U3: `consume(ids, {})` returns false; afterwards `held({}, 'C')` is false in both instances, and each registered callback was called once with `'C'`. Inside the callback, `held({}, 'C')` and `busy({ messages: {}, currentId: null }, 'C')` are already false.
- U4: two stopped sends in C. After the first `consume` the chat is still held and no callback ran; after the second it is released and each callback ran once.
- U5: `stop(messages, reply, '')` writes no chat record: `held({}, '')` is false, `held(messages, '')` is true, and `consume` calls no callback.
- U6: after `dispose()`, a release does not call that instance's callback.
- U7: `consume` for a send that was never stopped calls no callback.
- U8: `consume(ids, messages)` where the reply is in `messages` with an error: it returns false, `held({}, 'C')` is false afterwards, and no callback ran.
- U9: `drop(ids)` after a stop in C: `held({}, 'C')` and `held(messages, '')` are false, no callback ran, and a later `consume(ids, messages)` returns false and calls no callback.

Browser cases. The message queue is on. F1–F4 each open a saved chat C with one finished turn (`openSavedChat`), send S1 and stop it before its answer (`sendAndStop`); the stub holds S1's completion. F5 has its own setup: its send never reaches the completion request, so it cannot use `sendAndStop`, which waits for one.

- **(F1) delete, then reply actions and Edit then Send.** Delete S1's user message. Expected: S1's text is gone. Click Regenerate on the finished reply, then Continue, then Edit then Send on the first user message. Expected over 1 s after each: no completion request beyond S1's, and the editor keeps its text. Release S1's answer (`answerStopped`). Confirm the edit again. Expected: exactly one completion carries the edited text, with `chat_id` C, and only the answer-time stop follows the answer (`sentOnce`). On `main` the first gated action already sends.
- **(F2) remount, then Edit then Send.** Leave C by an in-app navigation that unmounts `Chat`, and return to C the same way; no full page load. Expected: C shows its finished turn. Edit then Send on the first user message. Expected: no completion request beyond S1's over 1 s. Release S1's answer. Confirm again. Expected as F1. On `main` the edit sends before the answer.
- **(F3) delete, a composer message queued during the hold.** Delete S1's user message, then send Q from the composer. Expected: Q is in the queue, and no completion beyond S1's goes out over 1 s. Release S1's answer. Expected: exactly one completion carries Q, with `chat_id` C, Q shows on the page as a user message, and only the answer-time stop follows the answer. On `main` Q goes out before the answer.
- **(F4) remount, a composer message queued during the hold.** As F2 up to the return, then send Q from the composer. Expected and release as F3. Q showing on the page proves the live instance sent it.
- **(F5) a stopped send that never went out keeps the queue with its chat (R8).** Create a second saved chat B. Load C with `GET /api/v1/functions/` held (the `hold` helper, as `e2e/note-chat-draft.e2e.ts`), so that a send waits for setup. Send S with `sendText`, press Stop (`stopButton`), send Q, as N4 does. Expected: Q is in the queue and no completion request has gone out. Open B by an in-app navigation that keeps the `Chat` instance (the sidebar link of B). Expected: B's messages show, so the history has been replaced. Release the held request and wait 1 s. Expected: no completion request. Return to C the same way. Expected: exactly one completion request, Q's own (its user message is Q), with `chat_id` C, and none for S. On `main` Q is taken out of C's queue during the switch and lost, so no completion follows the return. If F5 passes on unchanged code, report it: the case then stays as a must-preserve case, and (#1249) stays open. If it is red on `main` and green with the change, this PR meets the acceptance criteria of (#1249), which is then closed by hand with it. Two other retirements take the same branch, the unmount and the `NEW_TEMPORARY_CHAT` shortcut; they are covered by code reading only and are not run in a browser.
- Every case: no console error.
- Deleting the stopped send's reply in place of its user message (the issue's second criterion; it needs a second sibling) has no browser case. It is the same `deleteMessage` path as F1, and for a chat with an id the hold no longer reads the history, which U1 shows with an empty one.
- States 3 and 5 have no browser case. The predicate no longer reads the history for a chat with an id, so a reload in the same instance (state 3) is the same check as states 2 and 4; U1 and U2 cover it. U1 covers another chat (state 5).

Must preserve: the whole `e2e/stop-before-answer.e2e.ts`, `e2e/empty-chat-id-writes.e2e.ts`, `e2e/note-chat-draft.e2e.ts` and `e2e/reasoning-effort.e2e.ts`.

## Non-goals

See the proposal's Out of scope.

## Review focus

- Only `consume` and `drop` remove a chat record, and every exit of a send reaches `consume`.
- The release callback and the `finally` cannot send the same queue twice, and a destroyed instance sends nothing.
- States 5 and 6: another chat, and a chat with no id, are not held by the new record.
- The callback registry does not keep destroyed instances alive: `dispose()` runs on unmount.
- `drop` is the first statement of the retire branch, before the done-marking loop (the same-object delete window), and is called nowhere else; a send that made its request never drops.
- R6's lifetime, and the window that stays during a chat switch, are stated in the PR.
- The PR states that the unmount and `NEW_TEMPORARY_CHAT` shortcut retirements are covered by code reading only (#1249's last criterion), and names the spec file that holds F5 if the F cases move out of `e2e/stop-before-answer.e2e.ts`.
