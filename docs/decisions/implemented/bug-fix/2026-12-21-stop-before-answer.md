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
- "Send now" refuses in a chat that has messages and no id (#1243). This is a failed first send. Before, "Send now" showed nothing and sent the message with the failed reply as its parent and no chat id. Now it shows the composer's error toast, and the message stays queued. The owner chose this on 2026-12-22.
  - Note drafts and temporary chats get their id in the send, so they are not refused.
  - The way out: Regenerate, then "Try Again" on the failed reply. Its answer names the chat, and the queue goes out into it.
  - The composer and "Send now" share one `refuses` helper. It returns its condition, not the toast's id: the page's first toast has id 0. Cases (Q4) to (Q6) cover it.
- Edit then Send on a user message and a follow-up click wait while `earlyStop.waits($chatId, history)` is true (#1239): the chat is `held`, or it is `unnamed`. Otherwise the answer's stop by chat id could cancel the resend in a chat with its id, and in a new chat the edit would go out as a second first send. `UserMessage.svelte` returns before `editMessage`, so the editor keeps the typed text and Send works after the answer; Save is unaffected. `submitMessage` returns at its top. Cases (D1), (D2) and (D3) cover them.
- `e2e/stop-before-answer.e2e.ts` holds the completion answer. Its stub creates a chat row only for a root request without a chat id, as `main.py` `is_new_chat` does. A follow-up without a chat id gets the legacy direct answer: no chat row and no task. Cases (A2) and (A5) assert that no request after the first goes out without a chat id.
- The reply of a stopped, unanswered send is done, so its done-gated actions show. `regenerateResponse` and `continueResponse` return at once while `earlyStop.held(messages)` is true; otherwise they would go out as a second first send without a chat id. `Messages.svelte` `updateChat` writes nothing without a chat id (it posted to `/api/v1/chats/`, a 405), so an edit or rating made then stays local. Cases (A6), (A7) and (A9) cover them.
- Reply actions write no chat row without a chat id (#1238). The same window opens after an early Stop and after a failed first send.
  - `saveChatHandler` (so the Overview node click and Merge Responses) and the chat write of `chatActionHandler` return when the captured id is empty.
  - `Messages.svelte` `deleteMessage` shares the `persisted` helper with `updateChat`.
  - `ResponseMessage.svelte` `feedbackHandler` saves the rating locally and returns before the chat read, the feedback write and `generateTags`. Its `if (!chat)` return now also resets `feedbackLoading`.
  - The effect stays on the page, and nothing replays the skipped writes after adoption. Cases (E1) to (E4) of `e2e/empty-chat-id-writes.e2e.ts` cover them. The completion stub described above now lives in `e2e/chat-send-fixtures.ts`, shared by both specs.
- A queued send runs inside `processNextInQueue`, which holds its chat's lock until the send's answer. A stopped send's own advance therefore found the chat locked, and a message queued after the Stop waited. After a successful dispatch, `processNextInQueue` releases the lock and runs once more for the chat still on screen. A queued send whose answer is an error leaves its reply done, so the re-entry also sends the next queued message at once. Case (A8) covers the stall; it came with the early Stop and did not exist on `main`.
- `Chat.svelte` stayed at 4673 lines through #1229 and #1245. The added lines were paid back by moving the generating check and both "mark replies done" loops into `early-stop.ts`, and by a `stopChat` helper for the two stop-by-chat-id calls. The guards and the queue re-entry were paid by the two `console.log` lines of `regenerateResponse` and `continueResponse` and the braces of one `if`. The check of #1252 wraps the release callback over three lines, so the file has 4675 lines. The owner approved this on 2026-12-22.
- The typecheck ceiling dropped from 7599 to the measured 7588.
- The setup-gate decision still holds: a Stop during the wait does not cancel the send. The recorded stop now follows the send's answer.
- The hold belongs to the chat id (#1245). A delete, a return to the chat or a remount of `Chat` lifted the hold, and the late stop then cancelled the next send.
  - `early-stop.ts` keeps a stop recorded in a chat that has an id at module level, reply id to chat id. `held`, `busy` and `waits` are true for that chat id in every `Chat` instance, whatever the history shows. A chat with no id keeps the reply-id match.
  - The late stop still goes by chat id: the per-task stop is admin-only. Stopping only the answered task would need a change to who may call that route.
  - When `consume` removes a chat's last stop, every live instance is told, also after a failed send (#1252). The one that shows the chat and is not loading moves its queue on. It does not when its page shows a failed reply as the current reply: `earlyStop.failed` checks for an error and no content, as the composer's own refusal does. After a remount, or after a delete or a return when the answer carries an error, the page shows no failed reply, so a message queued during the hold is sent once. When the page shows the failed reply, the release does not move the queue on. One shape still sends under the failed reply, as before: a stopped send that was itself sent from the queue, through `processNextInQueue`'s own re-entry. A destroyed instance's `processNextInQueue` returns at once.
  - A send that leaves at the retire check made no request, so no late stop comes. It drops its record with `drop`, with no release. Its queue stays with its chat and is sent by the next drain, usually the return to the chat (#1249).
  - A hold whose request never settles lasts until a full page reload. `fetch` rejects on a network failure.
