## Why

Since (#1157), `POST /api/v1/chats/{id}` answers a JSON 404 when the chat is deleted between the ownership check and the update (`backend/open_webui/routers/chats.py:1366-1367`). When that 404 hits one of the client's automatic chat saves, the client treats it as an error (#1179):

- `updateChatById` (`src/lib/apis/chats/index.ts:1270-1310`) always calls `console.error(err)` and rethrows the detail.
- `saveChatHandler` (`src/lib/components/chat/Chat.svelte:3980-3992`) does not catch. One of its callers, `showMessage` (`:1159-1160`), does not await it, so there the rethrow becomes an unhandled rejection. Its other callers await it, and one of them (`:3959`) sits inside a `try` that logs the error.
- `saveControls` (`:3994-4007`) catches, but logs `[controls autosave]` as an error.

**Scope.**

- The e2e flake that (#1179) also describes was fixed by (#1183), merged 2026-12-14: specs close the page before deleting its chat (`e2e/ocu-skill-fixtures.ts:35-43`).
- An in-flight save to a deleted chat is mostly answered 401 at the ownership check (that file's comment, `:37`). A 401 still logs and throws, and this change keeps it so. Only the narrow window where the chat disappears after the ownership check answers 404.
- The browser's own "Failed to load resource" line for a 404 cannot be silenced by client code.

**Owner decision (2026-12-18)**: make the narrow client fix, so that the automatic saves tolerate a 404 quietly.

The question to the owner named three saves: the history save, a save "after a completed reply" and the controls autosave. Fixture review found that the second (`Chat.svelte:2618-2627`) is the save after a message action, which the user triggers from an action button (`chatActionHandler`, `Messages.svelte:440-441`). The completed-reply handler (`:2573-2579`) saves nothing. So that save stays unchanged, as a user-initiated update, which narrows the decision rather than widening it.

## What Changes

- **One update implementation, moved out of the oversized module.**
  - The fetch of `updateChatById` moves out of `src/lib/apis/chats/index.ts` (1707 lines, over the 800-line ratchet) into a new module, `src/lib/apis/chats/update.ts`. It moves rather than being copied.
  - `index.ts` re-exports `updateChatById` under the same name, so no import changes.
  - `getErrorDetail`, which `index.ts` uses about 32 more times, moves with it, typed `unknown` instead of `any`. `index.ts` imports it back.
- **A quiet-404 save.** `update.ts` also exports `saveChatById(token, id, chat)`. It has the same arguments as `updateChatById` without `variables`, and the same single implementation. A 404 answer, judged by status alone, returns `null` without logging or throwing. Every other non-OK answer, and a failed fetch, behaves as `updateChatById` does: it logs and throws.
- **The two automatic saves use it.** `saveChatHandler` and `saveControls` call `saveChatById` and keep the last saved `chat` when it returns `null`. `chat` is never set to `null`. The 404 is not read as proof that the chat was deleted: the model also returns no row for a write error it swallows. So the client takes no "deleted" action.
- **Unchanged:**
  - the server;
  - every other `updateChatById` caller and its behaviour: the action save, rename, tags, tool permissions, chat variables, params after creation and message edits;
  - a chat already gone at the ownership check, which still answers 401, logged and thrown.

## Triage

- **Issue type**: client error handling (webui).
- **Fixture level**: compact. One API function moves to a new module, with a quiet variant, and two call sites change.
- **Upstream suggested level**: none given. The owner chose the narrow fix.
- **Selected risk packs**: legacy compatibility. Every existing caller of `updateChatById` must behave exactly as before.
- **Must preserve**:
  - the import path `$lib/apis/chats` for `updateChatById`;
  - its behaviour on success and on every error;
  - `Chat.svelte` stays at 4679 lines or fewer;
  - `index.ts` does not grow.

## Impact

- `src/lib/apis/chats/update.ts` and `update.test.ts` (new).
- `src/lib/apis/chats/index.ts`: `updateChatById` becomes a re-export, and `getErrorDetail` an import.
- `src/lib/components/chat/Chat.svelte`: `saveChatHandler` and `saveControls`.
- The `chat-update-vanished` capability gains a client requirement.
