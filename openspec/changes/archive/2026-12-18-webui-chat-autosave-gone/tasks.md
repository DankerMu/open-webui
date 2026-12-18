## 1. The automatic chat saves tolerate a chat gone mid-save (#1179)

Facts found before the work (2026-12-18), which the tasks below rest on.

- **The server.** `POST /api/v1/chats/{id}` (`backend/open_webui/routers/chats.py:1354-1368`) answers 401 `ACCESS_PROHIBITED` when the ownership check finds no chat (`:1360-1362`). It answers 404 `NOT_FOUND` when the update step then finds no row (`:1365-1367`). The update step also returns `None` for a write error it swallows, so a 404 does not prove the chat was deleted (spec `chat-update-vanished`). Other routes send the not-found detail with a 401 (for example GET at `:1345`), so the client judges by status, never by detail.
- **The client call.** `updateChatById` (`src/lib/apis/chats/index.ts:1270-1310`):
  - posts `{ chat, variables? }` with `Bearer` auth;
  - on a non-OK answer, throws `await res.json()`;
  - in its `catch`, sets `error = getErrorDetail(err)`, calls `console.error(err)`, returns `null`, then rethrows the detail;
  - has a dead `.then((json) => { return json; })`.

  The status never leaves the function.
  - `getErrorDetail(err: any)` (`:4-10`) is module-private and used about 32 more times in `index.ts`. The recommended `@typescript-eslint` config makes `no-explicit-any` an error, and `make lint-scoped` requires a new file to have no violations.
  - `index.ts` has 1707 lines, so it may not grow.

- **The callers.** Six files import `updateChatById` from `$lib/apis/chats`:
  - `Chat.svelte:96`
  - `Messages.svelte:9`
  - `Messages/MultiResponseMessages.svelte:8` (imported, never called)
  - `layout/SearchModal.svelte:15`
  - `layout/Sidebar/ChatItem.svelte:31`
  - `Tags.svelte:2-8`
- **The automatic saves in `Chat.svelte`.**
  - `saveChatHandler` (`:3980-3992`) sets `chat = await updateChatById(...)` without a catch. Its callers:
    - `showMessage` (`:1159-1160`) does not await it, so its rejection is unhandled;
    - `mergeResponses` (`:3916`, the save at `:3959`) awaits it inside a `try` that logs;
    - `createMessagePair` (`:2700`) and `addMessages` (`:2760`) await it through `persistGeneratedMessages`;
    - `bindWorkspaceChatPersistence`'s `saveExisting` (`src/lib/components/chat/workspace-chat-persistence.ts:332-363`) calls it.
  - `saveControls` (`:3994-4007`) has a `.catch` that logs `[controls autosave]` and returns `null`, then `if (res) chat = res`.
  - The other `updateChatById` calls stay as they are:
    - the save after a message action (`:2618-2627`, in `chatActionHandler`, from `Messages.svelte:440-441`);
    - tool permissions (`:471`);
    - chat variables (`:731`);
    - params after creation (`:3716`);
    - message edits in `Messages.svelte`;
    - rename and tags.
- **The sizes.** `Chat.svelte` has 4679 lines, so it may not grow. Prettier splits a call with arguments after the payload object one argument per line. So a call with the same number of arguments (`saveChatById(token, id, chat)`) is what keeps the line count. The two nested `if`s at `:3981-3982` can merge if a line has to be paid back.
- **Duplicate-code gate.** `index.ts` is not yet in the change scope. With the current scope plus `index.ts`, jscpd measured 2.88% on 2026-12-18 against the 3% threshold. `make anti-drift` decides. If it fails, stop and report: no suppression.
- **The precedents.**
  - API modules with fetch-stub unit tests: `src/lib/apis/models/index.test.ts`, `src/lib/apis/ocu/index.test.ts`.
  - A new file needs a paired test and at least 80% line coverage.
- **The e2e side.** It is already fixed by (#1183), and no e2e case is part of this change.

- [x] 1.1 **Tests first, shown red.** Add `src/lib/apis/chats/update.test.ts` with a stubbed `fetch` and a spied `console.error`.
  - **`updateChatById`**:
    - 200 returns the JSON and logs nothing;
    - 404, 401 and 500 each log once and throw the detail;
    - a list `detail` is joined as today;
    - a failed fetch logs and throws.
  - **`saveChatById`**:
    - 200 returns the JSON;
    - a 404 returns `null`, logs nothing and does not throw, both with the not-found detail and with a body that is not JSON;
    - 401, including one carrying the not-found detail, and 500 log and throw;
    - a failed fetch logs and throws.
  - **The request**: method, URL, auth header and body as today. `variables` is included only when given.
  - **The re-export**: `updateChatById` from `$lib/apis/chats` is the same function as from `update.ts`.

  The tests are red because the module does not exist. The red run goes to `.run/queue/1179/red.log`.

- [x] 1.2 **Move the function.** Move `updateChatById` and `getErrorDetail` into `src/lib/apis/chats/update.ts`:
  - `getErrorDetail` takes `unknown` and narrows it, with unchanged behaviour;
  - the dead `.then` goes;
  - `saveChatById` shares the one implementation; it is not a copy;
  - `index.ts` re-exports `updateChatById` and imports `getErrorDetail`, and it shrinks.
- [x] 1.3 **The two automatic saves.**
  - `saveChatHandler` calls `saveChatById` and assigns `chat` only when a chat came back.
  - `saveControls` calls `saveChatById` and keeps `if (res) chat = res`. Its `catch` now sees only other failures.
  - `Chat.svelte` ends at 4679 lines or fewer.

Verify with:

- `npx vitest run src/lib/apis/chats/update.test.ts` and `make test-frontend`;
- `make typecheck` (no higher than 7600);
- `make lint-scoped`, `make coverage-gate PART=frontend`, `make fmt-check`;
- `make anti-drift`;
- `make verify-ui-ocu`. The history save runs in every OCU chat case. Locally the run may exceed the 600 s tool limit; then CI's OCU shards are the evidence.
- `make verify-ui` is CI only, because a foreign listener holds port 5173 (owner decision 2026-12-18).

**Review-only**: the 404 path at the two `Chat.svelte` call sites is not verified mechanically: no console error, no unhandled rejection, `chat` kept. `Chat.svelte` has no unit tests, and `saveExisting` is the very seam the persistence tests replace. The browser runs exercise only the success path. The PR says so.

Must preserve: see `proposal.md`. Estimated diff: about 140 lines (module 45, test 90, call sites 4).

Minimal mergeable slice: atomic.
