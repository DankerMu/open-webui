## Why

`e2e/ocu-image-placeholder.e2e.ts` fails in CI now and then: the "正在创建图像" card never shows while the 8 s image call runs (#1132). It failed twice in a row on PR #1206, at `:216` and then at `:164`. The root cause is in the product, not the spec (see the root-cause comment on (#1132)):

1. On a new chat's first send `$chatId` is empty. The page adopts the server's id only when the HTTP answer of `POST /api/chat/completions` arrives (`src/lib/components/chat/Chat.svelte:3687-3712`).
2. The backend's background task starts streaming at once and emits socket events for the new chat. In this case they are the reasoning block and the `generate_image` call.
3. `chatEventHandler` handles only `event.chat_id === $chatId` (`:1222-1226`). Events that reach the page before the HTTP answer are dropped.
4. Nothing new arrives while the tool runs, so the running card never appears. The events after the tool arrive after adoption and render the final message at once.

**Evidence**:

- CI DOM samples (`:164`, run 50482147360 attempt 2). From 273 ms to 8295 ms after the send (31 samples): the Stop button shows, with 0 reasoning blocks, 0 tool rows, 0 groups and 0 cards. From 8558 ms the group and the image appear together.
- Locally, delaying the HTTP answer of the completion by 1.5 s (a temporary `page.route` in the spec's `send`) failed `:146` and `:221` the same way, every time. Without the delay, 200 local runs, 100 of them under extra load, all passed.

The same loss hits employees: on a slow link, a new chat's first reply can skip its streamed progress (reasoning, tool rows, "正在创建图像") and show only the end.

**Owner decision (2026-12-19)**: fix (#1132) before merging PR #1206.

## What Changes

- `createWorkspaceChatPersistence` (`src/lib/components/chat/workspace-chat-persistence.ts`), which already owns the first send's epoch, gains two functions:
  - `holdFirstSendEvent(event, cb)`: while a first send is pending (`firstSendEpoch === epoch`) and the page has no chat id, it keeps a socket event that carries a `chat_id` and returns `true`. Otherwise it returns `false`, and the event is handled as today.
    - The buffer has a named bound, `FIRST_SEND_EVENT_LIMIT = 5000`. Events go to the user's room (`socket/main.py:1072`), so other tabs' streams and per-token deltas (`CHAT_RESPONSE_STREAM_DELTA_CHUNK_SIZE='1'`, `env.py:1049`) share it. The wait for the HTTP answer lasts seconds, so 5000 leaves a wide margin.
    - On overflow the whole buffer is dropped and nothing more is held for that send. The degraded behaviour is then exactly today's, with no gap in the middle of a stream.
    - It holds every event with a `chat_id`, not only those whose `message_id` is in `history`. A `chat:reload` names a message the server inserted (`subagents.py:232-238`, `timers.py:366`), which the page does not have yet, and `chatEventHandler` handles it without `history`.
  - `releaseFirstSendEvents(chatId, handle)`: on adoption, it takes the whole buffer and empties it. It then calls `handle(event, cb)` **synchronously** for each event whose `chat_id` is the adopted id, in arrival order, without awaiting, and returns `void`. Socket messages are macrotasks, so none can slip in between `hold`, `chatId.set` and the release. Live events that arrive later are handled after every replayed one. The other events are discarded.
  - `retire()` discards the buffer unconditionally. `finishSend(candidate)` discards it only inside its existing `firstSendEpoch === candidate` branch. An old send's `finally` therefore cannot clear the buffer of a newer first send.
- `Chat.svelte`:
  - `chatEventHandler` holds an event, after the workspace-hint check, instead of dropping it;
  - the adoption block releases right after `chatId.set(res.chat_id)`. That is after `onToolCallResolved(res)` (`:3686`) and the request-queue move (`:3700-3706`), so a replayed `chat:active` can clear `taskIds` and a replayed `done` reaches `chatCompletedHandler` and `processNextInQueue` (`:2846-2890`);
  - `Chat.svelte` does not grow. The two added lines are paid back inside `chatEventHandler`, by writing `if (type === 'chat:list') { return; }` (`:1233-1235`) on one line, with no change in behaviour.
- **Unchanged:**
  - events for the active chat, and every event once a chat id is set;
  - workspace hints, which are still accepted for any chat first;
  - a send that is not a first send;
  - events of other chats, which are still not rendered: they are discarded at release instead of at arrival;
  - the layout's own handler (`src/routes/+layout.svelte`), including its "other chat" notification when the new chat finishes during the wait. That is existing behaviour and out of scope;
  - a discarded event that carries a `cb` gets no ack, as today, and the backend waits until `WEBSOCKET_EVENT_CALLER_TIMEOUT` (`socket/main.py:1192`). A replayed one has its `cb` called exactly once.

## Triage

- **Issue type**: product race, inherited (webui frontend), surfacing as a CI flake.
- **Fixture level**: standard. A shared first-send module and `Chat.svelte`'s event path. Two reviewer seats.
- **Selected risk packs**:
  - legacy compatibility: no event is handled twice or out of order, and events of other chats are never rendered;
  - concurrency: retire and finish during a pending send.
- **Must preserve**:
  - every `ocu-image-placeholder` assertion as it is: 16:9, label, counting seconds, wave, the group open and closed, and the image replacing the card;
  - `Chat.svelte` stays at 4679 lines or fewer (or at its count after (#1204), if that merges first);
  - the persistence module's existing tests;
  - `Chat.svelte` checked with `wc -l`: `lint-scoped` only bounds it at 4688 (`scripts/lint-scoped.sh:101-102`), so the gate would not catch growth.

## Impact

- `src/lib/components/chat/workspace-chat-persistence.ts` and its test.
- `src/lib/components/chat/Chat.svelte`: `chatEventHandler` and the adoption block.
- `e2e/ocu-image-placeholder.e2e.ts`: a delayed-answer case.
- Capability `chat-new-chat-first-send` gains a requirement. If (#1204)'s change is archived first, this one adds to it; if this one is archived first, it creates the capability.
- `e2e/ocu-image-placeholder.e2e.ts:168`: the comment "Unsolved flake (#1132)" is updated. The DOM sampler (#1190) on `:170` stays, as evidence for any later failure, and its comment says so.
