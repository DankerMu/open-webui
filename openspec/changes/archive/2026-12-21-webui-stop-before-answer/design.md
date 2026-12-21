# Design

## Governing invariant

A Stop that the user pressed for a send is never lost. The reply it targets stays done. Once the chat id of that send is known, a stop by chat id is requested for it.

## Diagnosis gate

Section 1 of `tasks.md` is a diagnosis pass. The implementer builds red reproductions and reports the confirmed causes with evidence. It writes no fix. The orchestrator checks the report before the fix pass starts. If case (e)'s cause needs a backend change, or the cause differs from both mechanisms, the orchestrator re-plans before any fix.

## Intended approach (subject to the diagnosis)

- **State.** A small module, for example `early-stop.ts`, holds two sets of response ids:
  - **pending**: set by `sendMessage` when it creates the response messages, before the setup-gate wait;
  - **stop requested**: set by `stopResponse` for an id that is pending.

  The answer, an error answer, the setup-wait drop branch and every early return after the mark consume both sets for the send. `Chat.svelte` uses the module, so the file does not grow.

- **`stopResponse`.** When the current reply's ids are pending (waiting for setup or for the answer):
  - record the stop;
  - mark the reply's siblings done, whatever `$chatId` is;
  - skip `processNextInQueue('')`. Before adoption the early-stopped send keeps the `''` queue.
- **`submitPrompt`.** It decides whether to queue from the pending mark as well as `done`. While a send is pending or not adopted, a new message queues, so no second chat is created (case A5).

  Without a pending mark, `stopResponse` is unchanged. A Stop during the setup wait is recorded too. Per the #1219 decision the send is not cancelled: it still goes out after the wait, and the stop is requested when its answer arrives. So the Stop is not lost.

- **The answer** (`sendMessageSocket`, after `res`), when a stop is recorded:
  - call `stopTasksByChatId(res.chat_id ?? _chatId)`;
  - skip `onToolCallResolved(res)` for the send;
  - keep the reply done;
  - let adoption proceed, then advance the queue under the adopted id.

  On an error answer, consume the entry and let the queue advance as it does today.

- **Retirement does not drop a recorded stop.** The answer handling runs even for a retired send (`onToolCallResolved` runs before the adoption guard), so the stop is still requested for the answered chat id. Response ids are fresh uuids, so an entry cannot match a later send.
- **Socket events.** No handler read so far sets `done` back to false except MoA `continueResponse`. `chat:reload` and `chat:active` false call `loadChat()`, which replaces `history` and `taskIds`. The e2e stubs emit no socket events, so the review must check this path against a real backend, or it is named as not tested.

## Sibling surfaces

- `stopResponse` (`:3768-3817`): the `stopTask` admin branch (not used for the new path), `processNextInQueue`, and the `generating` MoA branch (out of scope).
- `submitPrompt`'s queue decision (`:3176-3180`).
- `sendMessageSocket`: the answer handling (`:3683-3700`), adoption, and `releaseFirstSendEvents`.
- `chatEventHandler`: socket `chat:completion` events for a stopped reply must not set it back to not done (to be checked in the diagnosis).
- The queue: an early-stopped send does not advance the `''` queue before adoption. After adoption, or on an error, the queue advances as it does today.
- `taskIds` reconnect paths (`:2379-2404`): unchanged.

## Required evidence

- The diagnosis report: (A), (A2), (A3), (A4), (A5), (B) and (B2) on `main`, each with its failing assertion, and case (e)'s mechanism from (E) and (B2), or "not reproduced" with evidence.
- After the fix: all of the cases above are green, the module has unit tests, and Stop after the answer behaves as before.

## Review focus

- Can a recorded stop leak to a later send, for example a reused message id or an entry that is never consumed on an error answer?
- Is any admin-only endpoint reachable on the employee path?
- Does the fix close case (e)'s actual cause, not just the frontend flag?
