## 1. A message sent while a new chat is still opening stays (#1204)

Facts found before the work (2026-12-19, `main` at `b31973a904`), which the tasks below rest on.

- **`initNewChat`** (`src/lib/components/chat/Chat.svelte:2026-2190`, wrapped in `guardOfficeAction`):
  - `:2029-2030` `workspaceChat.retire()` and `workspaceReconciliation.retire()`;
  - then it awaits store writes and computes `selectedModels`, `params = {}` and `chatId.set('')`;
  - `:2165-2166` awaits `restoreChatInput(...)` and `resetInput()`;
  - `:2168-2176` resets `history`, `chatFiles`, `chatVariables`, `taskIds` and `chatTasks`.
- **The awaited request.** On a fresh load two callers read the `chat-input` draft and call `restoreChatInput`: the mount `init()` (`:1611-1633`) and `initNewChat` (`:2165`). `restoreChatInput` (`:771-800`) awaits `handleToolApprovalModeChange` → `updateUserSettings` (`:786-788`, `:467`), `POST /api/v1/users/user/settings/update`, whenever sessionStorage holds a `chat-input` draft; `toolApprovalMode` is always set (`:448-451`). `setDefaults` (`:1022-1036`) is guarded by a re-entry lock that the reactive `onSelectedModelIdsChange` → `resetInput` call (`:751-757`) takes first, so holding `getSkills` holds that call, not `initNewChat`. `getSkills` requests `/api/v1/skills/?` (`src/lib/apis/skills/index.ts:39`).
- **The send's adoption guard.** `beginSend` captures `history` (`Chat.svelte:3248-3254`); `canAdopt` requires `getHistory() === sourceHistory` (`workspace-chat-persistence.ts:195-209`).
- **The existing browser stubs.** `e2e/reasoning-effort.e2e.ts:118-151` stubs `**/api/models*` and `**/api/chat/completions` (the completion creates a real chat through `createChat`, `:31-80`) and opens the page with `openAuthenticatedPage` (`e2e/ocu-auth.ts:18`). Its first-send helper `send` (`:99-110`) waits for `/c/<id>`.
- **Duplicate-code gate.** `make anti-drift` runs jscpd on the change scope; a copied stub block would fail it.
- **Size.** `Chat.svelte` has 4679 lines and may not grow.

- [x] 1.1 **A browser case first, shown red.** Add the case to `e2e/reasoning-effort.e2e.ts`, which already has the model and completion stubs for a new chat. If a separate spec is clearer, move the shared stubs into one helper module instead of copying them.
  1. After the `beforeEach` page load, write a draft: `page.evaluate(() => sessionStorage.setItem('chat-input', JSON.stringify({ prompt: '', toolApprovalMode: 'full' })))`. This writes `tool_approval_mode: 'full'` into the shared owner's settings through the normal path, as the composer already does.
  2. Hold `POST **/api/v1/users/user/settings/update` with `page.route`. The handler counts held requests, resolves a `reached` promise at the second (the mount `init()` and `initNewChat` each send one), and waits for `release` before continuing.
  3. Register a case-level `page.route('**/api/chat/completions', …)`; registered after the `beforeEach` stub, it runs first. Its handler awaits `release`, then waits for both settings answers (two `page.waitForResponse('**/api/v1/users/user/settings/update')` promises created before `release`, so neither answer is missed), then `route.fallback()` to the `beforeEach` stub. Before the fix the late reset then always lands before adoption, so the case is red every time.
  4. `page.goto('/?models=qwen3.8-27b')`, then `await reached` before sending: `initNewChat` is held inside its window.
  5. Send the first message, then `release()`. Assert first `toHaveURL(/\/c\/[^/]+$/)`, then that the user message is visible.
  - Assert no console or page errors (the spec's `afterEach` already does).
  - It must fail every time before the change. Run it with `--repeat-each=5` and save the red run to `.run/queue/1204/red.log`.
- [x] 1.2 **The move.** Move the reset block from after `await resetInput()` to directly after the two `retire()` calls, before the first `await`. `Chat.svelte` ends at 4679 lines or fewer.
- [x] 1.3 **Evidence that the flake is gone.** Run the two new-chat cases of `e2e/reasoning-effort.e2e.ts` (`--grep "new Qwen chat sends Medium|opened in place on a generic model"`) with `--repeat-each=60 --workers=7` against the dev stack, before and after the change, and record the failure counts. Also run the whole spec with `--repeat-each=20` after the change, as the issue's acceptance asks.

Verify with:

- the browser runs above (`npx playwright test e2e/reasoning-effort.e2e.ts …` against `make dev-bg`, with `SEED_EMAIL` / `SEED_PASSWORD` as the Makefile exports them);
- `make verify-ui`;
- `make test-frontend`, `make typecheck` (no higher than 7600), `make lint-scoped`, `make fmt-check`, `make anti-drift`.

Must preserve: see `proposal.md`. Estimated diff: about 50 lines.

Minimal mergeable slice: atomic.
