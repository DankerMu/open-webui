# Design

## Change surface

- `src/lib/components/chat/early-stop.ts`: `consume` calls the release callbacks for every chat it leaves unheld, also when the reply failed. New `failed(history)`.
- `src/lib/components/chat/Chat.svelte`: the release callback at `:166` (line numbers on `48a265809a`) gets `!earlyStop.failed(history) &&` before the drain. Prettier wraps it over three lines; the file ends at 4675 lines. No other line changes.
- Tests: `early-stop.test.ts`, `e2e/stop-before-answer.e2e.ts`, `e2e/chat-send-fixtures.ts` (the stub learns to fail a held completion).
- Decision record `docs/decisions/implemented/bug-fix/2026-12-21-stop-before-answer.md`.

## Governing invariant

After a stopped send ends, by answer or by failure, the instance that shows its chat is told once, and it moves the queue on unless its page shows a failed reply as the current reply. A queued message is sent at most once.

## States after a failed stopped send

| #   | Where the failed reply is                                                                                                   | Page's current reply                              | Release callback | Result                     |
| --- | --------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- | ---------------- | -------------------------- |
| 1   | Same instance, reply still in `history` (no delete, no return)                                                              | the failed reply (both error paths, single model) | skipped          | Queue stays. As on `main`. |
| 2   | Remount: the reply is written into the destroyed instance's `history`                                                       | a finished reply                                  | drains           | Q sent once. Changed.      |
| 3   | Delete or same-instance return, error answer (`handleOpenAIError`): reply written back, `currentId` untouched               | a finished reply                                  | drains           | Q sent once. Changed.      |
| 4   | Delete or same-instance return, rejected request (the `.catch` in `sendMessageSocket`): reply written back and made current | the failed reply                                  | skipped          | Queue stays. As on `main`. |

- The two error paths: a non-OK response makes `generateOpenAIChatCompletion` throw, which the `.catch` in `sendMessageSocket` handles (it sets `history.currentId` to the failed reply). A 200 response with an `error` body goes to `handleOpenAIError` (it does not set `currentId`).
- No stop by chat id follows a failed send: `stopChat` is called only from the success branch. So Q is not cancelled in rows 2 and 3.
- Row 1 with several models and an error answer: `currentId` is the last column's reply, and `handleOpenAIError` writes the error on the first reply only. The current reply then has no error, so the callback drains, as the composer itself would send there. A rejection makes the failed first reply current again, so the callback skips.
- Row 1 has one exception that `main` already has: when the stopped send was itself sent from the queue, `processNextInQueue`'s re-entry drains under the failed reply (proposal, "Stated limits").

## Why exactly one send

- The release callback acts only in the instance that shows the chat and is not loading. A destroyed instance's callback was removed by `dispose()`.
- The sending instance's `finally` drains only when `consume` returns true. After a failure it returns false, as today. So in rows 2 and 3 the only drain is the callback's.
- `processNextInQueue` takes `processingQueueChats` before its first await, as today.

## Sibling surfaces

| Surface                                                                                                                                                                                      | Effect                                                                                                                            | Checked by                                    |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------- |
| `processNextInQueue` and its other callers (`:887` load path, `:1275` `chat:tasks:cancel`, `:1896`, `:2514` its own re-entry, `:2878`, `:3411` the send's `finally`, `:3817` `stopResponse`) | unchanged                                                                                                                         | the diff touches none of them; existing cases |
| `submitHandler`'s refusal (`currentMessage.error && !currentMessage.content`)                                                                                                                | unchanged; `failed` is the same predicate                                                                                         | unit test with and without content            |
| `busy`, `held`, `waits`, `unnamed`, `drop`, `consume`'s return value                                                                                                                         | unchanged                                                                                                                         | existing unit tests U1–U7, U9                 |
| A release after an answered stopped send                                                                                                                                                     | now also skipped under a failed current reply, in the delete, remount and same-instance-return shapes (proposal, "Stated limits") | unit test of the predicate; code reading      |
| The `navigateHandler` and `initEmbeddedDraft` windows of #1252 item 2                                                                                                                        | a failed send's release can now run inside them, as an answered send's already can                                                | accepted with item 2; stated in the PR        |

## Required evidence

Unit (`early-stop.test.ts`):

- U8 changes: a failed stopped send ends the hold, `consume` returns false, and the release callback of every live instance gets the chat id once.
- U10 `failed`: true for a current reply with an error and no content; false for a current reply with an error and content; false for a finished reply; false when a failed reply is in `messages` but is not the current reply; false for an empty history.

Stub (`e2e/chat-send-fixtures.ts`): a held completion can be ended in two more ways.

- A rejection: HTTP 500 with a JSON body `{ detail: '<non-empty text>' }` (an empty `detail` makes the client return `null` and skip the `.catch`).
- An error answer: HTTP 200 with `{ error: { message: '<text>' } }` (the `error` must be an object: a string makes `handleOpenAIError` throw).
- Either is logged as `{ kind: 'answer', index }` like a success, so `fx.release`-style waiting and `stopsAfterAnswer` keep working. Existing callers are unchanged.

Browser (`e2e/stop-before-answer.e2e.ts`):

- **G1** (row 2, rejection): saved chat C, send S1, Stop before the answer, leave and return through a remount (as F4), send Q from the composer: it is queued. S1's request is rejected. Expected: Q is sent once in C (one completion carries Q, with chat id C); `stopsAfterAnswer(fx, 0)` equals `[]` with the answer mark present.
- **G2** (row 3, error answer): as F3 (delete S1), Q queued, then S1 gets the error answer. Expected: as G1.
- **G3** (row 1, must preserve, rejection): saved chat C, send S1, Stop, send Q (queued), S1 is rejected with no delete and no leave. Expected: the failed reply shows; after a 1 s wait Q is still in the queue ("Send now" visible) and no completion request carries Q.
- G1 and G2 share one helper for the common tail.

Console errors: the file-level `afterEach` asserts `fx.errors` is empty and stays as it is. A rejection makes the browser log one failed-resource error for `/api/chat/completions`; an error answer makes `handleOpenAIError` call `console.error`. Each G case asserts exactly its expected entries and removes them from `fx.errors` before it ends.

Red and green:

- On `48a265809a`: G1 and G2 fail at "Q is sent after the failure" (it stays queued); G3 passes.
- With the change: all three pass. G3 is then shown to be sensitive: with `!earlyStop.failed(history) &&` taken out of the callback (the `consume` change kept), G3 fails at "no completion request carries Q", because Q is sent under the failed reply. That mutation is reverted.

Not covered at runtime, stated in the PR: row 4; a same-instance return; a release after an answered send under an older failed reply; the A8 shape; several models with an error answer in the sending instance (review round 1 of the PR).

## Non-goals

As the proposal's "Out of scope".

## Review focus

- Exactly one send in rows 2 and 3; none from the release in rows 1 and 4.
- That `failed` is `submitHandler`'s predicate, and that nothing but the release callback changes its behaviour.
- That G3 can fail, and that G1 and G2 cannot pass with no answer mark.
- The release inside the chat-switch windows after a failure: no worse than after an answer.
