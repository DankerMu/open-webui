# Design

## Change surface

`src/lib/components/chat/Chat.svelte` `initEmbeddedDraft` (`:907-947`): one added call, `workspaceChat.retire()`, directly above the `history` reset, so that the retirement and the reset are one synchronous step (as in `initNewChat`, `:2030-2032`). It sits inside `guardOfficeAction`, like the calls in `navigateHandler` and `initNewChat`, so a cancelled action retires nothing.

Why not at the top of the callback (review round 1): `retire()` releases a waiting send through `setupGate.cancelWaiters()`, and the callback's first `await saveControls()` lets that send resume before `history` and `$chatId` change. In a saved note chat C, a send stopped before its answer then passes `earlyStop.consume` in its `finally` (`:3411`, the reply is still in `history`), and `processNextInQueue(C)` takes the next queued message out of C's queue. That message waits at the gate, finds a new `history` and is dropped. With the call next to the reset, the released send resumes only after the reset: `history !== held`, `consume` is false, and C's queue is untouched.

## Governing invariant

When the composer's chat context is replaced, everything tied to the old context is dropped in the same step: the `''` request queue, the setup waiters and the send epoch. Every path that replaces the context goes through `workspaceChat.retire()`.

## State table

A note chat draft D1, first send S1, second message S2. "Queue" is `chatRequestQueues['']`.

| #   | State when New Chat is clicked                                                                                                 | `main`                                                                                                                                                                  | With the change                                                                                                                                           |
| --- | ------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Nothing pending (New Chat from a saved note chat)                                                                              | D2 empty                                                                                                                                                                | Same. `retire()` finds an empty queue and no waiter.                                                                                                      |
| 2   | S1 waits for setup, S2 queued (queue on)                                                                                       | S1 dropped at `:3312` when the wait ends (`history !== held`). S2 stays in the queue, shows in D2, and is sent after D2's first answer (`:3344`, `:2879`).              | `retire()` empties the queue and releases the waiter. S1 leaves at once (`!workspaceChat.current(sendEpoch)`). D2's queue is empty, and S2 is never sent. |
| 3   | As 2, queue off                                                                                                                | S2 is queued through `earlyStop.unnamed`. Same outcome as 2.                                                                                                            | Same as 2.                                                                                                                                                |
| 4   | S1 awaits `onCreateEmbeddedChat` (`:3323`), S2 queued                                                                          | S1 goes on in D2's view after the create. The queue moves to S1's chat.                                                                                                 | The queue is emptied at New Chat. S1's continuation is unchanged (out of scope).                                                                          |
| 5   | S1 waits for setup, S2 queued behind its own upload (`:3160-3171`)                                                             | S2 stays in the queue and shows in D2. When the upload ends, `onUpdate` (`:1882-1897`) runs `processNextInQueue('')`. D2 is not busy, so S2 is sent as D2's first send. | The queue is emptied at New Chat. The upload's `onUpdate` finds no item, and `processNextInQueue('')` returns on the empty queue.                         |
| 5a  | Draft with no send, an upload-queued item                                                                                      | New Chat is not offered (`:4287-4288`).                                                                                                                                 | Same.                                                                                                                                                     |
| 5b  | `onCreateEmbeddedChat` failed (`:3324-3327`): the draft keeps its messages, no send is in flight, a later item sits under `''` | The item survives New Chat.                                                                                                                                             | The queue is emptied at New Chat. Not tested.                                                                                                             |
| 6   | Saved note chat C with items queued under `C`, also behind a send stopped before its answer that still waits for setup         | New Chat keeps `C`'s queue under `C`. The items are sent when the user returns to C.                                                                                    | Same. `retire()` clears only `''`, and it runs in one step with the `history` reset, so the released send cannot move `C`'s queue on (N4).                |

## What `retire()` does here

`workspace-chat-persistence.ts:143-150`: `epoch++`, `firstSendEpoch = null`, `precreatedId = null`, `firstSendPending.set(false)`, `discardHeldEvents()`, then `onRetire()`. An embedded send is never a first send (`startSend`, `:206-207`), so the first-send fields are already clear. `sendMessage` reads the epoch for an embedded send only at `Chat.svelte:3312`. `persistSiblingMessages` (`workspace-chat-persistence.ts:180-200`) reads it too: New Chat while a saved note chat streams or persists siblings now behaves as a switch to another chat through `navigateHandler` already does. `onRetire` (`Chat.svelte:167-170`) clears `''` and calls `setupGate.cancelWaiters()`, so the dropped S1 no longer defers an OAuth redirect (the #1228 rule, now on this path too).

## Sibling surfaces

- `navigateHandler` (`:840`), `initNewChat` (`:2032`), unmount (`:1645`): already retire. Unchanged.
- `initEmbeddedDraft` on first mount with a draft key (`:825-828`): `retire()` on a fresh instance finds nothing.
- `workspaceReconciliation.retire()`: not added (see the proposal).
- `onUpdate` (`:1882-1897`) and `sendQueuedMessageNow` (`:2527`): unchanged. Both read `chatRequestQueues[$chatId]`, so after New Chat they find the emptied `''` queue.
- A failed `onCreateEmbeddedChat` (`:3324-3327`): state 5b.
- `sendMessage` `:3312` and `:3344`: unchanged. `:3344` now finds an empty `''` queue after New Chat.
- `NoteEditor.svelte` `createNoteChat` (`:705-710`): unchanged.

## Seams under test

The browser, in a new spec `e2e/note-chat-draft.e2e.ts`. It runs against the real backend for notes and chats and stubs the model list and the completion, as the other send specs do.

## Required evidence

Setup for every case:

- A note created through `POST /api/v1/notes/create`.
- Its note chat C, created through `GET /api/v1/notes/{id}/chat` and seeded through `POST /api/v1/chats/{C}` with one finished turn and `models: [MODEL]`. New Chat is offered only with messages, and D1 keeps C's selected model, which must be the stubbed one (C is created with `models: ['']`, `notes.py:110`).
- `GET /api/v1/functions/` held before the page loads (the `hold` helper, as `freshLoadHeld` in `e2e/reasoning-effort.e2e.ts:391-399`). On the saved note chat's load path `loading = false` (`:872`) comes before `setDefaults` (`:891`), so the composer and New Chat are usable while the request is held. D1's own `setDefaults` (`:943`) returns through the `settingDefaults` guard, and S1 then waits at `setupGate.ready()`.
- The wait ends on its own after 10 s (`NEW_CHAT_SETUP_WAIT_MS`, `new-chat-setup.ts:7`). Past that, S1 goes on to `onCreateEmbeddedChat` and the case becomes state 4. Each case asserts that no `POST /api/v1/notes/{id}/chat` went out before New Chat.

Cases:

- **(N1) queue on.** Open the note, open its chat panel, click New Chat (D1). Send S1, then S2.
  - Before New Chat: S1's text is on the page, S2 shows in the queue, and neither a completion request nor a note chat creation has gone out.
  - Click New Chat (D2). Expected: D2 shows neither S1 nor S2, and the queue is empty. On `main` the queue still shows S2.
  - Release the held request. Send S3 in D2 and let its answer finish. Expected: exactly one `POST /api/v1/notes/{id}/chat`, exactly one completion request, it carries S3, and no completion request carries S1 or S2 up to a settle window after S3's answer. On `main` a second completion carrying S2 follows S3's answer.
- **(N2) queue off.** The same with `enableMessageQueue: false`. Before New Chat, S2 shows in the queue (it is queued through `unnamed`). Same expectations.
- **(N3) queued behind an upload.** In D1 send S1. Attach a file and send S2 with it while the upload is held.
  - The case answers the upload itself. Its route on `POST /api/v1/files/` waits for the case's release and then fulfils a file JSON (`id`, `filename`, `meta.content_type`). `GET /api/v1/files/{id}/process/status` is fulfilled as a stream with one `completed` status line. Nothing reaches the backend: the harness has no embedding service (`scripts/dev-env.sh:88-93`), so a real upload would end in a processing error that `uploadFile` logs with `console.error`, and it would leave a file row behind.
  - Before New Chat: S2 shows in the queue, and no completion request or note chat creation has gone out.
  - Click New Chat (D2). Expected: the queue is empty. On `main` it still shows S2.
  - Release the upload, then the functions request. Send nothing in D2. Expected: no completion request and no `POST /api/v1/notes/{id}/chat` up to a settle window. On `main` S2 goes out as D2's first send: one note chat creation and one completion carrying S2.
- **(N4) a saved note chat's queue stays (review round 1).** Stay on C. Send S (it waits for setup), press Stop, then send Q, which is queued under `C`. Click New Chat, release the held request and wait the settle window. Expected: no completion request. Select C in the history dropdown. Expected: exactly one completion request, it is Q's own request (its user message is Q) with `chat_id` C, and no request is sent for S. With `retire()` at the top of the callback Q is lost: no completion follows the return to C.
- Must preserve, inside N1 and N2: S3 is sent once, in a chat created for D2. Every case: the page logs no console error.

## Non-goals

See the proposal's Out of scope.

## Review focus

- `retire()` is directly above the `history` reset, with no `await` between them, and inside `guardOfficeAction`.
- Nothing else in the embedded flow reads the epoch in a way that New Chat now breaks (a streaming reply of a saved note chat when New Chat is clicked).
- N1, N2 and N3 fail on `main` at the queue assertion and at the S2 completion, not on setup.
- `persistSiblingMessages` and a streaming reply of a saved note chat at New Chat: the epoch change matches what a chat switch already does.
- State 4 is not made worse.
