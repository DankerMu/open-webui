# Design

**Change surface**

- `src/lib/components/chat/Chat.svelte`, `sendMessage` only, in the block that gives a chat without an id its id after the setup wait (`if (!_chatId)`): a third branch after the note chat draft's and the temporary chat's.

  ```js
  } else if (history.messages[parentId]?.parentId) {
  	_chatId = (await boundWorkspaceChat.persistGeneratedMessages(false)) ?? '';
  	if (!canAdoptSend()) return abandon();
  	if (!_chatId) return (toast.error($i18n.t('Failed to create chat')), abandon());
  }
  ```

  `parentId` is the id of the send's user message; its `parentId` is what the request sends as `parent_id`. The exact form is the implementer's, the behaviour is not. `wc -l` stays at most 4675: the added lines are paid back inside `sendMessage`.

- `e2e/unnamed-chat-send.e2e.ts` (new): P1–P5.
- Docs: see "Docs".
- No change to `early-stop.ts`, `workspace-chat-persistence.ts`, the backend, or i18n ("Failed to create chat" exists).

**Must preserve**

1. A first message (its user message has no parent) goes out without a chat id and is named by its answer: every first-send case of `e2e/queue-order.e2e.ts`, `e2e/stop-before-answer.e2e.ts` and `e2e/reasoning-effort.e2e.ts`.
2. Q9: a first message that waits behind its upload in an empty new chat goes out as a first send.
3. Q12: a message that follows a generated pair goes into the chat the pair's save names. The chat has its id when the send starts (Q12 waits for the URL; a send that started earlier would wait for the save in `beginSend`); the new branch is not reached.
4. After a failed first send with no pair below it, the composer, the queue and "Send now" refuse, and Regenerate with "Try Again" re-sends the first message without a chat id (Q4–Q8, Q13, Q14). The regenerated user message has no parent.
5. A note chat draft and a temporary chat name themselves in the two branches above the new one (`e2e/note-chat-draft.e2e.ts`; the temporary cases of `e2e/reasoning-effort.e2e.ts`).
6. A chat that has an id never reaches the block.
7. Reply actions without a chat id write no chat row (E1–E4 of `e2e/empty-chat-id-writes.e2e.ts`). The new save is a create by a send, not a write with an empty id.

**Must change**

- In S1, S2, S3 and S4 a message sent from the composer goes out with a chat id, after one create request.

**Governing invariant**

`sendMessage` sends no request that carries a parent and no chat id.

**Sibling surfaces**

- **The callers of `sendMessage`:** `submitPrompt` (the composer, "Send now", the queue's advance), `submitMessage` (a follow-up click), `regenerateResponse`, and `editMessage` in `src/lib/components/chat/Messages.svelte` (Edit then Send). All get the rule. Only the composer has a browser case.
- **The refusals before the send** (`failed` at the composer, `orphan` at the queue's advance and "Send now") are unchanged: a refused message never reaches `sendMessage`.
- **`continueResponse`** calls `sendMessageSocket` directly and does not get the rule (stated limit; (#1264)).
- **S4: a send to several models stopped before its answer, then answered with an error** (found in the review of (#1258)): Stop ended every column, the error lands on the first, the current column is the last one with no error, so the composer sends. Measured: with a parent and no chat id on unchanged code, with the chat's id under the rule (P5). The saved chat holds the failed first column.
- **`beginSend`** (`workspace-chat-persistence.ts`): with no chat id, no temporary flag and no note panel the send is marked as the page's first send (`firstSendPending`) for its duration, also when the new branch names the chat. The request then carries a chat id, so the answer's adoption branch (`res.chat_id && $chatId !== res.chat_id`) does nothing. Measured: the three probes and six send specs pass with the branch simulated.
- **`persistGeneratedMessages(false)`** → `persistSiblingMessages`: with no save pending it creates the chat from the history on the page (which already holds the send's user message and pending reply), sets the page's chat id, moves the queue of the unnamed chat to the id, replaces the URL and refreshes the chat list. With a save pending (not reachable here: `beginSend` waited for it) it would wait and update.
- **`orphan` and `failed`** (`early-stop.ts`): unchanged. In S1 the queue and "Send now" still stop until a composer send names the chat; after that the chat has an id and behaves as a saved chat with a failed reply (accepted entry 4 of the stop-before-answer record).
- **The title and tags tasks** run only for a request without a chat id (`generationTasks`): a chat named by the save keeps its default title (stated limit).

**Evidence**

Measured on unchanged code (`.run/queue/1260/probe-main.log`; P4 and P5 in `probe2-main.log`, on the code of (#1258)) and with the branch simulated (`probe-fix.log` for P1–P3 without the failure message; `probe2-fix.log` for P4 and P5 with it; `probe-fix-specs.log`: six send specs, 76 passed). Sources: `probe-main-spec.ts.txt`, `probe-fix-spec.ts.txt`, `probe2-spec.ts.txt`.

| Case | State                                                                                      | `main`: the composer's request    | With the change                                                                                                                                                                                                                     |
| ---- | ------------------------------------------------------------------------------------------ | --------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P1   | S1: first send rejected; pair under the failed reply                                       | parent, no chat id; URL unchanged | one create, then parent and the chat's id; URL `/c/{id}`                                                                                                                                                                            |
| P2   | S2: temporary chat, the functions list held, first message sent, toggle off, list released | parent, no chat id; URL unchanged | one create, then parent and the chat's id; URL `/c/{id}`                                                                                                                                                                            |
| P3   | S3: the first create answered 500; pair in an empty new chat                               | parent, no chat id; URL unchanged | the second create succeeds, then parent and the chat's id; URL `/c/{id}`                                                                                                                                                            |
| P4   | S3 with the first two creates answered 500; then a second message                          | the first message as P3           | first message: two creates in all, no completion request, the message "Failed to create chat", the reply ends (Stop hidden), URL unchanged. Second message: the third create succeeds, then parent and the chat's id; URL `/c/{id}` |
| P5   | S4: two models, Stop before the answer, the answer is an error body                        | parent, no chat id; URL unchanged | one create, then parent and the chat's id; URL `/c/{id}`                                                                                                                                                                            |

Each case asserts, after the composer send and in this order: that one completion request goes out and carries a parent and a chat id (P4's first message: that none goes out, and the failure message shows); the number of create requests the page made; that the request's chat id is the id the create returned; that the page's URL holds that id; that the chat read back from the backend (`GET /api/v1/chats/{id}`) holds the messages that were on the page before the send (S1: the first message, the failed reply and the pair; S2: the abandoned message; S3: the pair; S4: the first message and both columns) and the sent message. P4 asserts its first message's row before the second message.

- **Red on unchanged code:** P1–P3 and P5 fail at "the request carries a chat id". P4 fails at "no request goes out". These are the first assertions; the create counts also differ on unchanged code (P1, P2, P5: 0; P3 and P4's first message: 1).
- **Console errors:** each failed create logs a failed-resource line and a `console.error` (`src/lib/apis/chats/index.ts`). P3 and P4 wait for them and remove them before `sendLog` checks the rest, as `failureLogged` does for a failed send.
- States are set up as in the probe sources: `stubSend`, `fx.release(0, 'reject')`, `#generate-message-pair-button`, `hold(page, '/api/v1/functions/', 'GET')`, `#temporary-chat-button`, a route on `**/api/v1/chats/new`, `sendAndStop` and `fx.release(0, 'error')` with two stub models. P4 waits until no toast shows before its second message.

**Docs**

- New decision record `docs/decisions/implemented/bug-fix/2026-12-22-unnamed-chat-send.md`: the four states, the rule, why create and not refuse, the stated limits (among them: in S1 the queued messages go out after the composer's message; the window between the save and the request).
- `docs/decisions/implemented/bug-fix/2026-12-21-stop-before-answer.md`:
  - The "Send now" bullet (the lines ""Send now" sends again in the other such states …", "The two states of accepted limit 9: the send goes out with a parent and no chat id …" and "The trade: …"): the two states now save the chat first and send with its id (#1260); the text says so and keeps the history of the choice.
  - Accepted entry 9: closed by (#1260) for sends through `sendMessage`; what stays is "Continue Response" (#1264). Its sentence "After an error answer to several models every reply has failed, so the composer refuses" is narrowed: the exception it names (Stop before the error answer) now names the chat first (P5).

**Non-goals**

- `continueResponse`; the title of a chat named by a save; putting a failed send's text back into the composer; relaxing `orphan` or `failed`.

**Review focus**

1. Is there a path through `sendMessage` that still sends a parent without a chat id (the note panel without `onCreateEmbeddedChat`, a temporary flag that changes during the save, a save that returns an id for another chat)?
2. Does the new branch change any first send, Q9 or Q12?
3. The send is marked as the page's first send while the branch names the chat: is any reader of `firstSendPending` or of held first-send events wrong in that window?
4. After a failed save: is the page left in a state the next send recovers from, and is anything left held or queued for good?

**Fix pass 1 (review round 1 of PR #1265)**

The review found no defect and one gap: the exit for a user who leaves during the save has no case.

- **P6** (`e2e/unnamed-chat-send.e2e.ts`): S3 (the first create answered 500), with the second create held. The user sends a message from the composer; when the create request has reached the route, the user opens a new chat in place; the create is released and answers. Then the user sends the first message of the new chat. Assert, in this order: the released create has answered; one completion request goes out, it carries the new chat's message, no parent and no chat id; the message "Failed to create chat" does not show; the page made two create requests.
  - The new chat's first message is the positive signal: it goes out after the abandoned send has left, and a failure message would still show then (it stays for seconds).
  - **Red** with the line `if (!canAdoptSend()) return abandon();` removed from the branch: the save gives no id for a page that is no longer current, so the failure message shows. P6 fails at "the failure message does not show". The line is put back after the red run.
- **Docs** (the new decision record; the stop-before-answer record gets the caveat only):
  - A stated limit: the row the save creates holds the send's pending reply. If the send then never reaches the backend (the user leaves during the save, or the request fails before the backend's own save), the row keeps that reply. Reopened, a chat with one model ends it; with several models a column that is not current stays pending. By code reading. On `main` these states left no row.
  - The limit "queued messages go out after the composer's message": the refusal behind it needs a failed reply (S1; S4 after its error answer). After a failed save in S2 or S3 nothing refuses and nothing moves the queue on by itself; "Send now" or an upload that ends sends a queued message, which saves the chat itself. (Corrected after the re-review.)
  - The window between the save and the request also admits the composer with the message queue off (it stops and sends).
  - Regenerate on the failed first reply while a send under a pair waits for the page's setup: the two sends get two chats. An existing narrow window; before, the answer of the send under the pair was not saved at all. By code reading.
  - Two sends that both reach the branch: the second waits for the first one's save and then updates the chat; a failed update would leave its reply pending. Two rare events; by code reading.
  - The stop-before-answer record: where it says "Send now" and the drain now save first, add that only the composer has browser cases.
- The living spec names "Continue Response" as not covered and gets the scenario "The user leaves while the chat is saved".
