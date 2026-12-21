# Proposal

## Why

(#1236): In a new chat on `/`, `$chatId` stays `''` until the first answer is adopted. Two send paths in `src/lib/components/chat/Chat.svelte` do not wait for that answer:

- **"Send now"** on a queued message: `sendQueuedMessageNow`, `:2527-2541`.
- **The send with the message queue turned off:** the `else` branch of `submitHandler`, `:3191-3195`.

Both call `stopResponse`, which has nothing to stop by chat id before the answer, and then send at once. The second message goes out with `chat_id` undefined and with `parent_id` pointing at the first send's unfinished reply. The real backend (`backend/open_webui/main.py:1114`) does not treat that as a new chat. It takes the legacy direct branch: no chat row, no task, no socket events. The page cannot adopt the answer, so the second message's reply is lost.

#1229 (PR #1237) added `earlyStop.busy` and the early-Stop hold, but neither path reads them. Both are inherited from upstream.

## What Changes

- The shared predicate is **"no chat id yet, and a send of this chat is unanswered"**: `earlyStop.unnamed($chatId, history)`.
  - `unnamed(chatId, { messages })` is a new predicate in `early-stop.ts`. It is true when `chatId` is empty and a pending id is in `messages`. Pending ids are marked before the setup wait and consumed on every exit of `sendMessage`. Stops are a subset of pending, so it also covers `held`. Moving the `!$chatId` check into the predicate is what keeps both call sites within Prettier's line width.
  - A plain `!$chatId` is too wide. It would strand a file-blocked queue item in an idle new chat, and it would block recovery after a failed embedded create (`design.md`).
- A message queued under `''` already follows the first send into the adopted id (`moveRequestQueue`, `:3705`).
- `sendQueuedMessageNow` returns at once while the predicate holds and leaves the item in the queue. The user can press "send now" again after adoption, and the reply's end or a Stop also moves the queue on.
- The no-queue branch of `submitHandler` enqueues while the predicate holds, through the same branch as the queue setting.
- After adoption both paths behave as today: stop, then send at once.
- `Chat.svelte` is at exactly 4673 lines, the ratchet, so the net change must be 0.
  - Only two lines change. The #1236 note goes into the existing comment at `:3175-3177`.
  - `:3181` becomes `if (($settings?.enableMessageQueue ?? true) || earlyStop.unnamed($chatId, history)) {`, which is 91 characters.
  - The send-now guard goes into `:2528` as `const queue = earlyStop.unnamed($chatId, history) ? [] : ($chatRequestQueues[$chatId] ?? []);`, which is 97 characters. With an empty queue the item is not found, so the function returns.
  - Check both lines with `npx prettier --check`.
  - Do not delete unrelated code to make room.
- A user who turned the queue off now sees the queued UI before adoption, and S1 is no longer interrupted. On `main` after #1229, S1 was stopped early instead. This change is visible to users and is stated in the PR.

## Capabilities

Modified: `chat-new-chat-first-send`, which adds a requirement.

## Out of scope

- An Edit-then-Send of a user message during the window (#1239).
- Empty-id writes from reply actions (#1238).
- Backend handling of `parent_id` without `chat_id`.
- A first send that failed, where `$chatId` stays `''` and the queue is not moved. That is a separate pre-existing case.

## Impact

- Issue type: bugfix
- Upstream suggested level: absent (size S).
- Fixture level: expanded. Both concurrency and legacy compatibility are selected. Seats: `correctness`, `test-evidence+spec-compliance`, `invariant-state`. `design.md` lists every state in which `$chatId` is `''`.
- Blast radius: two conditions in `Chat.svelte`, one predicate in `early-stop.ts` with its unit test, and e2e cases in `e2e/stop-before-answer.e2e.ts`. That file is at 391 lines, and its completion stub already mirrors `main.py:1114`.
- Risk packs: Concurrency / ordering, and Legacy compatibility (the post-adoption behaviour). Reasons are in `tasks.md`.
- Must preserve:
  - #1229 cases A–A9, B and B2, the whole `stop-before-answer.e2e.ts`.
  - After adoption, "send now" and the no-queue send stop, then send at once.
  - A temporary chat's setup wait also has `$chatId === ''`, so its second message queues there too. That is harmless: the queue moves to the temporary id (`:3344`).
- Acceptance criterion 3, "both turns are in it after a reload", is not verifiable here. `createChat` writes a fixed history and the completion is stubbed, so no real turn is ever stored. It is replaced by three checks:
  - `fx.created` has length 1;
  - no completion after the first lacks `chat_id`;
  - S2's `chat_id` equals `fx.created[0]`.
- Evidence floor:
  - The new cases are red on `main` for the stated reason: a completion without `chat_id` goes out before the first answer.
  - They are green with the fix, the whole file is green, and they also pass with `--repeat-each=5`.
  - `make test-frontend`, `make typecheck`, `make lint-scoped` and `make fmt-check` pass.
  - `make verify-ui SHARD=i/3`, for the shard found with `--list --shard`, passes.
