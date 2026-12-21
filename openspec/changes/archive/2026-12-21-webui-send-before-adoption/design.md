# Design

## Context

`$chatId` is `''` in several states. The fix must stop a second message from going out without a chat id while a first send is unanswered. It must not strand a message in any other `''` state.

## Decision

The predicate is `earlyStop.unnamed($chatId, history)`. It is true when `$chatId` is empty and a response id that `sendMessage` marked pending (before `setupGate.ready()`, `Chat.svelte:3309`) is still in `messages`. Every exit of `sendMessage` consumes the ids in its `finally` (`:3411`). Stopped ids are a subset of the pending ones, so a send stopped early (`held`) is covered as well.

Alternatives:

- `!$chatId` alone. Rejected; see rows 5 and 6 of the table.
- Awaiting adoption inside "send now". Rejected: it adds an await point that would also have to handle retire and New Chat.

## States where `$chatId` is `''`

| #   | State                                                                                                                                                                                                                  | pending in `messages`                                                                                                  | With the fix                                                                                                                                                                                                      |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | New saved chat, first send before its answer                                                                                                                                                                           | true                                                                                                                   | "send now" stays queued. The no-queue send enqueues. Both follow the send into the adopted id (`:3705`).                                                                                                          |
| 2   | Temporary chat, during the setup wait (`:3337-3340`)                                                                                                                                                                   | true                                                                                                                   | Queued. The queue moves to the temporary id at `:3344`, and the reply proceeds there.                                                                                                                             |
| 3   | Embedded draft, during the setup wait or the embedded create (`:3320-3336`)                                                                                                                                            | true                                                                                                                   | Queued. The queue moves to the created id at `:3344`. On `main` a second send here would start a second embedded create.                                                                                          |
| 4   | First send failed: an error answer, or `.catch` / `handleOpenAIError`                                                                                                                                                  | false after `finally`                                                                                                  | Unchanged from `main`: the reply is done (an error), so neither path is reached by `busy`.                                                                                                                        |
| 5   | Embedded create failed (`:3326` returns, the reply is never marked done, the chat stays busy)                                                                                                                          | false after `finally`                                                                                                  | Unchanged from `main`: "send now" and the no-queue send still go out and retry the create. With `!$chatId` alone, the item would be stranded, because Stop marks nothing done without a chat id or an early stop. |
| 6   | Idle new chat, an item queued behind a file in `error` (`:3159-3173`; `processNextInQueue` returns on error files, `:2493-2498`)                                                                                       | false                                                                                                                  | Unchanged: "send now" is the only way out and sends a valid root request.                                                                                                                                         |
| 7   | Retire or New Chat in place: `onRetire` clears the `''` queue (`:168`), and the setup gate releases its waiters. A note chat's New Chat (`initEmbeddedDraft`) does not retire, so its `''` queue is kept (a follow-up) | the old ids stay pending until their own `finally`. New Chat replaces `history`, so they are not in the new `messages` | The new chat behaves as idle (row 6).                                                                                                                                                                             |

## Ordering after adoption, queue off

A user who has turned off the queue may send S2 before adoption. S2 waits in the adopted chat's queue. If the user sends S3 after adoption, `stopResponse()` (processQueue = true) usually sends S2 through `processNextInQueue` first, and S3 then goes out after S2's reply, which is still generating. That order does not hold in every case: review round 1 found two cases where it does not.

- The `chat:tasks:cancel` socket event can take the `processingQueueChats` lock first. S3 is then sent before S2's answer.
- A send of S3 can land between `chatId.set` and S1's `consume`. S1 is then recorded as stopped, so S3 goes out first and S2 waits for S3's reply.

In both cases S2 is not stopped, and S2 and S3 can generate at the same time. Users with the queue on never reach this, and on `main` a queue-off S2 was lost outright, so this is not a regression. It is review-only and filed as a follow-up.

## Risks

- A user who turned the queue off now sees the queued UI before adoption, instead of S1 being stopped early. The PR states this.
- The queue moves on at the reply's end (the socket `done` handler, `:2879`). That has no e2e case, because the stub sends no socket events. The `processNextInQueue` path was exercised by #1229's A8.
