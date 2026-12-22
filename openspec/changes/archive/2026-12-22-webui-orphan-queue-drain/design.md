# Design

Line numbers are on `main` `db0a9f44bb`. In `Chat.svelte` unless another file is named.

## Change surface

- `src/lib/components/chat/early-stop.ts`: a new `orphan` predicate; `failed` becomes a local function that `orphan` shares.
- `src/lib/components/chat/Chat.svelte`: `processNextInQueue` (one condition) and `sendQueuedMessageNow` (its condition, now by name and narrower).
- Tests: `early-stop.test.ts`, `e2e/queue-order.e2e.ts`, `e2e/stop-before-answer.e2e.ts`, `e2e/chat-send-fixtures.ts`, `e2e/note-chat-draft.e2e.ts` (one helper moves out).
- Docs: `docs/decisions/implemented/bug-fix/2026-12-21-stop-before-answer.md`.

## Must add/change

```ts
// early-stop.ts: `failed` becomes a local function, as `held` and `unnamed` are; then
/**
 * The chat has no id, its current reply failed, and a send would not give it an id: its first
 * send failed. A send from its queue would carry a parent and no chat id, which the backend
 * answers without a chat row, so the queue and "Send now" stop where the composer refuses
 * (#1243, #1252). `namesItself`: a note chat draft or a temporary chat, whose send creates the
 * id.
 */
orphan: (chatId: string, history: { messages: Messages; currentId?: string | null }, namesItself: boolean) =>
	!chatId && !namesItself && failed(history),
```

```js
// Chat.svelte processNextInQueue (:2491): one more line in the existing condition
if (
	earlyStop.busy(history, $chatId) ||
	earlyStop.orphan($chatId, history, embedded || $temporaryChatEnabled) ||
	queue.some((m) => …)
)
	return;

// Chat.svelte sendQueuedMessageNow (:2538-2539): the comment line goes, the condition is named
if (refuses(earlyStop.orphan($chatId, history, embedded || $temporaryChatEnabled))) return;
```

- This shape was measured with prettier on `main` `db0a9f44bb`: `Chat.svelte` stays at 4675 lines (one line added, one comment line removed).
- `failed` is the test of (#1252): the current reply has an error and no content. It is what the composer's refusal checks (`:3209`).
- The drain returns before it takes anything off the queue, and shows nothing: the user did not act. The queued item stays visible with its "Send now", which shows the refusal.
- **Why "the current reply failed" and not "the chat has messages".** Three states have messages and no id while a save that will name the chat is pending: a first send that waits for a pending workspace save before it creates its reply placeholders (`sendMessage` awaits `beginSend`'s promise at `:3239-3246`), and `createMessagePair` or `addMessages` while `persistSiblingMessages`'s create is in flight (their reply is done and has no error). On `main` a drain there sends the queued message, which waits for the same save and goes out with the saved id. The save's adoption does not move the `''` queue, so a guard that stopped the drain there would strand the message. None of these states has a failed current reply.
- The composer gets no guard (see the proposal).

## Governing invariant

In a chat whose first send failed, no message leaves the queue with a parent and no chat id. The guard never drops a queued message. It keeps one that `main` would send with a chat id in one window only, named under the states table (the workspace opened in an orphan chat).

## States: a drain of the `''` queue (`$chatId` is empty), no file of it uploading or failed

| #   | State                                                                                                                                         | Current message             | `orphan` | `main`                                                                                                                                                           | With the change                            |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------- | -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------ |
| 1   | The first send failed (rejected request or error answer), one model                                                                           | the failed reply            | true     | Sent with no chat id and the failed reply as its parent.                                                                                                         | Not sent; stays queued (Q7, Q8, Q10, Q11). |
| 1b  | A first send to several models was rejected (`.catch` makes the failed column current, `:3683`)                                               | the failed reply            | true     | As row 1.                                                                                                                                                        | As row 1 (code reading).                   |
| 2a  | The first send waits for a pending workspace save, before its placeholders exist                                                              | the user message            | false    | Sent; it waits for the same save.                                                                                                                                | Same (code reading).                       |
| 2b  | The first send is in flight, its reply placeholder not done                                                                                   | the pending reply           | false    | Nothing: `busy`.                                                                                                                                                 | Same.                                      |
| 3   | The first send was stopped before its answer (`held`)                                                                                         | the stopped reply, no error | false    | Nothing: `busy`.                                                                                                                                                 | Same.                                      |
| 4   | A first send to several models answered with an error; another column is still pending                                                        | a pending reply             | false    | Nothing: `busy` (the chat is stuck, accepted entry 8).                                                                                                           | Same.                                      |
| 5   | A new chat without messages (the message waits for its own upload)                                                                            | none                        | false    | Sent as the first send.                                                                                                                                          | Same (Q9).                                 |
| 6   | A note chat draft or a temporary chat without an id                                                                                           | any                         | false    | Sent; the send names the chat.                                                                                                                                   | Same (code reading; existing cases pass).  |
| 7   | A first send left at the setup wait because its message was deleted                                                                           | none                        | false    | Sent by the next drain, as a first send.                                                                                                                         | Same.                                      |
| 8   | A first send left at the setup wait by a retire that keeps the history (the temporary toggle); the retire empties the `''` queue (`:169-170`) | a done reply, no error      | false    | Nothing to send: the queue is empty.                                                                                                                             | Same.                                      |
| 9   | `createMessagePair` or `addMessages` in a new chat (`:2669-2675`, `:2698`, `:2758`), their save pending or failed                             | a done reply, no error      | false    | Sent; while the save is pending it waits for it and goes out with the saved id; after a failed save it goes out with a parent and no chat id (accepted entry 9). | Same.                                      |

**The one window where the guard keeps a message `main` sends with a chat id** (code reading, accepted): in an orphan chat (row 1) the user opens the workspace. `ensureSavedChat` saves the chat with its failed reply and names it (`workspace-chat-persistence.ts:280`; it returns early only while a first send is pending). A drain that runs inside that one save request (an upload ending, Escape, the re-advance) sends the queued message on `main`: the send waits for the save and goes out with the saved id. With the change the drain is stopped. After the save, the chat has its id and the queue is still under `''`: on `main` too, when no drain ran inside the request (accepted entry 11). So the change turns "sent" into "left under `''`" for a drain inside that request, and changes nothing outside it.

A chat with an id is never an orphan. A failed reply deleted among its siblings leaves another sibling reply current (`Messages.svelte:488-495`); in a chat without an id that sibling is a failed or pending first send too. Exit from rows 1 and 1b: Regenerate, "Try Again" on the failed reply. It is a first send again; its answer names the chat and moves the `''` queue to the id (`:3346`); the queue goes out when that reply ends (as Q4 and Q5).

## Callers of `processNextInQueue` that can run with an empty id

- The upload's `onUpdate` (`:1898`): Q7 and Q8.
- `stopResponse`'s own drain (`:3819`). `MessageInput.svelte:2075-2076` calls `stopResponse()` on every Escape, also when nothing generates: Q10.
- The re-advance after a queued send (`:2516`), when that send was the first send and failed: Q11.
- Not with an empty id: `:889`, `:1277`, `:2886` and `:3413` run with a chat id. The release callback (`:166-168`) never gets `''`: `stop` records a chat-level stop only for a chat with an id, and `remove` returns only those ids.

## Sibling surfaces

Senders that do not go through the queue, in an orphan chat. None is changed.

- The composer (`:3209`) refuses under a failed current reply. Under a reply that did not fail it sends (accepted entry 9).
- "Send now": the condition of (#1243), now `orphan`. Rows 1 and 1b refuse. Rows 2a and 9 send again, as before (#1243); see the proposal for the trade.
- Regenerate (checks `held`) is the exit: a first send again. Edit then Send on the first message (`submitMessage` checks `waits`) is a first send as well.
- Continue Response on the failed reply does not go through the queue; it was not looked at (proposal, stated limits).

## Must preserve

- A first message queued behind its own upload in a new chat goes out when the upload ends (row 5, Q9).
- "Send now" after a failed first send refuses and its exit works (Q4, Q5); C1–C3b unchanged.
- N3 of `e2e/note-chat-draft.e2e.ts` passes with the moved upload helper; N1–N7 pass (row 6).
- Every case of `e2e/stop-before-answer.e2e.ts` passes with the `answer` entry pushed earlier.
- `release()` of the stub still resolves only after the answer is fulfilled.

## Seams under test

- `early-stop.ts` by unit test.
- The chat page in a browser with the completion stubbed (`e2e/chat-send-fixtures.ts`), the upload answered by the test, and requests held with `hold`.

## Required evidence

All logs of this change go to `.run/queue/1252/final/`. The parent directory holds item 1's logs under the same names.

### Part 1

- **U12** (`early-stop.test.ts`): `orphan` is true for no id, a current reply with an error and no content, and `namesItself` false. It is false with a chat id; with `namesItself` true; with a current reply that has no error; with a current reply that has an error and content; with a user message as the current message; with no current id (`null` and missing). Red before the predicate exists. U10 (`failed`) passes unchanged.
- **Upload helper.** `heldUpload` and its `FILE_ID` move from `e2e/note-chat-draft.e2e.ts` to `e2e/chat-send-fixtures.ts`, exported, with the file name as a parameter. Moved, not copied: `make anti-drift` is at 2.92% against a 3% gate.
- **Q7, Q8** (row 1, the upload; one body, run with a rejected request and with an error answer). New chat. S1 is sent and held. A file is attached while its upload is held; S2 is sent and is queued behind the upload. S1 fails; the case waits for the failed reply's text. The upload is released; the case waits until the upload's status was read. Then within 1 s no completion goes out (asserted first), and "Send now" shows for S2. Then the exit: Regenerate, "Try Again": a completion goes out with no chat id and no parent; its answer names chat C; Stop; S2 goes out once with C's id, and its request carries the uploaded file's id. No request other than the two first sends goes out without a chat id.
  - Red on `main`: after the upload ends, a completion carries S2 with no chat id and the failed reply as its parent.
  - The exit steps are the ones of Q4 and Q5. They move into one helper used by Q4, Q5, Q7 and Q8.
- **Q9** (row 5, must preserve). New chat without messages. A file is attached while its upload is held; S1 is sent: within 1 s no completion goes out. The upload is released: one completion goes out with no chat id, no parent, and the file's id. Green on `main` and with the fix.
  - Mutation: `orphan` without its `failed(history)` term, so `!chatId && !namesItself` (`early-stop.ts`). Q9 fails at "S1 goes out". Saved as `q9-mutation-red.log`; then restored. No browser case pins the error-and-no-content test itself; U12 and U10 do.
- **Q10** (row 1, Escape). New chat; S1 is sent and held; S2 is sent and queued; S1 is rejected; the case waits for the failed reply's text. Escape is pressed in `#chat-input`. Within 1 s no completion goes out, and "Send now" still shows. Red on `main`: a completion carries S2 with no chat id and the failed reply as its parent.
- **Q11** (row 1, the re-advance). Q9's steps until S1 is out. S2 is sent while S1's request is held: it is queued. S1 is rejected; the case waits for the failed reply's text. Within 1 s no completion goes out, and "Send now" still shows. Red on `main`: a completion carries S2 with no chat id and the failed reply as its parent. Q9 and Q11 share their first steps in one helper.
- The expected console error of each failed request is asserted and removed with `failureLogged`, as in Q4 and Q5.

### Part 2

- **F3, F4** share `queuedWaits`. `answerStopped` bundles the release of S1's answer with a wait for the stop's status, which cannot end while the stop is held; it is split into those two steps. After Q is queued, `queuedWaits` holds `POST /api/tasks/chat/{C}/stop`, releases S1's answer and waits until the hold is reached. Within 1 s no completion carries Q ("Q is not sent while the answer-time stop is unanswered"). Then the hold is released, the wait for the stop's status runs, and the existing checks follow unchanged. The early Stop's own request precedes the hold, so the first held request is the answer-time stop.
  - Mutation (`Chat.svelte:3695`): `await stopChat(…)` becomes `void stopChat(…)`. Control first, on the unchanged spec: F3 and F4 pass under the mutation (`f-mutation-control.log`). After the tightening: F3 and F4 fail under it at the new assertion (`f-mutation-red.log`). Then restored.
- **The `answer` log entry** is pushed before `route.fulfill` in the stub; `release()` waits for a flag set after the fulfil, so it resolves when it did before.
  - Delay runs, on F3 and F4 with the tightened spec. With the old placement and a 300 ms delay between the fulfil and the push, they fail: the answer-time stop is logged before the mark, so the wait for the stop's status ("the answer-time stop by chat id is answered", a hard poll that looks after the mark) times out. That wait is the expected failure; the run does not reach the later checks (`answer-delay-red.log`). With the new placement and the same delay between the fulfil and the flag, they pass (`answer-delay-green.log`). Both delays are temporary and removed.

### Runs

- Red on unchanged product code (`e2e-red.log`): Q7, Q8, Q10 and Q11 fail as named; Q4, Q5, Q9 and N3 pass. `unit-red.log`: U12 fails.
- Green: U12 with the unit suite; Q1–Q11 (`e2e-green.log`); Q7–Q11 and F3, F4 with `--repeat-each=5` (`e2e-repeat.log`); the five send specs (`e2e-file.log`).
- The mutations, the delay runs and the final green runs use the final spec and fixture files. If a spec or fixture file changes afterwards, they are run again.

## Docs

In the decision record:

- One bullet for part 1: the three triggers, the `orphan` condition and why it asks for a failed current reply, the exit, the cases.
- The (#1243) bullet for "Send now" says "a chat that has messages and no id"; it becomes "a chat without an id whose current reply failed", with the states that send again named (rows 2a and 9) and the trade of the proposal.
- The sentence "One shape still sends under the failed reply, as before: a stopped send that was itself sent from the queue, through `processNextInQueue`'s own re-entry" holds for a chat with an id only; without an id the drain now stops.
- A list "Accepted limits (#1252)", decided on 2026-12-22 by the orchestrator under the owner's delegation of the same day. Each entry says what triggers it, what the user sees, and why it is not changed:

1. **A release inside an await of a chat switch** (item 2). `navigateHandler` and `initEmbeddedDraft` retire the chat, then await `saveControls()`, and replace `history` later; this window needs a changed control. `initNewChat` replaces `history` before it resets the chat id and sets no loading flag; its awaits are conditional (the temporary-chat settings, the model selector for a URL model that is missing) and need no changed control. All need a Stop before the answer, a queued message, and the stopped send ending inside that one step. Outcomes: the queued message is sent in its own chat at that moment; or it is dropped, when a setup step is also in flight; or, in the `initNewChat` window, it is sent on the empty history while the chat id is still the old chat's. Closing it means making the retire and the history replacement one step in the chat-switch path, which every chat load runs through; the risk of that rework is larger than the defect.
2. **A dropped send's queue waits for the next drain** (item 3). After a delete during the setup wait, or the temporary toggle in a temporary chat that has an id, the queued message stays visible under "Send now". One click or the next message sends it. Before (#1245) the toggle case sent it at once; that changed with PR #1251.
3. **Temporary chats of one socket share one id** (item 4). A new temporary chat's first send is not held by a stop recorded for the previous one, and that stop's late request can cancel it. The earlier temporary chat's queue under the shared id is not cleared either: a release, or the next drain, sends its queued message in the new temporary chat's page. The id format is what the backend routes socket events by; changing it is a backend change.
4. **In a chat with an id, the queue goes on under a failed reply in two cases:** a failure that arrives while the page loads (the load path's drain has no failed check), and a failed send that came from the queue (the re-advance). As before (#1245). Without an id the drain now stops (this change).
5. **`regenerateResponse` and `continueResponse` check `held`, not `waits`.** After a failed first send, an edit that waits and a switch back to the failed branch, Regenerate can go out as a second first send. The path is long and ends in a second chat row, not in lost text.
6. **`stopResponse` after its await** still clears `taskIds` and writes its reply into the history then shown. When the cancel event already sent the queue, the new send's task ids are cleared (Stop still works by chat id). When the user switched chats during the await, the old reply is added to the new chat's messages as a node nothing links to (PR #1256's review).
7. **A note chat draft whose create failed** keeps its reply pending, so the draft stays busy; New Chat is the way out. **The note editor is not keyed on the note id**, so a first message can land in another note's panel when the user switches notes inside the create's round trip. Both from the review of PR #1255 (its Risk section).
8. **A first send to several models that answers with an error** leaves the other column pending. The chat has no id, the composer queues, and Stop does nothing. New Chat is the way out. Found by the probe for this change (`probe-pc.log`). A rejected request is different: it behaves like a failed first send to one model.
9. **The composer, and with it "Send now", has no guard for a chat without an id whose current reply did not fail.** They send with a parent and no chat id, which the backend answers without a chat row. Two states reach it, both by code reading in this change's fixture review, not probed: a temporary chat's first send that is abandoned because the toggle is turned off during its setup wait (the reply is marked done without an error, the history stays, the flag is off); and `createMessagePair` in a new chat whose create fails. The two shapes (#1243) named (the failed reply deleted; several models with an error answer) are not send paths: a lone failed reply cannot be deleted, and entry 8's chat is busy. A guard would need a case in one of the two code-read states; each needs a rare second event.
10. **"Send now" behind an errored file in an idle new chat** (the fifth criterion of (#1243)) stays review-only: the history is empty there, so `orphan` is false and the message goes out as the first send.
11. **The `''` queue is not moved when a workspace save names the chat** (`persistInitialChat`'s adoption). By code reading in the fixture review, not probed: a message still queued under `''` at that moment (for example one that waits for its upload) is no longer shown or sent. As on `main`. This change widens it by one request: the workspace opened in an orphan chat, with a drain inside the save (the window named under the states table). No other state with such a save pending is an orphan (rows 2a and 9).

## Non-goals

Everything on the accepted list. The page's settings write that the send specs can still record (PR #1256) is not part of this issue.

## Review focus

1. No state where the drain guard keeps a message that `main` would send with a chat id, other than the named window; and none where it keeps a message that nothing will ever send, other than the orphan chat with its named exit.
2. Rows 2a to 9 keep `main`'s behaviour.
3. Q7 and Q8 cannot pass when the upload never ends or the drain never runs: the wait for the upload's status read, and the red on `main`.
4. The tightened F3 and F4 hold the answer-time stop, not the early Stop's request.
5. The accepted list: each entry is described correctly; none hides a defect this change makes worse.

## Fix pass 1 (PR #1257, review round 1)

Round 1 found two blocking defects and one non-blocking one. This section is the oracle for the fix; where it differs from the text above, it wins.

### What round 1 found

- **A message the guard keeps is lost when a save names the chat.** `adopt` in `persistWebUIChat` (`workspace-chat-persistence.ts:79-82`) sets the chat id and does not move the `''` queue. The queue panel reads `$chatRequestQueues[$chatId]`. So after Q7's steps, opening the workspace (which saves and names the chat) makes the kept message vanish. On `main` the earlier drain had sent it. The text above called this "one request"; it is every message the guard keeps.
- **The narrowed "Send now" sends in row 4.** A first send to several models answered with an error leaves another column pending and current. `failed(history)` is false there, and "Send now" has no busy check, so it sends with a parent and no chat id. `main` (after (#1243)) refused.
- **Not blocking: Generate Message Pair under the failed reply** makes a done reply current, so `orphan` was false and "Send now" and the drain sent with a parent and no chat id.

### Must add/change

```ts
// early-stop.ts: one test for a failed reply, used by `failed` and `orphan`
const failedReply = (message?: Message | null) => !!message?.error && !message.content;
// `failed` (unchanged in meaning): failedReply of the current message
// `orphan`: the chat has no id, a send would not give it one, and it holds a failed reply
orphan: (chatId: string, { messages }: { messages: Messages }, namesItself: boolean) =>
	!chatId && !namesItself && Object.values(messages).some(failedReply),
```

- The docblock says: a chat without an id that holds a failed reply is one whose first send failed and that nothing has named since. A failed reply anywhere counts: the current one (rows 1, 1b), another column of the same send (row 4), or one further up (a message pair generated under it).
- The two call sites in `Chat.svelte` keep their text; `history` is passed as before. `Chat.svelte` stays at 4675 lines.

```ts
// workspace-chat-persistence.ts persistWebUIChat, in `adopt`, before the id is set
chatRequestQueues.update((q) => moveRequestQueue(q, '', created.id));
```

- The same move the two other adoptions make (`Chat.svelte:3346`, `:3707`). `moveRequestQueue` is in `new-chat-setup.ts`.

### States, as they are after the fix

- Rows 1, 1b: orphan, as before.
- Row 4: orphan is now true. The drain and the composer are unchanged (`busy` returns first; the composer queues). "Send now" refuses, as on `main` after (#1243).
- Rows 2a and 9 (no failed reply anywhere): not orphans, as before. A save that names the chat now takes the `''` queue with it.
- A message pair generated under a failed reply: orphan. The drain and "Send now" stop; the composer still sends there (accepted entry 9).
- The orphan chat has a second exit: a save that names it (the workspace). The queue moves to the id and stays visible; "Send now" then sends in a chat with an id.
- The named window is gone as a loss: a drain inside the save's request is still stopped where `main` sent, but the message moves with the queue and stays visible.

### Required evidence

Logs go to `.run/queue/1252/final/fix1/`.

- **U12** is rewritten for the new predicate: true with a failed current reply; true with a failed column and a pending current column; true with a done reply current whose ancestor reply failed; false with a chat id; false with `namesItself`; false with no failed reply (a user message current; a done reply without an error; a reply with an error and content only). U10 passes unchanged.
- **A unit case at `persistWebUIChat`** (`workspace-chat-persistence.webui.test.ts`): after an adoption the `''` queue's items are under the created id; without an adoption (the create fails, or the chat is no longer current) the `''` queue is untouched. Red before the change.
- **Q12** (`e2e/queue-order.e2e.ts`). New chat without messages; a file is attached while its upload is held; S1 is sent and waits for the upload. A message pair is generated (the hidden `#generate-message-pair-button`, which the shortcut clicks); the case waits for the URL `/c/{id}`. The upload is released: S1 goes out once with that chat id and the file's id. Red on the reviewed head: no completion goes out (the queue is left under `''`). If the page does not name the chat this way, stop and report.
- **Q13** (`e2e/queue-order.e2e.ts`). Two models (`stubSend` with two models, `/?models=a,b`). S1 is sent; its one request is answered with an error. S2 is sent from the composer and is queued. "Send now" on S2: within 1 s no completion goes out, the refusal's toast shows, S2 is still queued. Red on the reviewed head: a completion goes out with no chat id. The expected console error is asserted and removed.
- Red runs for Q12 and Q13 on the reviewed head's product code (`e2e-red.log`), the unit red (`unit-red.log`). Green: the unit suite; Q1–Q13; Q7–Q13, F3 and F4 with `--repeat-each=5`; the five send specs; `make verify-ui-ocu` (the workspace specs run through `adopt`).
- The Q9 mutation is run again against the new predicate (`orphan` without its failed-reply term): Q9 fails at "S1 goes out".
- By code reading only: the workspace opened in an orphan chat (the same `adopt` line that Q12 and the unit case drive); the message pair under a failed reply (U12 covers the predicate).

### Docs (decision record)

- Entry 11 leaves the accepted list: it is fixed. The part 1 bullet says that a save which names the chat takes the queue along, and names the second exit.
- The reason for the failed-reply condition no longer says "the adoption does not move the queue". It says: in the save waits `main` sends the queued message with the saved id; a guard on "messages and no id" would hold it back.
- The narrowed "Send now" bullet: it refuses in a chat without an id that holds a failed reply. That includes several models with an error answer and a message pair under the failed reply.
- Entry 1: `initEmbeddedDraft` awaits `saveControls()` first, then retires and replaces `history` in one step; only `navigateHandler` retires, awaits and replaces later. A release inside `initEmbeddedDraft`'s await drains the old chat in its own page.
- Entry 4: in a chat with an id the queue also goes on under a failed reply when an upload ends and on Escape; the drain has no failed check there.
- Entry 9: in its states a message queued behind its upload also drains with a parent and no chat id. The `createMessagePair` state is a create that fails in an empty new chat. `addMessages` is not called by any component.
- The way out through Regenerate needs the `chat.regenerate_response` permission (default on). Without it, a save that names the chat or Edit on the queued item are what is left.
- The (A8) sentence cites (Q11) for a rejected request; the error answer is by code reading.
