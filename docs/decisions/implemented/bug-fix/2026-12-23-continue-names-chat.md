---
id: 2026-12-23-continue-names-chat
title: Continue Response under an existing message names the chat first
kind: bug-fix
status: implemented
date: 2026-12-23
supersedes: none
references: 'https://github.com/DankerMu/open-webui/issues/1264; openspec/changes/archive/2026-12-23-webui-continue-names-chat; docs/decisions/implemented/bug-fix/2026-12-22-unnamed-chat-send.md'
---

# Continue Response under an existing message names the chat first

## Problem

The backend answers a completion request that has a parent and no chat id directly. It writes no chat row and starts no task. (#1260) closed that for every send through `sendMessage`. "Continue Response" goes around `sendMessage`. `continueResponse` sends with the page's chat id, which can be empty (#1264).

Two states reach it. Both were measured on `main`. A click on Continue sent one request with a parent, the continued reply's id and no chat id. The URL stayed on the new-chat page.

| State | How the page gets there                                                                                                  |
| ----- | ------------------------------------------------------------------------------------------------------------------------ |
| C-S1  | A first send fails. The Generate Message Pair shortcut adds a pair under the failed reply. Continue on the pair's reply. |
| C-S2  | A send's save fails under the rule of (#1260). Its message stays with an ended empty reply. Continue on that reply.      |

## Decision

Decided by the orchestrator under the owner's delegation. Revisable.

- **Create the chat, do not refuse**, as (#1260) decided for sends.
- **The rule is `continuationChatId`, a method of the persistence owner** (`src/lib/components/chat/workspace-chat-persistence.ts`). `continueResponse` asks it for the chat id first, through the bound object. It sends nothing when the answer is `null`.
  - When it saves: the chat has no id and is not temporary, and the user message the continued reply answers has a parent. The save is the create of `persistGeneratedMessages(false)`, as in (#1260). It runs before the reply is marked as generating. The continuation goes out with the saved chat's id.
  - If the save gives no id and the page is still on that chat and that reply: the page shows "Failed to create chat" and sends nothing. The reply stays as it was. The next click tries the save again.
  - If the user left meanwhile (New Chat, another chat, the temporary toggle), or the current reply changed: nothing is sent and no message shows.
  - Otherwise the method answers the page's chat id at once. The continuation goes out as before.
- **A second click during the save gives no second create and no second continuation.** While the create is in flight the second click does nothing. Once the page has the chat's id (the save still refreshes the chat list), a second click sends the continuation itself, and the first click then finds the reply generating and sends nothing. The in-flight mark belongs to the owner's epoch. A save left behind by New Chat does not hold a continuation in the new chat off.
- **A note chat draft without a chat is refused.** The page shows "Failed to create chat" and sends nothing. Only the draft's send creates its chat (`onCreateEmbeddedChat`).
- **A composer send during the save wins.** It changes the current reply, so the continuation is dropped without a message. The send waits for the same save and goes out with the chat's id. Measured; no browser case.
- `sendMessage` keeps its own rule of (#1260). It owns its send; a continuation does not.

Unit rows U1 to U9 in `workspace-chat-persistence.test.ts` drive the method with an injected `save`. Without the guard check U6 and U7 failed. Without the in-flight check U8 failed. Without the failure report U5 failed.

Browser cases C1 to C5 are in `e2e/unnamed-chat-send.e2e.ts`.

| Case | State and action                                               | With the change                                         |
| ---- | -------------------------------------------------------------- | ------------------------------------------------------- |
| C1   | C-S1; Continue                                                 | one create, then the continuation with the chat's id    |
| C2   | C-S2; the first three creates fail; Continue twice             | first: nothing sent, the failure message; second: as C1 |
| C3   | C-S1; the create held; Continue; New Chat; the create released | no continuation, no failure message, one create         |
| C4   | A pair in a new chat whose create failed; Continue             | no parent, no chat id, no new create, as before         |
| C5   | C-S1; the create held; Continue twice; the create released     | one create, one continuation with the chat's id         |

On unchanged code C1 failed at "it carries a chat id" and C2 at "no completion goes out". C3 and C5 failed waiting for the held create. C4 passed. With the guard check removed, C3 failed at "the failure message does not show".

## Alternatives considered

- **Refuse instead of create.** Rejected. (#1260) chose to create for sends. A refusal would leave C-S2 with no way to continue short of New Chat.
- **The rule in `sendMessageSocket`.** Rejected. `sendMessage` names the chat before it calls it, so only a continuation needs the rule. It runs after `continueResponse` marks the reply as generating. A failed save there would leave that mark.
- **The block inline in `Chat.svelte`.** Rejected. It measured 4693 lines against the 4675 limit, and it could not be unit-tested. In the owner the save is injected, so the unit rows need no module mock.

## Consequences

- **The chat's title.** A chat named by this save keeps its default title, as after (#1260).
- **A continuation of a reply to a first message** in a chat without an id still goes out without a chat id. Its request has no parent, so the backend creates the chat. Unchanged; C4 holds it.
- **A temporary chat without an id is exempt.** A temporary chat has no row by design.
- **The note chat draft's refusal has a unit row only** (U9). Its state was found by code reading and is not driven in a browser.
- **The saved row holds the history as it was on the page.** The save runs before the reply is marked as generating. Nothing pending is saved by this path.
- **Stop during a continuation is not asserted.** The page shows the continued reply as generating only from its first event. Existing behaviour, not changed.
- **The bound wiring has no unit case.** C1 to C5 run through it.
- **A save the user left still creates a row.** When the user leaves during the save, the create still answers. The backend then holds a chat with the left chat's messages, which the page does not open; it shows in the chat list after its next refresh. Before this change that path created no row. Case C3 runs through it.
- **Two exits are silent, by code reading.** Both share the save of (#1260). A workspace save is pending when Continue is clicked, and the update that follows it fails: the click ends with an unhandled rejection. Or the chat list refresh fails after the page took the chat's id: the save reports no id, the guard does not hold, and nothing shows. In both the chat is named and the next click works.
- **A create that never answers** keeps every further Continue in that chat silent until New Chat. Sends wait the same way on a pending save.
- **Regenerate during the save**, by code reading: the regeneration goes out with the chat's id and the continuation is dropped, as with a composer send. No case.
- Accepted entry 9 of `2026-12-21-stop-before-answer.md` is closed by (#1264). The record of (#1260) links here where it declined Continue.
