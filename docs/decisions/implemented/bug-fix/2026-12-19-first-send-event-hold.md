---
id: 2026-12-19-first-send-event-hold
title: Hold a new chat's early socket events until its first send adopts the chat id
kind: bug-fix
status: implemented
date: 2026-12-19
supersedes: none
references: 'https://github.com/DankerMu/open-webui/issues/1132; https://github.com/DankerMu/open-webui/pull/1208; openspec/changes/archive/2026-12-19-webui-first-send-events'
---

# Hold a new chat's early socket events until its first send adopts the chat id

## Problem

On a new chat's first send, the page has no chat id. It adopts the server's id only when the HTTP answer of `POST /api/chat/completions` arrives. The backend's background task starts streaming at once over the socket, and `chatEventHandler` in `Chat.svelte` drops every event whose `chat_id` is not `$chatId`. So reasoning, tool rows and the running image card of a first reply were lost whenever they reached the page before the HTTP answer. That was the `ocu-image-placeholder` browser flake in CI (#1132), and it is what an employee on a slow link sees: a new chat's first reply skips its streamed progress.

## Decision

`createWorkspaceChatPersistence` (`src/lib/components/chat/workspace-chat-persistence.ts`) holds and replays those events. It owns the first send's epoch already.

- `holdFirstSendEvent(event, cb)` keeps an event that has a `chat_id` while a first send of the current epoch is pending and the page has no chat id. `Chat.svelte` calls it in `chatEventHandler` right after the workspace hint check.
- `releaseFirstSendEvents(id, handle)` takes and empties the buffer, then hands the adopted chat's events to `handle` synchronously and in arrival order, and drops the rest. `Chat.svelte` calls it right after `await chatId.set(res.chat_id)`, which comes after `onToolCallResolved` and the queue move. No live event can slip in between adoption and the replay.
- The buffer is bounded by `FIRST_SEND_EVENT_LIMIT = 5000`. On overflow the whole buffer is dropped and nothing more is held for that send, which is exactly the behaviour before holding existed.
- `retire()` discards the buffer and the overflow flag unconditionally. `finishSend(candidate)` discards them only for its own epoch, so an old send's `finally` cannot clear a newer send's buffer.
- Every event with a `chat_id` is held, not only those whose `message_id` is in `history`. A `chat:reload`, for example, names a message the server inserted that the page does not have yet.

## Alternatives considered

- **Create the chat before streaming and send its id first** — it changes the completion API's contract and the backend's first-send path, which other callers share. The hold is local to the page.
- **Accept any event while a first send is pending** — events of other chats in the user's room (other tabs) would render in the new chat.
- **Filter held events by known `message_id`** — it would still drop events the chat needs that name server-side messages, such as `chat:reload`.
- **Fix the test only (wait longer, or remove the card assertion)** — the loss is real for users on slow links. The test now reproduces it deterministically by delaying the HTTP answer by 1.5 s.

## Consequences

- Replayed handlers each `await tick()` first and then continue in order. A handler that awaits again, such as `chat:active` → `loadChat`, lets the next replayed events run during that await. Live events arriving in one tick already behave this way, but a replay batches them. Only the module-level test covers "updates during the replay come after the held ones".
- If another path sets the chat id before the answer, the send is not adopted and the buffer is dropped at `finishSend`, as before.
- `Chat.svelte` stayed at 4679 lines: the two added calls were paid back by writing the `chat:list` return on one line.
