---
id: 2026-12-21-stop-before-answer
title: Keep a Stop pressed before the completion request answers
kind: bug-fix
status: implemented
date: 2026-12-21
supersedes: none
references: 'https://github.com/DankerMu/open-webui/issues/1229; openspec/changes/archive/2026-12-21-webui-stop-before-answer; docs/decisions/implemented/bug-fix/2026-12-21-first-send-setup-gate.md'
---

# Keep a Stop pressed before the completion request answers

## Problem

Stop pressed while a message's completion request was still in flight did not end the turn (#1229).

- **New saved chat.** Before the answer, `$chatId` is `''` and `taskIds` is `null`, so `stopResponse` skipped its whole stop block and only ran `processNextInQueue('')`. When the answer came, `onToolCallResolved` wrote the task ids, and adoption set `$chatId`. The reply was never marked done, and the backend task streamed to the end.
- **Temporary or existing chat.** The stop block ran, but the answer then wrote the answer's task ids back, so Stop showed again. On a real backend the stop request can also reach the server before `create_task` runs, so nothing is stopped.
- **Queue.** Once an early Stop marks the reply done, the queue decision in `submitHandler` and the guard in `processNextInQueue` both read only `done`. A message sent after the Stop then went out with `$chatId === ''` as a second first send, before the first answer had adopted its chat.

## Decision

The fix is frontend only. One per-send flag remembers the Stop until the answer names the chat.

- `createEarlyStop()` (`src/lib/components/chat/early-stop.ts`) keeps two sets of response ids per `Chat.svelte` instance: pending ids and ids with a recorded stop.
  - `sendMessage` marks its response ids pending before the setup-gate wait.
  - A `try`/`finally` around the rest of the send consumes both sets on every exit: the setup-wait drop, the failed embedded create, a missing model, the answer, an error answer, or a throw.
- `stopResponse` records a stop when the current reply's siblings are pending. The decision comes from the mark, never from `done` or `taskIds`.
  - It marks the siblings done whatever `$chatId` is.
  - When `$chatId` is already set, the existing stop by chat id still runs at once. The admin-only per-task loop is skipped for a recorded stop.
  - `processNextInQueue` runs as before but finds the chat held, so it does not drain the `''` queue.
- `earlyStop.busy(history)` replaces the inline "current reply is generating" test in `submitHandler` and `processNextInQueue`. It is also true while a send in this history has a recorded stop and no answer yet. A message sent after an early Stop therefore queues, and the queue waits. The check covers this history only: after New Chat, the retired send does not hold the new chat.
- On the answer, with a recorded stop:
  - `stopTasksByChatId(res.chat_id || _chatId)` is awaited before adoption, even for a retired send;
  - the answer's task ids are not kept (`onToolCallResolved` is skipped);
  - the reply stays done;
  - adoption runs as today.

  The `finally` consumes the marks and then runs `processNextInQueue($chatId)` under the adopted id. It does so only when the reply is still in the current history (the send is not retired) and the reply has no error. The advance comes after `finishSend`, so the queued send does not run inside the first send.

- An error answer consumes the marks. The queue then behaves as it does today on an error.
- **Stop goes by chat id.** `POST /api/tasks/stop/{task_id}` requires `get_admin_user` (`backend/open_webui/main.py:2025-2026`). `POST /api/tasks/chat/{chat_id}/stop` takes `get_verified_user` with an owner check (`:2057-2069`). Only the second works for employees.
- **Case (e) of `e2e/reasoning-effort.e2e.ts` was not reproduced**, so there is nothing to close. The diagnosis ran case (e) as it was before its workaround (`1bd8170f5c^`) 10 times, and it passed every time. Its trace showed the Stop landing after the answer every time, so the old case never pressed Stop before the answer. A variant that holds the answer also passed 10 of 10. The workaround waits stay (AC 3).
- `markRepliesDone` (`early-stop.ts`) is the one "mark every reply of the parent done" helper. `stopResponse` and the `chat:tasks:cancel` handler both call it.

## Alternatives considered

- **Backend cancel marker before `create_task`** (issue, "Alternative"): rejected. The frontend can close the gap once it knows the chat id, and the stop by chat id after the answer covers a task that the earlier stop request missed. A marker would add server state per request, which the frontend fix does not need.
- **Infer "in flight" from `done` or `taskIds`**: rejected. `done` is set by the Stop itself, and `taskIds` is `null` before the answer. Neither tells a stopped, unanswered send from an idle chat.
- **Hold the queue while any send is pending, not only a stopped one**: rejected. Without a Stop, the reply is not done until the backend finishes it, so `done` already holds the queue. If a socket `done` beat the HTTP answer, a pending-based hold would refuse the drain that event triggers, and nothing would retry it. The narrower hold leaves that path as it is.
- **Use the admin per-task stop for a pending send**: rejected. The route is admin-only, and before the answer there are no task ids.

## Consequences

- A stopped send's task may still stream socket events into the done reply until the stop by chat id arrives. `chatCompletionEventHandler` does not check `done`. The e2e stubs emit no socket events, so this path is not tested against a real backend.
- "Send now" and the no-queue send wait for the chat id (#1236). While `earlyStop.unnamed($chatId, history)` is true (no chat id yet, and a send of this history is pending), `sendQueuedMessageNow` leaves the item in the queue, and `submitHandler` queues even with `enableMessageQueue` off. The queue follows the send into the adopted id. After adoption both stop by chat id and send at once, as before; the no-queue send does so only while the queue is empty. Cases (C1), (C2), (C3) and (C3b) cover them.
- With the queue off, a message sent while the chat generates and its queue is not empty joins the queue (#1243). The reply is then stopped, and the queue goes out as one send, in order. The drain is the stop's, the cancel event's, or the end of the first send. Before, the message overtook the queue or went out under the queued message's unfinished reply.
  - `stopResponse` writes its reply back under the reply's own id. It wrote under `history.currentId` after its await. When the cancel event had already sent the queue, that overwrote the new reply, and the page lost the queued message and its reply.
  - A chat without an id keeps the old branch: the message goes out as before. Such a chat is a note draft whose create failed. The stop marks nothing done there and no drain runs while the chat is busy, so a message queued by the new branch would be stranded.
  - When the send that was stopped before its answer then fails and the page shows the failed reply, the queue stays, as with the queue on (#1252).
  - Cases (Q1), (Q2) and (Q3) of `e2e/queue-order.e2e.ts` cover the three drains.
- "Send now" refuses in a chat without an id that holds a failed reply (#1243, narrowed by #1252): the current reply, another column of a send to several models answered with an error, or a reply a message pair was generated under. This is a failed first send. Before, "Send now" showed nothing and sent the message with the failed reply as its parent and no chat id. Now it shows the composer's error toast, and the message stays queued. The owner chose this on 2026-12-22.
  - Note drafts and temporary chats get their id in the send, so they are not refused.
  - #1243 refused in every chat that had messages and no id. The condition is now `earlyStop.orphan`, shared with the queue's drain, and "Send now" sends again in the other such states, as before #1243 and as the composer does there.
    - A first send that waits for a pending workspace save, and `createMessagePair` or `addMessages` while their save is pending: the send waits for the same save and goes out with the saved chat's id.
    - The two states of accepted limit 9: the send goes out with a parent and no chat id, as the composer's does.
  - The trade: a condition on messages and no id would also stop the states of accepted limit 9. It would hold back a queued message in the save waits, though, where `main` sends it with the saved id. The failed-reply condition holds back nothing there.
  - The way out: Regenerate, then "Try Again" on the failed reply. Its answer names the chat, and the queue goes out into it.
  - The composer and "Send now" share one `refuses` helper. It returns its condition, not the toast's id: the page's first toast has id 0. Cases (Q4) to (Q6) cover it.
- A queued message does not go out on its own in a chat whose first send failed (#1252). Three drains of the `''` queue sent it with the failed reply as its parent and no chat id, which the backend answers with no chat row and no task.
  - The triggers: the end of an upload the message waited for; Escape in the composer (`MessageInput.svelte` calls `stopResponse()` on every Escape, and `stopResponse` ends with a drain); and the queue's own re-advance, when the failed first send was itself sent from the queue.
  - `processNextInQueue` now returns while `earlyStop.orphan($chatId, history, namesItself)` is true: the chat has no id, it holds a reply with an error and no content (the composer's own test, here anywhere in `messages`), and the send would not create an id (`namesItself`: a note chat draft or a temporary chat). It returns before it takes anything off the queue and shows nothing, since the user did not act. The message stays queued and visible, and its "Send now" shows the refusal.
  - The condition asks for a failed reply, not for messages. A first send that waits for a pending workspace save, and `createMessagePair` or `addMessages` while their save is in flight, also have messages and no id. There `main` sends the queued message, which waits for the same save and goes out with the saved id; a guard on messages and no id would hold it back.
  - The first way out is the one of "Send now": Regenerate, then "Try Again" on the failed reply. Its answer names the chat and moves the queue to it, and the queue goes out when that reply ends. Regenerate needs the `chat.regenerate_response` permission (on by default).
  - The second way out is a save that names the chat, such as opening the workspace. `persistWebUIChat`'s adoption now moves the `''` queue to the new id, as the send's own adoptions do, so the message stays visible and "Send now" sends it with the id. Without the permission, that save or Edit on the queued item is what is left.
  - Cases (Q7) and (Q8) of `e2e/queue-order.e2e.ts` cover the upload, with a rejected request and with an error answer, and then the first way out. (Q10) covers Escape and (Q11) the re-advance. (Q9) checks that a first message queued behind its upload in an empty new chat still goes out, and (Q12) that it follows a generated message pair into the chat the pair's save names. (Q13) covers "Send now" after an error answer to two models. Unit case (U12) covers `orphan`, and a `persistWebUIChat` unit case the queue move.
- Edit then Send on a user message and a follow-up click wait while `earlyStop.waits($chatId, history)` is true (#1239): the chat is `held`, or it is `unnamed`. Otherwise the answer's stop by chat id could cancel the resend in a chat with its id, and in a new chat the edit would go out as a second first send. `UserMessage.svelte` returns before `editMessage`, so the editor keeps the typed text and Send works after the answer; Save is unaffected. `submitMessage` returns at its top. Cases (D1), (D2) and (D3) cover them.
- `e2e/stop-before-answer.e2e.ts` holds the completion answer. Its stub creates a chat row only for a root request without a chat id, as `main.py` `is_new_chat` does. A follow-up without a chat id gets the legacy direct answer: no chat row and no task. Cases (A2) and (A5) assert that no request after the first goes out without a chat id.
- The reply of a stopped, unanswered send is done, so its done-gated actions show. `regenerateResponse` and `continueResponse` return at once while `earlyStop.held(messages)` is true; otherwise they would go out as a second first send without a chat id. `Messages.svelte` `updateChat` writes nothing without a chat id (it posted to `/api/v1/chats/`, a 405), so an edit or rating made then stays local. Cases (A6), (A7) and (A9) cover them.
- Reply actions write no chat row without a chat id (#1238). The same window opens after an early Stop and after a failed first send.
  - `saveChatHandler` (so the Overview node click and Merge Responses) and the chat write of `chatActionHandler` return when the captured id is empty.
  - `Messages.svelte` `deleteMessage` shares the `persisted` helper with `updateChat`.
  - `ResponseMessage.svelte` `feedbackHandler` saves the rating locally and returns before the chat read, the feedback write and `generateTags`. Its `if (!chat)` return now also resets `feedbackLoading`.
  - The effect stays on the page, and nothing replays the skipped writes after adoption. Cases (E1) to (E4) of `e2e/empty-chat-id-writes.e2e.ts` cover them. The completion stub described above now lives in `e2e/chat-send-fixtures.ts`, shared by both specs.
- A queued send runs inside `processNextInQueue`, which holds its chat's lock until the send's answer. A stopped send's own advance therefore found the chat locked, and a message queued after the Stop waited. After a successful dispatch, `processNextInQueue` releases the lock and runs once more for the chat still on screen. A queued send whose answer is an error leaves its reply done, so in a chat with an id the re-entry also sends the next queued message at once; in a chat without an id it no longer does (#1252; case (Q11) covers a rejected request, the error answer is by code reading). Case (A8) covers the stall; it came with the early Stop and did not exist on `main`.
- `Chat.svelte` stayed at 4673 lines through #1229 and #1245. The added lines were paid back by moving the generating check and both "mark replies done" loops into `early-stop.ts`, and by a `stopChat` helper for the two stop-by-chat-id calls. The guards and the queue re-entry were paid by the two `console.log` lines of `regenerateResponse` and `continueResponse` and the braces of one `if`. The check of #1252 wraps the release callback over three lines, so the file has 4675 lines. The owner approved this on 2026-12-22.
- The typecheck ceiling dropped from 7599 to the measured 7588.
- The setup-gate decision still holds: a Stop during the wait does not cancel the send. The recorded stop now follows the send's answer.
- The hold belongs to the chat id (#1245). A delete, a return to the chat or a remount of `Chat` lifted the hold, and the late stop then cancelled the next send.
  - `early-stop.ts` keeps a stop recorded in a chat that has an id at module level, reply id to chat id. `held`, `busy` and `waits` are true for that chat id in every `Chat` instance, whatever the history shows. A chat with no id keeps the reply-id match.
  - The late stop still goes by chat id: the per-task stop is admin-only. Stopping only the answered task would need a change to who may call that route.
  - When `consume` removes a chat's last stop, every live instance is told, also after a failed send (#1252). The one that shows the chat and is not loading moves its queue on. It does not when its page shows a failed reply as the current reply: `earlyStop.failed` checks for an error and no content, as the composer's own refusal does. After a remount, or after a delete or a return when the answer carries an error, the page shows no failed reply, so a message queued during the hold is sent once. When the page shows the failed reply, the release does not move the queue on. In a chat with an id, one shape still sends under the failed reply, as before: a stopped send that was itself sent from the queue, through `processNextInQueue`'s own re-entry. Without an id the drain now stops there (`orphan`, #1252). A destroyed instance's `processNextInQueue` returns at once.
  - A send that leaves at the retire check made no request, so no late stop comes. It drops its record with `drop`, with no release. Its queue stays with its chat and is sent by the next drain, usually the return to the chat (#1249).
  - A hold whose request never settles lasts until a full page reload. `fetch` rejects on a network failure.

## Accepted limits (#1252)

Decided on 2026-12-22 by the orchestrator, under the owner's delegation of the same day. Each entry says what triggers it, what the user sees, and why it is not changed.

1. **A release inside an await of a chat switch** (#1252 item 2). `navigateHandler` retires the chat, then awaits `saveControls()`, and replaces `history` later; this window needs a changed control. `initEmbeddedDraft` awaits `saveControls()` first, then retires and replaces `history` in one step; a release inside that await drains the old chat in its own page. `initNewChat` replaces `history` before it resets the chat id and sets no loading flag. Its awaits are conditional (the temporary-chat settings, the model selector for a URL model that is missing) and need no changed control. All need a Stop before the answer, a queued message, and the stopped send ending inside that one step.
   - The outcomes: the queued message is sent in its own chat at that moment; or it is dropped, when a setup step is also in flight; or, in the `initNewChat` window, it is sent on the empty history while the chat id is still the old chat's.
   - Closing it means making the retire and the history replacement one step in the chat-switch path, which every chat load runs through. The risk of that rework is larger than the defect.
2. **A dropped send's queue waits for the next drain** (#1252 item 3). After a delete during the setup wait, or the temporary toggle in a temporary chat that has an id, the queued message stays visible under "Send now". One click or the next message sends it. Before #1245 the toggle case sent it at once; that changed with PR #1251.
3. **Temporary chats of one socket share one id** (#1252 item 4). A new temporary chat's first send is not held by a stop recorded for the previous one, and that stop's late request can cancel it. The earlier temporary chat's queue under the shared id is not cleared either: a release, or the next drain, sends its queued message in the new temporary chat's page. The id format is what the backend routes socket events by, so changing it is a backend change.
4. **In a chat with an id, the queue goes on under a failed reply.** The drain has no failed check there: a failure that arrives while the page loads, a failed send that came from the queue (the re-advance), an upload that ends, and Escape. As before #1245. Without an id the drain now stops (`orphan`).
5. **`regenerateResponse` and `continueResponse` check `held`, not `waits`.** After a failed first send, an edit that waits and a switch back to the failed branch, Regenerate can go out as a second first send. The path is long and ends in a second chat row, not in lost text.
6. **`stopResponse` after its await** still clears `taskIds` and writes its reply into the history then shown. When the cancel event already sent the queue, the new send's task ids are cleared; Stop still works by chat id. When the user switched chats during the await, the old reply is added to the new chat's messages as a node nothing links to (PR #1256's review).
7. **A note chat draft whose create failed** keeps its reply pending, so the draft stays busy; New Chat is the way out. **The note editor is not keyed on the note id**, so a first message can land in another note's panel when the user switches notes inside the create's round trip. Both come from the review of PR #1255 (its Risk section).
8. **A first send to several models that fails as a whole** (closed by #1258). The state was: the first column failed and the other columns stayed pending. After an error answer the chat had no id, the composer queued, "Send now" refused, and Stop did nothing. New Chat was the way out, and it dropped the queued message. After a rejected request the chat behaved like a failed first send to one model, but the other columns still stayed pending. Found by the probe for #1252. The fix of (#1258) ends every reply of a request that fails as a whole. The browser cases Q13 (error answer) and Q14 (rejected) of `e2e/queue-order.e2e.ts` hold it; see `2026-12-22-multi-model-request-failure.md`.
9. **The composer, "Send now" and the drain have no guard for a chat without an id that holds no failed reply.** They send with a parent and no chat id, which the backend answers without a chat row; a message queued behind its upload drains that way too.
   - Two states reach it, both found by code reading in the review of the #1252 fixture and not probed: a temporary chat's first send that is abandoned because the toggle is turned off during its setup wait (the reply is marked done without an error, the history stays, the flag is off); and `createMessagePair` in an empty new chat whose create fails. `addMessages` is not called by any component.
   - The two shapes #1243 named (the failed reply deleted; several models with an error answer) are not send paths. A lone failed reply has no Delete button, so it cannot be deleted. After an error answer to several models every reply has failed, so the composer refuses as after any failed reply (#1258). One exception, by code reading: Stop was pressed before the error answer. Stop ended every column, only the first gets the error, and the last column stays current with no error. The composer then sends, as on `main` before (#1258).
   - A guard would need a case in one of the two code-read states, and each needs a rare second event.
   - A third state is one keystroke away: a message pair generated under the failed reply (the Generate Message Pair shortcut). The chat still holds a failed reply, so the queue and "Send now" stop there. The composer still sends: its refusal looks at the current reply only.
10. **"Send now" behind an errored file in an idle new chat** (the fifth criterion of #1243) stays review-only. The history is empty there, so `orphan` is false and the message goes out as the first send.
