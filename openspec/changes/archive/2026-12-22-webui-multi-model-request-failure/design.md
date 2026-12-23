# Design

**Change surface**

- `src/lib/components/chat/early-stop.ts`: a new exported function `failReplies(messages, ids, error)`. For each id in `ids` whose message exists and is not `done`, it sets `error` and `done: true`. It returns nothing and touches no other message. `ids` may be undefined (a request that named no list): then it does nothing.
- `src/lib/components/chat/Chat.svelte`, `sendMessageSocket` only: the rejected request's `.catch` and the `res.error` branch each call `failReplies(history.messages, <the message ids of messageIdsList>, responseMessage.error)` so that the page sees the result (the write must be followed by an assignment that Svelte tracks, as the existing lines do). `handleOpenAIError` itself does not change. The file has 4675 lines on `main` and must not grow; lines are paid back inside these two branches (for example the three-line `responseMessage.error = { content: error }`).
- `src/lib/components/chat/early-stop.test.ts`: U13.
- `e2e/queue-order.e2e.ts`: Q13 rewritten, Q14 added (one loop over the two failures). The file stays under 800 lines.
- Docs: see "Docs".

**Must preserve**

1. A per-model error over the socket (`chatCompletionEventHandler` → `handleOpenAIError`) ends only its own reply. By code reading: the new call is in `sendMessageSocket`, not in `handleOpenAIError`.
2. A request for one reply (a single model, a regeneration or a continuation of one column) changes nothing else: finished replies of other columns keep their content and get no error (U13).
3. A reply of another request that is still pending is not touched: the helper goes by the ids of the failed request, not by the parent's children (U13).
4. A send stopped before its answer that then fails: Stop has already ended its replies, so they get no error. U13 has the row for a column that Stop ended; G2 and G3 of `e2e/stop-before-answer.e2e.ts` (one model) pass unchanged.
5. Q1–Q12 of `e2e/queue-order.e2e.ts` pass unchanged; so do the cases of `e2e/stop-before-answer.e2e.ts`, `e2e/empty-chat-id-writes.e2e.ts`, `e2e/note-chat-draft.e2e.ts`.

**Must change**

- After a request-level failure of a send to several models, no reply of that send is pending, in a new chat and in a chat that has an id.

**Governing invariant**

A completion request that fails as a whole leaves none of its replies pending.

**Sibling surfaces**

- **The two request-failure branches** of `sendMessageSocket`: the `.catch` (a rejected request; it also sets the first reply current) and `res.error` (an error answer; the current reply stays the last column). Both get the call.
- **`handleOpenAIError`'s other caller**, the socket's per-model error: unchanged (must preserve 1).
- **`regenerateResponse` and `continueResponse`** go through `sendMessage` and `sendMessageSocket`. A continuation names no list. A regeneration names the replies it creates: one column, or, when the user message named one model, the models selected now, which can be several. In each case the helper fails only the replies of that request that are still pending.
- **Readers of the result:** `earlyStop.busy` (the current reply is done, so the chat is not busy), `earlyStop.failed` (the current reply failed, so the composer refuses), `earlyStop.orphan` (a failed reply and no id, so the queue and "Send now" stop), `earlyStop.consume` at the send's exit (releases unless the page shows a failed reply as current; unchanged rule).
- **`stopResponse`**: with no reply pending it has nothing to stop; Stop is hidden because the chat is not busy.
- **A chat switch while the request is in flight:** the helper skips ids that the history on the page does not hold.
- **The note chat panel and temporary chats** send to one model or go through the same function; no separate path.
- **"Merge Responses"** (`MultiResponseMessages.svelte`) shows once every column has ended. It can now show under columns that all failed, as today after per-model errors; a click sends a merge of empty answers. Accepted, not changed.
- **The saved chat:** neither failure branch saves. In a chat that has an id the other columns' failure exists on the page only; after a reload `loadChat` ends an interrupted reply, so the chat is not busy there either.

**Seams under test**

- The helper, as a unit.
- The browser: what the page shows for each reply of the send, the Stop button, the queue, and the requests that go out.

**Required evidence**

U13 (`early-stop.test.ts`), `failReplies`:

| Input                                                                          | Expected                                           |
| ------------------------------------------------------------------------------ | -------------------------------------------------- |
| ids `[a, b]`; `a` failed and done, `b` pending                                 | `b` gets `a`'s error and `done: true`              |
| ids `[a, b]`; `b` done with content                                            | `b` unchanged: its content stays, it gets no error |
| ids `[a]`; `b` pending, a child of the same parent                             | `b` unchanged                                      |
| ids `[a, b]`; `b` done with no content and no error (a column that Stop ended) | `b` unchanged                                      |
| ids `[a, x]`; no message `x`                                                   | no throw, nothing added                            |
| ids undefined                                                                  | nothing changes                                    |

Q13 and Q14 (`e2e/queue-order.e2e.ts`), one loop over `error` and `reject`; two stub models; the queue is on. Each reply is checked by its own element (`#message-{id}`, the ids of the request's `message_ids`): the failure text also shows in a toast.

| Step                                                                                                      | `main`, error answer          | `main`, rejected                                                       | With the fix, both                                                                                                           |
| --------------------------------------------------------------------------------------------------------- | ----------------------------- | ---------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| 1. Send S1; while it is in flight send S2                                                                 | S2 is queued                  | S2 is queued                                                           | S2 is queued                                                                                                                 |
| 2. The request fails                                                                                      | column B empty; Stop shown    | column B empty; Stop hidden                                            | both replies show the failure text; Stop hidden                                                                              |
| 3. "Send now" on S2 (`refusedNow`)                                                                        | refuses, S2 stays             | refuses, S2 stays                                                      | refuses, S2 stays                                                                                                            |
| 4. Wait until no toast shows, then send S3 from the composer                                              | S3 is queued                  | refused                                                                | refused: the composer's message shows once, no request goes out, one message is queued (S2), S3's text stays in the composer |
| 5. Clear the composer; Regenerate on the current column, "Try Again", its answer, Stop (`regenerateExit`) | "Try Again" cannot be reached | S1 again without a chat id, the chat is named, S2 goes out with its id | as the rejected column of `main`                                                                                             |

- **Red on `main`:** Q13 (error) and Q14 (rejected) both fail at step 2, "both replies show the failure".
- **The current column** is the last one after an error answer and the first one after a rejection (the rejection branch sets the first reply current; the error-answer branch does not). `regenerateExit` clicks the first Regenerate button today; it gets a parameter for the button to click, and the two cases pass the current column's. A click on a column that is not current only selects it and closes the menu: that is why "Try Again" could not be reached in the error row of `probe-queued.log`.
- **Step 4 comes after step 3 and after the toasts are gone:** both refusals show the same text, and `refusedNow` looks for exactly one.
- **The composer is cleared in step 5:** with text in the composer the page shows the send button in place of Stop while a reply generates.
- **Measured with the fix simulated** (`.run/queue/1258/probe-fix.log`, `probe-fix-state.log`; the two calls written inline, then removed): steps 1–4 as the last column says in both rows, and "Try Again" on the current column sends S1 for that one model without a chat id and names the chat. The Stop of step 5 was not reached in those runs, because S3's text was still in the composer; the state log shows the regenerated reply current and pending with its task id. Step 5's last part is measured on `main` in the rejected row (`probe-queued.log`).
- The old Q13 queued S2 through the composer after the failure, which worked because the chat was stuck busy. With the fix the composer refuses there (step 4), so S2 is queued while S1 is in flight.

**Non-goals**

- No browser case in a chat that has an id, and none for a per-model socket error.
- The failure of the other columns is not saved to the chat (see "Sibling surfaces").
- No change to the composer, the queue rules, `orphan`, or `handleOpenAIError`.
- No change to what a regenerated column does to the other column.

**Docs**

- New decision record `docs/decisions/implemented/bug-fix/2026-12-22-multi-model-request-failure.md` (frontmatter as in `2026-12-22-draft-restore-writes.md`; `references` names the issue and the archived change). Sections: Problem (the table of the proposal), Decision (the helper and its two call sites; why by the request's ids), Consequences (the stated limits; Q13 changed and why).
- `docs/decisions/implemented/bug-fix/2026-12-21-stop-before-answer.md`, "Accepted limits (#1252)":
  - Entry 8 keeps its number and becomes a closed entry: what the state was, and that (#1258) ends every reply of a request that fails as a whole, with Q13 and Q14.
  - Entry 9, the bullet about the two shapes (#1243) named: "the chat of entry 8 is busy" becomes: after an error answer to several models every reply has failed, so the composer refuses as after any failed reply (#1258).
- `openspec/specs/chat-new-chat-first-send/spec.md`: the scenario "Send now with several models after an error answer" is reworded by the delta.

**Review focus**

1. Is any reply of a failed request still pending in any branch, and is any reply of another request touched?
2. Do the two branches leave the page in the same state apart from which reply is current, and is each reader of that state (busy, failed, orphan, consume) right in both?
3. Does the rewritten Q13 still cover what the old Q13 covered ("Send now" sends nothing after an error answer to several models)?
4. Is accepted entry 8 closed truthfully, and is entry 9 still right?
