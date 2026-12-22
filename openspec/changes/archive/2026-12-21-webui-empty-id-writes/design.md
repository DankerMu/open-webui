# Design

## Context

There are five reply actions, and each reaches the chat row through its own call site. Hiding the actions while `!chatId` would not stop other entry points, such as the Overview panel. It would also add UI state that the issue calls a complement, not the guard.

## Decision

Each write is guarded at the point where it is made, with the same condition: the chat id is non-empty.

- `saveChatHandler` already checks that the ids match, so adding `_chatId &&` there covers all three of its callers:
  - `showMessage`;
  - `mergeResponses`;
  - `saveExisting` (`Chat.svelte:3973`, then `workspace-chat-persistence.ts:402`). `createMessagePair` reaches it through `persistGeneratedMessages`. With `''` it gave a 405; now it skips the write.
- Sibling surfaces share the same guards. `UserMessage`'s Delete goes through the same `deleteMessage`. `RateComment` goes through `feedbackHandler(null, details)`.
- `Messages.svelte` gets one helper. That gives a single rule for the two writes in that file.
- `ResponseMessage.svelte` reads the chat only to build the feedback snapshot. Without an id there is no chat to snapshot, so no feedback is sent.

Alternatives considered:

- An API-layer guard in `src/lib/apis/chats`. Rejected: it would silently swallow empty ids from any caller, which hides bugs. The repo rule is that a misconfiguration fails loud.
- Deferring the writes. Rejected for scope; see the proposal.

## States

| State                                 | `$chatId` / `chatId`                        | With the fix                                               |
| ------------------------------------- | ------------------------------------------- | ---------------------------------------------------------- |
| New chat, early-Stopped, not answered | `''`                                        | Every listed action stays local and sends no chat request. |
| New chat, first send failed           | `''`                                        | Same as the row above.                                     |
| New chat after adoption               | set                                         | The actions write to `/api/v1/chats/{id}`, as on `main`.   |
| Saved chat                            | set                                         | Unchanged.                                                 |
| Temporary chat                        | `local:…`, with `$temporaryChatEnabled` set | Unchanged: the existing temporary checks skip the writes.  |

## Risks

- Adoption does not carry the local effects to the server. The post-adoption save writes only `params` (`Chat.svelte:3716-3720`), and the server merges history by message id, never inferring deletes (`models/chats.py` `merge_history`).
  - A copy, a rating annotation, a branch switch, a merge or an action output made before adoption reaches the chat row only with the next full-history write after adoption.
  - A delete made before adoption never reaches it. A later Delete replaces the page's history with the server's (`Messages.svelte:502-503`). The deleted reply then reappears, and unsynced local copies and ratings disappear.
  - On `main` the same writes failed with a 405, so the server state is unchanged. This is review-only.
- A rating made before adoption is not sent as feedback, and the RateComment panel does not open. The thumbs show locally.
- Covered by code reading only: `UserMessage` Delete, `RateComment`, temporary chats, `saveExisting` with `''`, which now resolves without a write, and the `feedbackLoading` reset after a failed `getChatById`.
