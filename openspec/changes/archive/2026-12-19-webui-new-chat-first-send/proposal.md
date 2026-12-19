## Why

A new chat's first message can vanish right after it is sent (#1204). The page shows the message for a moment, then falls back to an empty new chat, and never adopts the server's chat id. Locally, under load, the two `e2e/reasoning-effort.e2e.ts` cases that start a new chat failed 20 times in 420 runs.

**The cause**, confirmed with temporary console logging (see the root-cause comment on (#1204)):

1. `initNewChat` (`src/lib/components/chat/Chat.svelte:2026-2190`) calls `workspaceChat.retire()` first.
2. It then awaits `restoreChatInput(...)` and `resetInput()` (`:2165-2166`). On a fresh load the network wait is in `restoreChatInput`: when sessionStorage holds a `chat-input` draft, it awaits `handleToolApprovalModeChange` → `updateUserSettings` (`:786-788`, `:467`, `POST /api/v1/users/user/settings/update`). `toolApprovalMode` is always set (`:448-451`). `resetInput`'s `setDefaults` usually returns at once: its re-entry lock (`:1022-1025`) was already taken by the reactive `onSelectedModelIdsChange` call (`:751-757`) that `initNewChat`'s own model selection triggers.
   - The draft key is written 500 ms after the composer mounts (`MessageInput.svelte:250`, `Chat.svelte:4032-4042`, `:4473-4476`) and survives a `page.goto`. So the window opens only when an earlier page of the same tab stayed long enough, which fits the low failure rate.
3. Only after those awaits does it reset the chat state (`:2168-2176`): `history = { messages: {}, currentId: null }`, `chatFiles`, `chatVariables`, `taskIds` and `chatTasks`.
4. The composer works during those requests. A message sent in that window is written into `history` and then wiped by the late reset.
5. Because `history` was replaced, the send's `canAdopt()` fails (`workspace-chat-persistence.ts:203`), so the page also drops the server id.

In the logged failure, `initNewChat` entered at −487 ms, the send wrote two messages at +1 ms, and `history` went back to empty at +261 ms with no second `initNewChat`.

The order is inherited from upstream v0.11.3 (`2a960a5` resets `history` after `await resetInput()` too). Real users hit it when they send right after opening a new chat on a slow network.

## What Changes

- In `initNewChat`, the reset of `history`, `chatFiles`, `chatVariables`, `taskIds` and `chatTasks` moves to directly after `workspaceChat.retire()` / `workspaceReconciliation.retire()`, before the first `await`. The block moves; it is not duplicated.
- **Unchanged:**
  - everything else `initNewChat` does, in its order: models, params, `chatId`, the input restore and `resetInput`, the URL handling and the `youtube` / `load-url` / `web-search` parameters;
  - `initEmbeddedDraft`, which has its own reset;
  - the first-send event handling, which is (#1132).

## Triage

- **Test choice.** The issue asks for a unit test of the adoption. `Chat.svelte` has no unit tests, and the defect is the order of one function's awaits inside the component, so a unit test of `workspace-chat-persistence.ts` cannot reach it. A browser case that holds the awaited request makes the window deterministic instead, and the repeat runs measure the flake before and after.

- **Issue type**: product race, inherited (webui frontend).
- **Fixture level**: compact. One block moves inside one function; one new browser case. One reviewer seat.
- **Selected risk packs**: legacy compatibility (opening a new chat still starts from an empty chat).
- **Must preserve**:
  - a new chat opened from a chat, from the sidebar or by URL still shows no messages and no files;
  - `Chat.svelte` stays at 4679 lines or fewer;
  - no duplicated reset block.

## Impact

- `src/lib/components/chat/Chat.svelte`: `initNewChat`.
- One new browser case (see `tasks.md`).
- A new capability, `chat-new-chat-first-send`.
