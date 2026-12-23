# Design

**Change surface**

- `src/lib/components/chat/workspace-chat-persistence.ts`:
  - in `createWorkspaceChatPersistence` (the owner): a new method `continuationChatId(options)`, with `options` = `{ history, embedded, save, onSaveFailed }`. The save is injected, as the owner's other methods take theirs;
  - in `bindWorkspaceChatPersistence`: a bound `continuationChatId()` that passes the page's history, `embedded`, the create half of `persistGeneratedMessages` as `save`, and a new dependency `onSaveFailed: () => void`. The create half becomes a local function that both use (no change of behaviour for `persistGeneratedMessages`).
- `src/lib/components/chat/Chat.svelte`: `continueResponse` takes its chat id from `await boundWorkspaceChat.continuationChatId()` and returns when it is `null`; the binding passes `onSaveFailed: () => toast.error($i18n.t('Failed to create chat'))`. Nothing else.
- `src/lib/components/chat/workspace-chat-persistence.test.ts`: U1–U9.
- `e2e/unnamed-chat-send.e2e.ts`: C1–C5, reusing the file's helpers. The file stays under 800 lines.
- Docs: see "Docs".
- No change to `sendMessage`, `sendMessageSocket`, `early-stop.ts`, the backend, or i18n.

**The measured form** is `.run/queue/1264/probe3-fix.diff` (product code) with `.run/queue/1264/probe3-unit-draft.diff` (a draft of U1–U9). Both were applied, measured, then removed; the tree is clean. Measured: `Chat.svelte` 4675 lines after prettier (limit 4675); the persistence module 504 lines; `make typecheck` 7568 (ceiling 7568; `probe3-typecheck.log`); `make lint-scoped` passes (`probe3-lint.log`); the unit file 26 passed; the browser probe as in "Evidence" (`probe3-fix.log`). The exact form is the implementer's; the behaviour, the two line limits and the ceiling are not.

**The owner's `continuationChatId(options)`**, in order:

1. Read the page's chat id, the history, the current reply's id, and the user message the current reply answers.
2. If the chat has an id, or the chat is temporary, or that user message has no parent: answer the page's chat id (it may be empty). No save.
3. If a save of an earlier call is in flight in the current epoch: answer `null`. The mark belongs to its epoch, so a save left behind by New Chat does not hold a continuation in the new chat off.
4. If `embedded` (a note chat draft): call `onSaveFailed`, answer `null`.
5. Take a guard (`guard`) that holds while the epoch is current, the chat is not temporary, the history object is the same and the current reply is the same.
6. Call `save`. If the guard does not hold for the result: answer `null`. If the save gave no id: call `onSaveFailed`, answer `null`. Else answer the id. The mark is cleared on every exit.

**Must preserve**

1. A continuation in a chat that has an id: no save, the same request as before (U1). The Continue button shows only on a reply that has ended, and `continueResponse` still checks that before it marks the reply.
2. A continuation of a reply to a first message in a chat without an id goes out with no parent and no chat id, and the page makes no create request (U3, C4).
3. `continueResponse` returns at once while a stopped send is unanswered (`earlyStop.held`), before anything else.
4. `persistGeneratedMessages` behaves as before: P1–P6 of `e2e/unnamed-chat-send.e2e.ts`, Q12 of `e2e/queue-order.e2e.ts`, the existing unit cases of `workspace-chat-persistence.test.ts`, and the six other send specs pass unchanged.
5. A temporary chat never reaches the save (U2).
6. Reply actions other than Continue write no chat row without a chat id (`openspec/specs/chat-new-chat-first-send/spec.md`, "Reply actions write no chat row before the chat has an id"; E1–E4 of `e2e/empty-chat-id-writes.e2e.ts`). Continue is not in that requirement's list; the new save is a create, not a write with an empty id.

**Must change**

- In C-S1 and C-S2, Continue sends its request with a chat id, after one create request.

**Governing invariant**

No completion request of the chat page carries a parent and no chat id, except in a temporary chat. After (#1260) `sendMessage` held it; `continueResponse` was the one other caller of `sendMessageSocket` (`grep -n "sendMessageSocket(" src/lib/components/chat/Chat.svelte`: two call sites).

**Sibling surfaces**

- **The note chat panel.** Its sends create the draft's chat through `onCreateEmbeddedChat` (`sendMessage`). A draft can still hold messages without a chat: a pair whose create failed, then a second pair (its save with an empty id does nothing). Continue there is refused (step 4, U9).
- **`mergeResponses`** sends a merge completion, not through `sendMessageSocket`. Not touched.
- **`owner.guard(getActiveId, getTemporary, canAdopt)`** captures the epoch and the chat id when it is made. For `null` it holds while the page's chat id is still the one at the start; for an id, while the page's chat id is that id. New Chat, a chat switch and the temporary toggle retire the epoch.
- **The save** creates the chat from the history on the page, sets the page's chat id, moves the queue of the unnamed chat to the id, replaces the URL and refreshes the chat list; it gives no id when the create fails or the page left. With another save pending it waits for that save and updates the chat.
- **Two clicks.** On `main` a second click does nothing because the reply is marked as generating at once. Now the mark comes after the save, so step 3 holds the second click off during the save; after the save the mark holds it off as before. Measured: two clicks during a held save give one create and one continuation (`probe3-fix.log`, C6).
- **A composer send during the save** changes the current reply, so the guard fails and the continuation is dropped; the send waits for the save in `beginSend` and goes out with the id. Measured (`probe3-fix.log`, C7).
- **The queue in C-S1:** the queue and "Send now" refuse until the chat has an id. Continue now names the chat; the chat then behaves as a saved chat with a failed reply (accepted entry 4 of the stop-before-answer record), as after a composer send under (#1260).
- **The request after the save:** `sendMessageSocket` gets the id, so no title task runs and the answer's adoption branch does nothing.

**Evidence**

Unit, `workspace-chat-persistence.test.ts`, against the owner (`createWorkspaceChatPersistence()`), as the file's existing cases are built: no module mock, the default node environment, the `chatId` and `temporaryChatEnabled` stores set by the case. `save` is a `vi.fn` the case holds and settles; on success it sets the `chatId` store to its id, as the real save's adoption does. The history is three messages: `p`, the user message `u` (under `p`, or a first message), and the current reply `r` that answers `u`.

| #   | Setup                                                                            | `continuationChatId()`                     | `save`      | `onSaveFailed` |
| --- | -------------------------------------------------------------------------------- | ------------------------------------------ | ----------- | -------------- |
| U1  | the chat has an id                                                               | that id                                    | not called  | not called     |
| U2  | no id; temporary chat; `u` is under `p`                                          | `''`                                       | not called  | not called     |
| U3  | no id; `u` is a first message                                                    | `''`                                       | not called  | not called     |
| U4  | no id; `u` is under `p`; the save gives an id                                    | that id                                    | called once | not called     |
| U5  | as U4; the save gives no id                                                      | `null`                                     | called once | called once    |
| U6  | as U4, the save gives an id; the page leaves during the save (`retire`)          | `null`                                     | called once | not called     |
| U7  | as U4, the save gives an id; the current reply is another one when the save ends | `null`                                     | called once | not called     |
| U8  | as U4; a second call while the save is held                                      | the second call: `null`; the first: the id | called once | not called     |
| U9  | as U4; `embedded`                                                                | `null`                                     | not called  | called once    |

- **Red:** U1–U9 fail before the method exists (`unit-red.log`).
- **Each guard row fails for its own reason**, checked on the draft by removing one line at a time: without the guard check U6 and U7 fail; without the in-flight check U8 fails; without the failure report U5 fails. In U6 and U7 the save succeeds and is asserted called, so a swallowed error cannot make them pass.
- The bound wiring (a few lines) has no unit case; C1–C5 run through it.

Browser, `e2e/unnamed-chat-send.e2e.ts`. Measured on `main` (`probe-main.log`) and with the measured form applied (`probe3-fix.log`; the probe's case names differ, see the sources `probe-main-spec.ts.txt`, `probe2-spec.ts.txt`):

| Case | State and action                                                                                                             | `main`                                                                                              | With the change                                                                                                                                                                                                                        |
| ---- | ---------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| C1   | C-S1; Continue on the pair's reply                                                                                           | one request: parent, the reply's id as `assistant_message_id`, no chat id; no create; URL unchanged | one create, then that request with the chat's id; URL `/c/{id}`                                                                                                                                                                        |
| C2   | C-S2 with the first three creates answered 500 (the pair's, the send's, the first Continue's); Continue, then Continue again | the first Continue sends the request with a parent and no chat id                                   | first Continue: three creates in all, no request, the message "Failed to create chat", URL unchanged, the Continue button still shows. Second Continue: the fourth create succeeds, then the request with the chat's id; URL `/c/{id}` |
| C3   | C-S1 with the create held; Continue; New Chat in place; the create released; then the first message of the new chat          | (no create is made; the continuation goes out at once)                                              | the released create answers; the only new completion is the new chat's message, with no parent and no chat id; "Failed to create chat" does not show; one create in all                                                                |
| C4   | A pair in an empty new chat whose create is answered 500; Continue on the pair's reply                                       | one request: no parent, the reply's id, no chat id; one create in all (the pair's)                  | the same                                                                                                                                                                                                                               |
| C5   | C-S1 with the create held; Continue twice; the create released                                                               | (two clicks: the second does nothing; no create)                                                    | one create in all, one continuation with the chat's id                                                                                                                                                                                 |

Assertion order in C1 and C2's second Continue: one completion request goes out and carries a parent, the continued reply's id and a chat id; the number of create requests the page made; the request's chat id is the id the create returned; the page's URL holds that id; the chat read back from the backend holds the messages that were on the page. C2's first Continue: after the click settles (a request goes out or the failure message shows), no request went out; the failure message shows; the create count; the URL.

- **Red on unchanged code:** C1 fails at "it carries a chat id". C2 fails at "no completion goes out". C4 passes (must preserve). C3 and C5 cannot reach their state (no create is made) and fail waiting for the held create.
- **C3's red run is by removal**, as P6's: with the guard check removed from the owner's `continuationChatId` (it then reports a failed save when the page left), C3 fails at "the failure message does not show". The check is put back after the red run.
- **Counts in C3 and C5:** `fx.bodies` already holds the rejected first send, so new completions are counted from there. C-S1's pair makes no create (its save with an empty id does nothing), so the held create is the page's first.
- **Console errors:** each failed create logs two (`createFailureLogged`). C2 waits for them after each failed create and waits until no toast shows before each Continue.
- **Stop is not asserted** after Continue (stated limit). C3 follows P6: the failure-message check is a single look after the new chat's request went out.
- The Continue button is `#continue-response-button`; it shows on the last reply. With text in the composer the pair's text must be cleared first (`ControlOrMeta+a`, `Backspace`), as in Q13.

**Docs**

- New decision record `docs/decisions/implemented/bug-fix/2026-12-23-continue-names-chat.md`: the two states, the rule and where it lives, the note chat draft's refusal, the outcomes of two clicks and of a composer send during the save, the stated limits, and `## Alternatives considered` (refuse instead of create; the rule in `sendMessageSocket`; the block inline in `Chat.svelte`).
- `docs/decisions/implemented/bug-fix/2026-12-22-unnamed-chat-send.md`: a cross-link where it declines "Continue Response" and where it lists it as open: covered since (#1264), see the new record. The decision text itself stays as written.
- `docs/decisions/implemented/bug-fix/2026-12-21-stop-before-answer.md`, accepted entry 9: "What stays open is Continue Response (#1264)" becomes closed by (#1264).

**Non-goals**

- The title of a chat named by a save; a continuation of a reply to a first message; showing the continued reply as generating before its first event; a browser case in the note panel; changing `sendMessage`'s branch of (#1260).

**Review focus**

1. Is there a path through `continueResponse` that still sends a parent without a chat id, other than a temporary chat?
2. Does `continuationChatId` tell "left", "failed" and "saved" apart in every exit, and is the in-flight mark always cleared and never held across a leave?
3. Is `persistGeneratedMessages` unchanged in behaviour after its create half moved?
4. After a failed save or a leave: is the reply left as it was, and does nothing stay held?
