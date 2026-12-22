# Design

Line numbers are in `src/lib/components/chat/Chat.svelte` on `main` `a67648a0f8` unless another file is named.

## Change surface

- `submitHandler`: the busy branch and the refusal under a failed reply.
- `sendQueuedMessageNow`.
- `stopResponse`: one write.

## Must add/change

```js
// submitHandler, the busy branch
const queues = ($settings?.enableMessageQueue ?? true) || earlyStop.unnamed($chatId, history);
if (queues || ($chatId && $chatRequestQueues[$chatId]?.length)) {
	// Enqueue the request (unchanged)
	…
	if (!queues) await stopResponse(); // queue off: the stop sends the queue, in order (#1243)
	return;
} else {
	// Interrupt (unchanged)
}

// stopResponse, inside the existing `if (responseMessage)`
history.messages[responseMessage.id] = responseMessage;

// above sendQueuedMessageNow
// The composer and "Send now" send nothing when `blocked`: shows the error, returns `blocked` (#1243)
const refuses = (blocked: boolean) =>
	blocked && (toast.error($i18n.t(`Oops! There was an error in the previous response.`)), true);

// sendQueuedMessageNow, directly after the `if (!item || …) return;` guard
// Messages but no id: a failed first send. Note drafts and temporary chats get an id on sending.
if (refuses(!$chatId && !embedded && !$temporaryChatEnabled && !!history.currentId)) return;

// submitHandler: replaces the nine-line block that reads the current message
if (refuses(earlyStop.failed(history))) return;
```

- This exact shape, with these comments, was measured with prettier on a scratch copy of `main` `a67648a0f8`: `Chat.svelte` stays at 4675 lines.
- `earlyStop.failed` is the composer's own predicate (#1252); the composer's behaviour does not change.
- `refuses` returns `blocked` whatever the toast call returns. `toast.error` returns the toast's id, and the page's first toast has id 0 (svelte-sonner 0.3.28, `state.js`): a helper that returned the id's truth would let the first refusal after a page load through.
- The "Send now" refusal sits after the item guard. While a first send is in flight the queue is read as empty (`unnamed`), so that guard returns first and no toast shows (C1, A2).
- "Send now" refuses on the request's shape, not on the failed reply: no chat id, and a history that is not empty, means the send would carry a parent and no chat id. A note draft (`embedded`) and a temporary chat get their id inside `sendMessage`, so they are not refused. This also covers a first send that failed with several models (the error is on the first reply, the current one is the last column) and a failed reply that was deleted while its user message stays.
- The `$chatId &&` in the busy branch: a chat without an id that is busy and not `unnamed` is a note draft after a failed create (row 5 of the #1236 design). There the stop marks nothing done without a chat id or an early stop, and no drain runs while the chat is busy: a message queued by the new branch would be stranded. So such a state keeps today's behaviour: the message goes out and retries the create. No case runs this guard (code reading; corrected after PR review round 1, the first wording gave a wrong reason).

## Governing invariant

Messages queued for a chat go out in the order the user sent them, with the chat's id, and no reply of the chat is still generating when the next one goes out. A message is never sent with a parent and no chat id through "Send now".

## States, part 1: queue off, S2 queued before the chat was named, S3 sent after

| #   | When S3 is sent                                               | `main`                                                           | With the change                                                                                               |
| --- | ------------------------------------------------------------- | ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| 1   | S1's reply generates, no race                                 | The stop sends S2; S3 then goes out under S2's unfinished reply. | S3 joins the queue; the stop's drain sends S2 and S3 as one send.                                             |
| 2   | Between the adoption and the end of S1's send (1b)            | S3 goes out at once, before S2.                                  | S3 joins the queue; the stop is recorded as an early stop; the end of S1's send drains S2 and S3 as one send. |
| 3   | The cancel event arrives before the stop request answers (1a) | S2 goes out, then S3; S2's node is overwritten with S1's reply.  | The event's drain sends S2 and S3 as one send; the stop then writes S1's reply under its own id.              |
| 4   | The queue is empty (C3b)                                      | The reply is stopped and S3 is sent at once.                     | Same.                                                                                                         |
| 5   | Queue on                                                      | S3 is queued; nothing is stopped.                                | Same.                                                                                                         |
| 6   | Before the chat is named (C2)                                 | S3 is queued (`unnamed`); nothing is stopped.                    | Same.                                                                                                         |

## States, part 2: "Send now" on a queued message in a chat without an id

| #   | State                                                                | `main`                                               | With the change                                   |
| --- | -------------------------------------------------------------------- | ---------------------------------------------------- | ------------------------------------------------- |
| 1   | The first send is in flight                                          | Nothing (`unnamed`).                                 | Same.                                             |
| 2   | The first send failed, rejected request or error answer              | Sent with no chat id and the failed reply as parent. | Refused with the toast; the message stays queued. |
| 3   | As 2, several models, error answer                                   | Sent with no chat id and a parent.                   | Refused (code reading).                           |
| 4   | Idle new chat, no messages, an item queued behind another one's file | Sent as the first send.                              | Same: the history is empty.                       |
| 5   | Note draft or temporary chat without an id                           | Sent; the send names the chat.                       | Same.                                             |
| 6   | The chat has an id, any current reply                                | Sent.                                                | Same.                                             |

Exit from row 2: Regenerate, "Try Again" on the failed reply. It sends the first message again as a first send; its answer names the chat and moves the `''` queue; the queue goes out when that reply ends.

## Must preserve

- Queue on: nothing changes in the busy branch.
- The composer's refusal on a freshly loaded chat whose current reply failed: the toast shows and nothing is sent (Q6).
- Queue off with an empty queue: stop, then send at once (C3b).
- Before the chat is named: queued, nothing stopped (C1, C2).
- "Send now" in a chat with an id sends as today, also under a failed reply (C3).
- The composer's refusal: same condition, same toast.
- `stopResponse` without a race: `responseMessage.id` equals `history.currentId`, so the write is the same.

## Sibling surfaces

- `processNextInQueue` and its callers: unchanged.
- An existing chat with the queue off and messages already queued (items queued behind an upload, or the setting turned off with items queued): the same branch applies. A new message joins the queue and the stop sends them together, where `main` sent the queue and then the message on its own. One exception, found in PR review: when the send that was stopped before its answer then fails and the page shows the failed reply, the queue stays, as it does with the queue on (#1252).
- The cancel event handler (`:1272-1277`): unchanged; it is the drain of row 3.
- `stopResponse`'s other statements after the await (`taskIds = null`, `markRepliesDone` on S1's reply): unchanged (see the proposal's limits).
- The upload branch of `submitHandler`: unchanged.
- The three `onQueueSendNow` bindings share `sendQueuedMessageNow`.
- `processNextInQueue('')` from an upload's `onUpdate` after a failed first send: not changed (proposal).

## Seams under test

The chat page in a browser, with the completion stubbed (`e2e/chat-send-fixtures.ts`), requests held with `hold`, and for row 3 a socket event sent to the page through Playwright's WebSocket routing.

## Test isolation (added during implementation)

The send specs share the seeded admin. `uiSettings` patched only the settings `GET`; a page that then posted `settings/update` stored the patched `ui` (for example `enableMessageQueue: false`) for that admin, and every later queue-on case failed. Measured on `main`: C2 with `--repeat-each=5` at 5 workers records such a write in 1 or 2 of 5 runs (`control-c2-repeat-main-*.log`); with Q1–Q3 added, one run of the five send specs failed 10 queue-on cases (`e2e-file-after-leak.log`).

- `uiSettings` now answers the page's `settings/update` POST itself, with the posted settings, and still records it in `writes`. The write never reaches the backend. Every caller only asserts that `writes` is empty.
- Q1–Q3 do not assert on `writes`: the page's write is not this change's behaviour.
- The page's write itself is not changed and its writer is not identified (one probe attempt recorded nothing). The cases that assert the page writes nothing (C2, C3b, D3, D4 and N2) can still fail on it; that is as on `main`.

## Required evidence

New spec `e2e/queue-order.e2e.ts`. "Combined" means one completion whose prompt is `S2\n\nS3`, with the chat's id.

- **Q1** (part 1, row 1). Queue off. S1; S2 before the answer, queued; the answer names chat C; S3. Then: exactly one more completion goes out and it is combined; after its release and 1 s, two completions in all. Red on `main`: the second completion carries S2 only, and a third carries S3.
- **Q2** (row 2). As Q1, with `GET /api/v1/chats/` held before S1's answer is released, and S3 sent once the hold is reached. Within 1 s no completion goes out. After the hold is released: one combined completion; two in all. Red on `main`: S3 goes out during the hold.
- **Q3** (row 3). The socket is routed before `stubSend`, which opens the page. As Q1 until the chat is named; then `POST /api/tasks/chat/{C}/stop` is held, S3 is sent, and once the hold is reached the case sends `chat:tasks:cancel` for S1's reply. While the stop is still held, a completion goes out and it is combined. After the stop is released and 1 s: two completions in all; the page shows the combined message and the reply element of the combined send (`#message-{id}` of that request). Red on `main`: the completion sent during the hold carries S2 only.
  - Mutation: with only the `stopResponse` write reverted, Q3 fails at the combined message or at the reply element (the overwritten node hides both from the shown branch). Saved as `q3-mutation-red.log`.
- **Q4, Q5** (part 2, row 2; one body, run with a rejected request and with an error answer). Queue on. S1; S2 queued; S1 fails. "Send now": within 1 s no completion goes out (asserted first), the refusal's toast shows, and S2 is still in the queue. Then Regenerate, "Try Again": a completion goes out with no chat id and no parent; its answer names chat C; Stop; S2 goes out once with C's id. No request other than the two first sends goes out without a chat id. Regenerate is the reply's "Regenerate" button, then "Try Again" in its menu. Red on `main`: "Send now" posts a completion with no chat id and a parent; the toast assertion fails there too.
- **Q6** (must preserve, the composer). A saved chat whose current reply has an error and no content, opened with a fresh page load. A message sent from the composer: the refusal's toast shows, and within 1 s no completion goes out. Before the send the case asserts that the page shows no toast, so the refusal's toast is the page's first. Green on `main` and with the fix.
  - Mutation: with the helper's body swapped for `blocked && !!toast.error(…)`, Q6 fails at "no completion goes out". Saved as `q6-mutation-red.log`.
- The expected console error of the failed request is asserted and removed, as in G1–G3.
- C1, C2, C3, C3b and A8 of `e2e/stop-before-answer.e2e.ts` pass unchanged.

## Non-goals

See the proposal's limits. Part 2's rows 3 to 5 are not run. The issue's fifth criterion ("Send now" behind an errored file in an idle new chat, part 2 row 4) is review-only: the history is empty there, so the refusal's condition is false; a case needs the upload fixture.

## Review focus

1. No state where the new branch queues a message that nothing will send.
2. Each drain of rows 1 to 3 sends the queue once, in order.
3. Q3 cannot pass when the injected event is lost, and the mutation proves the write.
4. The refusal's condition against `sendMessage`'s own way of naming a chat.
