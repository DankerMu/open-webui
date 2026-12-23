# A send under an existing message names the chat first (#1260)

Fixture level: expanded. Risk packs: Error handling / partial outputs, Concurrency / shared state / ordering, Legacy compatibility, Documentation.

## Why

The backend answers a completion request that carries a parent message and no chat id directly: no chat row, no task (`backend/open_webui/main.py:1114`, `is_new_chat` needs a null parent). The user sees an answer that is gone after a reload.

The page can reach that request in a chat that holds messages and has no id. Four states, all measured (`.run/queue/1260/probe-main.log`, `probe2-main.log`): in each, a message sent from the composer went out as one request with a parent and no chat id, and the URL stayed on the new-chat page.

| State | How the page gets there                                                                                                                                                                                                                                      |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| S1    | A first send fails. The Generate Message Pair shortcut adds a pair under the failed reply. The current reply is the pair's, so the composer does not refuse.                                                                                                 |
| S2    | A temporary chat's first message waits for the page's setup. The temporary toggle is turned off during the wait. The send is abandoned; its message and an ended empty reply stay.                                                                           |
| S3    | The Generate Message Pair shortcut in an empty new chat whose create request fails. The pair stays on the page; nothing shows an error.                                                                                                                      |
| S4    | A send to several models is stopped before its answer, and the answer is an error body. Only the first column gets the error; the current column is the last one, ended and empty. Found in the review of (#1258); measured on its code (`probe2-main.log`). |

S1–S3 are accepted limit 9 of (#1252).

## What changes

One rule in `sendMessage` (`src/lib/components/chat/Chat.svelte`), where a send gives its chat an id:

- **When:** the chat has no id after the setup wait, it is not a note chat draft and not a temporary chat (both name themselves there), and the user message of the send has a parent.
- **Then:** the page first saves the chat through the existing save of generated messages (`boundWorkspaceChat.persistGeneratedMessages(false)`, the path a generated pair uses in an empty new chat). The send then goes out with the saved chat's id, as in any saved chat.
- **If the save gives no id** and the send still owns the page: the page shows "Failed to create chat" (an existing message) and abandons the send like any abandoned send: no request, the reply ends empty. The next send tries the save again.
- **If the user left meanwhile:** the send is abandoned without a message, as today.

A first message (its user message has no parent) is untouched: the backend names its chat.

## Decisions (mine, revisable)

- **Create the chat, do not refuse.** The issue left both open. A refusal leaves S2, S3 and S4 with no way to send short of New Chat. The save path exists and a later message already follows a generated pair into the chat that path names (case Q12).
- **The rule sits in `sendMessage`**, not in its callers. Every send passes through it: `submitPrompt` (the composer, "Send now", the queue's advance), `submitMessage` (a follow-up click), `regenerateResponse`, and `editMessage` in `Messages.svelte` (Edit then Send).
- **`orphan` and `failed` stay.** The refusals come before the send and are unchanged: the composer refuses while the current reply is a failed one, and the queue and "Send now" refuse while a chat without an id holds a failed reply. Regenerate is the exit there. The rule applies only to a message the page does send.
- **"Continue Response" is declined** and tracked as (#1264). It partly declines the issue's second criterion in S1: a continuation of the pair's reply still goes out with a parent and no chat id. The reason: `continueResponse` goes around `sendMessage` and has no send ownership, so naming the chat there needs its own handling of leaving and its own cases.

## Stated limits

- **"Continue Response"** does not pass through `sendMessage` (`continueResponse` calls the request function directly). It still sends with a parent and no chat id in two states: on the pair's reply in S1, and on the empty reply a failed save leaves. In S2, S3 and S4 the continued reply answers a first message, whose request carries no parent. By code reading; not probed, not changed; tracked as (#1264).
- **The chat's title.** A chat named by this save keeps its default title: the title task runs only for a send that has no chat id. The same holds today for a chat named by a generated pair. By code reading.
- **Browser cases use the composer.** "Send now", the queue's advance, a follow-up click, Regenerate and Edit then Send reach the rule by code reading only.
- **S1's saved chat holds the failed first reply.** It is a saved chat with a failed reply above the pair, like any other.
- **A save that fails leaves the message on the page** with an ended empty reply. Its text is not put back into the composer. The same holds for messages the queue's advance sent: they are not put back into the queue.
- **In S1 queued messages go out after the composer's message.** The queue and "Send now" refuse until a send names the chat; the composer's message names it, and the queue follows into the chat.
- **A narrow window, by code reading:** between the save setting the chat id and the request going out, "Send now" sees a chat that is neither unnamed nor held. It can then stop the reply that is not sent yet and send its own message, and the first request's answer can cancel that message's task (the class of (#1239)). Not probed, not changed.
