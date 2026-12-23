---
id: 2026-12-22-unnamed-chat-send
title: A send under an existing message names the chat first
kind: bug-fix
status: implemented
date: 2026-12-22
supersedes: none
references: 'https://github.com/DankerMu/open-webui/issues/1260; openspec/changes/archive/2026-12-22-webui-unnamed-chat-send; docs/decisions/implemented/bug-fix/2026-12-21-stop-before-answer.md'
---

# A send under an existing message names the chat first

## Problem

The backend answers a completion request that has a parent message and no chat id directly. It writes no chat row and starts no task (`backend/open_webui/main.py`, `is_new_chat` needs a null parent). The user sees an answer that is gone after a reload (#1260).

The page could send that request in a chat that holds messages and has no id. Four states reach it. Each was measured on `main`. In each, a message sent from the composer went out as one request with a parent and no chat id. The URL stayed on the new-chat page.

| State | How the page gets there                                                                                                                                                                                                                     |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| S1    | A first send fails. The Generate Message Pair shortcut adds a pair under the failed reply. The current reply is the pair's, so the composer does not refuse.                                                                                |
| S2    | A temporary chat's first message waits for the page's setup. The temporary toggle is turned off during the wait. The send is abandoned. Its message and an ended empty reply stay.                                                          |
| S3    | The Generate Message Pair shortcut runs in an empty new chat, and its create request fails. The pair stays on the page. Nothing shows an error.                                                                                             |
| S4    | A send to several models is stopped before its answer, and the answer is an error body. Only the first column gets the error. The current column is the last one, ended and empty. Found in the review of (#1258) and measured on its code. |

S1 to S3 were accepted limit 9 of (#1252) (`2026-12-21-stop-before-answer.md`).

## Decision

Decided by the orchestrator under the owner's delegation of 2026-12-22. Revisable.

- **One rule in `sendMessage`** (`src/lib/components/chat/Chat.svelte`). It sits where a send gives its chat an id, after the setup wait.
  - When: the chat has no id. It is not a note chat draft and not a temporary chat; both name themselves there. The user message of the send has a parent.
  - Then: the page first saves the chat. It uses the existing save of generated messages, `boundWorkspaceChat.persistGeneratedMessages(false)`. A generated pair in an empty new chat uses the same path. The send then goes out with the saved chat's id, as in any saved chat.
  - If the save gives no id and the send still owns the page: the page shows "Failed to create chat". The send is abandoned like any abandoned send. No request goes out, and the reply ends empty. The next send tries the save again.
  - If the user left meanwhile, the send is abandoned without a message, as before.
- **A first message is untouched.** Its user message has no parent. The backend names its chat, as before.
- **Create the chat, do not refuse.** The issue left both open. A refusal leaves S2, S3 and S4 with no way to send short of New Chat. The save path exists. A later message already follows a generated pair into the chat that path names (case Q12).
- **The rule sits in `sendMessage`, not in its callers.** Every send passes through it:
  - `submitPrompt`: the composer, "Send now" and the queue's advance.
  - `submitMessage`: a follow-up click.
  - `regenerateResponse`.
  - `editMessage` in `Messages.svelte`: Edit, then Send.
- **`orphan` and `failed` stay.** Their refusals come before the send and do not change. The composer refuses while the current reply is a failed one. The queue and "Send now" refuse while a chat without an id holds a failed reply. Regenerate is the way out there. The rule applies only to a message the page does send.
- **"Continue Response" is declined and tracked as (#1264).** This partly declines the issue's second criterion in S1. A continuation of the pair's reply still goes out with a parent and no chat id. `continueResponse` goes around `sendMessage` and has no send ownership. Naming the chat there needs its own handling of leaving and its own cases.

The browser cases P1 to P5 are in `e2e/unnamed-chat-send.e2e.ts`. Each sends a message from the composer and then asserts, in this order:

1. One completion request goes out. It carries a parent and a chat id.
2. The page made the expected number of create requests.
3. The request's chat id is the id the create returned.
4. The page's URL holds that id.
5. The chat read back from `GET /api/v1/chats/{id}` holds the messages that were on the page before the send, and the sent message.

| Case | State                                                         | Creates                   |
| ---- | ------------------------------------------------------------- | ------------------------- |
| P1   | S1                                                            | 1                         |
| P2   | S2                                                            | 1                         |
| P3   | S3; the first create is answered 500                          | 2                         |
| P4   | S3; the first two creates are answered 500; then a second try | 2, then 3 after the retry |
| P5   | S4                                                            | 1                         |

- P4's first message asserts that no request goes out and "Failed to create chat" shows. Two creates were made, the reply ends and the URL does not change. Its second message then passes the five steps above.
- On unchanged code P1 to P3 and P5 failed at "it carries a chat id". P4 failed at "no completion goes out". All five pass with the change.
- Each failed create logs a failed-resource line and a `console.error`. P3 and P4 wait for both and remove them. Any other console error fails the case.

## Consequences

- **"Continue Response" does not pass through `sendMessage`.** `continueResponse` calls the request function directly. It still sends with a parent and no chat id in two states: on the pair's reply in S1, and on the empty reply a failed save leaves. In S2, S3 and S4 the continued reply answers a first message, whose request has no parent. Known by code reading. Not probed and not changed. Tracked as (#1264).
- **The chat's title.** A chat named by this save keeps its default title. The title task runs only for a send that has no chat id. The same holds for a chat named by a generated pair. Known by code reading.
- **Browser cases use the composer.** "Send now", the queue's advance, a follow-up click, Regenerate, and Edit then Send reach the rule by code reading only.
- **S1's saved chat holds the failed first reply.** It is a saved chat with a failed reply above the pair, like any other.
- **A save that fails leaves the message on the page** with an ended empty reply. Its text is not put back into the composer. Messages that the queue's advance sent are not put back into the queue either.
- **In S1 queued messages go out after the composer's message.** The queue and "Send now" refuse until a send names the chat. The composer's message names it, and the queue follows into the chat.
- **A narrow window, by code reading.** The save sets the chat id before the request goes out. In between, "Send now" sees a chat that is neither unnamed nor held. It can then stop the reply that is not sent yet and send its own message. The first request's answer can then cancel that message's task. This is the class of (#1239). Not probed and not changed.
- **The send stays marked as the page's first send** (`firstSendPending`) while the rule names the chat. The request then carries a chat id, so the answer's adoption branch does nothing.
- **Accepted limit 9 of (#1252) is closed** for sends through `sendMessage`. The stop-before-answer record now says so. What stays open is "Continue Response" (#1264).
- **The rule reads the parent from `_history`**, the send's copy of the history. The request takes its `parent_id` from a copy of the same message. Reading `history` instead adds a svelte-check error, because its type has no index signature.
- `Chat.svelte` stays at 4675 lines. The five added lines were paid back inside `sendMessage`: the `autoScroll` check went from three lines to one, and three comments that restated the next line went.
