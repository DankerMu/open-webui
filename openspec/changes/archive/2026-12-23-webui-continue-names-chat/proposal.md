# "Continue Response" under an existing message names the chat first (#1264)

Fixture level: expanded. Risk packs: Error handling / partial outputs, Concurrency / shared state / ordering, Legacy compatibility, Documentation.

## Why

The backend answers a completion request that carries a parent message and no chat id directly: no chat row, no task. (#1260) stopped that request for every send that passes through `sendMessage`: the chat is saved first.

"Continue Response" does not pass through `sendMessage`. `continueResponse` (`src/lib/components/chat/Chat.svelte`) calls `sendMessageSocket` with the page's chat id, which can be empty. Two states, both measured on `main` (`.run/queue/1264/probe-main.log`): the button shows on the reply, and a click sends one request with a parent, the continued reply's id and no chat id; the URL stays on the new-chat page.

| State | How the page gets there                                                                                                  |
| ----- | ------------------------------------------------------------------------------------------------------------------------ |
| C-S1  | A first send fails. The Generate Message Pair shortcut adds a pair under the failed reply. Continue on the pair's reply. |
| C-S2  | A send whose save failed under the rule of (#1260): its message stays with an ended empty reply. Continue on that reply. |

## What changes

The rule of (#1260), at the continuation. A new method `continuationChatId` of the persistence owner in `src/lib/components/chat/workspace-chat-persistence.ts` gives the chat id a continuation of the current reply sends with; `continueResponse` asks it first, through the bound object, and sends nothing when it answers `null`.

- **When it saves:** the chat has no id, it is not a temporary chat, and the user message the continued reply answers has a parent. The page then saves the chat through the same save as (#1260) (the create of `persistGeneratedMessages(false)`), before the reply is marked as generating. The continuation goes out with the saved chat's id.
- **If the save gives no id** and the page is still on that chat and that reply: the page shows "Failed to create chat" and sends nothing. The reply stays as it was, so Continue can be clicked again; the next click tries the save again.
- **If the user left meanwhile** (a new chat, another chat, the temporary toggle), or the current reply is another one by then (a message sent from the composer during the save): nothing is sent for the continuation and no message shows.
- **A second click while the save is in flight** does nothing.
- **A note chat draft that has no chat:** nothing is sent, and the page shows "Failed to create chat". Only the draft's send creates its chat (`onCreateEmbeddedChat`); a continuation cannot.
- **Otherwise** (the chat has an id, the chat is temporary, or the continued reply answers a first message): the function answers the page's chat id at once, and the continuation goes out as before.

## Decisions (mine, revisable)

- **Create the chat, do not refuse**, as (#1260) decided for sends.
- **The rule is a method of the persistence owner, called by `continueResponse`.** Written inline in `Chat.svelte` it measured 4693 lines against the 4675 limit, and it could not be unit-tested. In the owner its save is injected, so the unit cases need no module mock. `sendMessage` keeps its own branch of (#1260): it owns its send (`beginSend`, `abandon`), a continuation does not.
- **The note chat draft is refused, not saved.** A draft with messages and no chat needs a failed create first; saving it from a continuation would create a chat the note panel did not create or select.
- **A new decision record**, cross-linked from the record of (#1260), which declined "Continue Response".

## Stated limits

- **The chat's title.** A chat named by this save keeps its default title, as after (#1260).
- **A continuation of a reply to a first message in a chat without an id** still goes out without a chat id. Its request has no parent, so the backend creates the chat from the request. Unchanged; one case holds it (C4).
- **A temporary chat without an id** is exempt: a temporary chat has no row by design.
- **The note chat draft's refusal has a unit case only.** The state (a pair whose create failed, a second pair, Continue on its reply, in the note panel) was found by code reading and is not driven in a browser.
- **A message sent from the composer during the save wins.** Measured (`probe3-fix.log`, C7): the composer's send waits for the same save and goes out with the chat's id; the continuation is dropped without a message. No browser case.
- **The saved row** holds the history on the page with the continued reply as it was: the save runs before the reply is marked as generating. Nothing pending is saved by this path.
- **Stop during a continuation** is not asserted: the page does not show the continued reply as generating until its first event (the mark is written without a page update). Existing behaviour, not changed.
