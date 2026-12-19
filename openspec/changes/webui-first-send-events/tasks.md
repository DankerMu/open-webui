## 1. A new chat's first send keeps the events that arrive before its id (#1132)

Facts found before the work (2026-12-19), which the tasks below rest on.

- **The event path.**
  - `chatEventHandler(event, cb)` (`src/lib/components/chat/Chat.svelte:1222-1226`) first offers the event to `workspaceReconciliation.acceptHint` (workspace hints, for any chat), then handles it only if `event.chat_id === $chatId`.
  - It is registered on `$socket` `'events'` at mount (`:1566`) and removed at destroy (`:1661`).
  - A held event's `message_id` belongs to the response message the page created before sending, so `history.messages[event.message_id]` exists when it is replayed.
- **The adoption.** After the HTTP answer, the send calls `onToolCallResolved(res)`, then adopts `res.chat_id` with `await chatId.set(res.chat_id)` when `$chatId === _chatId` and `canAdopt()` holds (`:3687-3707`).
- **The first-send state.** `createWorkspaceChatPersistence` (`src/lib/components/chat/workspace-chat-persistence.ts:117-311`):
  - `startSend` sets `firstSendEpoch = epoch` for a first send (no chat id, not temporary, not embedded; `:187-193`);
  - `finishSend(candidate)` clears it (`:211-216`) and runs in the send's `finally` (`Chat.svelte:3402-3406`), after the adoption;
  - `retire()` bumps `epoch` and clears it (`:126-131`); it is called from `navigateHandler`, on destroy and from `initNewChat`.
- **The tests.** `workspace-chat-persistence.test.ts` (355 lines) drives the module directly with the `chatId` and `temporaryChatEnabled` stores.
- **The CI-only flake, made deterministic.** In `e2e/ocu-image-placeholder.e2e.ts`, delaying the HTTP answer of `POST /api/chat/completions` by 1.5 s (a `page.route` that `route.fetch()`es, waits, then `route.fulfill({ response })`) fails `:146` and `:221` at `expectRunningCard` every time.
- **Size.** `Chat.svelte` 4679 lines, may not grow; if (#1204) merges first it is still 4679 (a move).

- [x] 1.1 **Unit tests first, shown red** (`workspace-chat-persistence.test.ts`):
  - during a pending first send with `chatId` empty, `holdFirstSendEvent` keeps events that carry a `chat_id` and returns `true`; `releaseFirstSendEvents('server-id', handle)` calls `handle` with exactly the events of `server-id`, in arrival order, each with its `cb`, and drops the others;
  - the release is synchronous: with a `handle` that returns a promise that never resolves, every event has been handed over, in order, before `release` returns; a re-entrant or second `release` hands over nothing;
  - nothing is held (returns `false`) when no first send is pending, when `chatId` is set, or for an event without `chat_id`;
  - overflow: past `FIRST_SEND_EVENT_LIMIT` the buffer is dropped, the overflowing call returns `false`, later events of that send return `false`, and a release hands over nothing; after `retire()` or `finishSend(candidate)`, the next first send holds again;
  - `retire` discards held events; `finishSend` of the current first send discards them;
  - an old send's `finishSend` keeps a newer send's buffer: A pending, `retire`, B starts and holds one event, `finishSend(A.epoch)`, then B's release still hands its event over.
  - Red because the functions do not exist; the red run goes to `.run/queue/1132/red-unit.log`.
- [x] 1.2 **A browser case, shown red.** In `e2e/ocu-image-placeholder.e2e.ts`, a case that delays the completion's HTTP answer by 1.5 s as above, then makes the same assertions as the `:146` case through `expectRunningCard` and `expectImageReplacesCard` (running card: 16:9, label, counting seconds, wave; then the image replaces it). It passes its own screenshot names, not `:146`'s (`:149-160`). Reuse the spec's helpers; do not copy a test body. Red before the change (`make verify-ui-ocu-repeat SPEC=ocu-image-placeholder.e2e.ts REPEAT=3 GREP="<its title>"`), log to `.run/queue/1132/red-e2e.log`. Update the comment at `:168`; keep the DOM sampler at `:170` and say why in its comment.
- [x] 1.3 **The module.** Add `holdFirstSendEvent` and `releaseFirstSendEvents` to `createWorkspaceChatPersistence` as `proposal.md` describes: `FIRST_SEND_EVENT_LIMIT = 5000` with a comment naming the failure mode it bounds and what overflow does; the release takes and empties the buffer, then hands over synchronously and returns `void`; `retire` discards unconditionally; `finishSend(candidate)` discards only inside its `firstSendEpoch === candidate` branch. The overflow flag is cleared together with the buffer in both places.
- [x] 1.4 **`Chat.svelte`.** In `chatEventHandler`, after the `acceptHint` line, `if (workspaceChat.holdFirstSendEvent(event, cb)) return;`. In the adoption block, right after `await chatId.set(res.chat_id)`, which is after `onToolCallResolved(res)` and the queue move, `workspaceChat.releaseFirstSendEvents(res.chat_id, chatEventHandler);`. Pay the two lines back by writing `if (type === 'chat:list') return;` (`:1233-1235`) on one line. `wc -l src/lib/components/chat/Chat.svelte` must show the count at branch start or less.
- [x] 1.5 **Evidence.** `make verify-ui-ocu-repeat SPEC=ocu-image-placeholder.e2e.ts REPEAT=10` passes after the change.

Verify with:

- `npx vitest run src/lib/components/chat/workspace-chat-persistence.test.ts` and `make test-frontend`;
- the repeat runs above, and `make verify-ui-ocu`;
- `make typecheck` (no higher than 7600), `make lint-scoped`, `make coverage-gate PART=frontend`, `make fmt-check`, `make anti-drift`;
- `make verify-ui`;
- `wc -l src/lib/components/chat/Chat.svelte`, at or under the count at branch start (`lint-scoped` only bounds it at 4688).

Must preserve: see `proposal.md`. Estimated diff: about 160 lines.

Minimal mergeable slice: atomic.
