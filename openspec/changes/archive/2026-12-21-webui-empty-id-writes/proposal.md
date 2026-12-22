# Proposal

## Why

(#1238) In a new chat `$chatId` is `''` until the first answer is adopted. If the first send fails, it stays `''`. Reply actions are gated on the reply being done. Since #1229 an early Stop makes the reply done before the answer, and an error reply is done on `main` too. Several of these actions still read or write the chat row with an empty id, which gives `POST /api/v1/chats/` (405) or `/api/v1/chats//…` and console or toast errors:

| Action              | Path                                                                               | Empty-id request                                                                              |
| ------------------- | ---------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| Overview node click | `ChatControls.svelte` → `showMessage` → `saveChatHandler('')` (`Chat.svelte:3976`) | `POST /api/v1/chats/`                                                                         |
| Merge Responses     | `mergeResponses` (`:3912`) → `saveChatHandler`                                     | `POST /api/v1/chats/`. The merge became reachable with #1237's `markRepliesDone`.             |
| Response action     | `chatActionHandler` (`:2572`, write at `:2609-2611`)                               | `updateChatById('')`                                                                          |
| Delete              | `Messages.svelte` `deleteMessage` (`:497-498`)                                     | `deleteChatMessageById(token, '', id)`                                                        |
| Rating              | `ResponseMessage.svelte` `feedbackHandler` (`:466`)                                | `getChatById('')`, which is `GET /api/v1/chats/`, the chat list, put into a feedback snapshot |

PR #1237 already guards `updateChat` in `Messages.svelte`, which covers the edit save and Save As Copy.

## What Changes

The rule is that a chat-row read or write needs a chat id. It is checked at each write boundary, not hidden behind UI gating.

- `Chat.svelte` `saveChatHandler`: `if (_chatId && $chatId == _chatId && !$temporaryChatEnabled)`. This covers `showMessage` and `mergeResponses`.
- `Chat.svelte` `chatActionHandler`: the chat write runs only when `_chatId && $chatId == _chatId`. The action request itself is unchanged.
- `Messages.svelte`: one helper `persisted = () => !$temporaryChatEnabled && !!chatId`. Both `updateChat` (replacing its inline check) and `deleteMessage` use it. A delete without an id stays local.
- `ResponseMessage.svelte` `feedbackHandler`: without `chatId` it saves the local rating (`saveMessage`) and returns before `feedbackLoading` is set, so it skips the chat read, the feedback write and `generateTags`. The file is 1612 lines, over the 800 limit, and must not grow. The net-zero shape is given in `tasks.md` 2.1. The existing `if (!chat) { return; }` (`:469-471`) folds into one line that also resets `feedbackLoading`.
- `Chat.svelte` stays at 4673 lines or fewer. Every change there is a condition on an existing line.

## Capabilities

`chat-new-chat-first-send`: one requirement added.

## Out of scope

- Deferring and replaying the skipped writes after adoption. That needs a write queue (see the issue's Alternative). The local effect stays on the page. Whether a later full save, such as the answer's own save after adoption, carries it into the chat is not guaranteed and is not tested.
- The action request's own `chat_id: ''`.
- Temporary and embedded chats, whose id is set before the request.
- #1243, #1245.

## Impact

- Issue type: bugfix
- Fixture level: expanded, because the Legacy compatibility pack is selected (the post-adoption writes must stay). Seats: `correctness`, `test-evidence+spec-compliance`, `invariant-state`.
- Blast radius: conditions in `Chat.svelte` (2), `Messages.svelte` (a helper and 2 uses) and `ResponseMessage.svelte` (1 guard), plus e2e cases.
- Risk packs:
  - Error handling / partial outputs: skipped writes leave local-only state.
  - Legacy compatibility: post-adoption writes and temporary chats.
  - Documentation (light).
- Must preserve:
  - After adoption and in saved chats, every action writes to `/api/v1/chats/{id}`.
  - Temporary chats keep skipping writes.
  - The whole `stop-before-answer.e2e.ts`.
- Evidence floor:
  - New cases are red on `main` because an empty-id request goes out, and green with the fix, also under `--repeat-each=5`.
  - The post-adoption case is green on both.
  - `make test-frontend`, `make typecheck`, `make lint-scoped`, `make fmt-check` and `make anti-drift` pass. anti-drift is at 2.97% against 3%, so watch the margin.
  - `make verify-ui SHARD=i/3` for the new spec's shard and `make verify-ui-ocu` pass.
