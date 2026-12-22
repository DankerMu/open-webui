# Tasks

## 1. Red first

- [x] 1.1 Add the cases in a new spec `e2e/empty-chat-id-writes.e2e.ts`. `stop-before-answer.e2e.ts` is at about 667 lines and must stay under 800.
  - If the new spec needs the completion stub and fixture of `stop-before-answer.e2e.ts`, move the shared parts into `e2e/chat-send-fixtures.ts` and import them from both specs. Do not copy them: `make anti-drift` is at 2.97% against a 3% gate.
  - Log empty-id requests with exact filters. The sidebar's `GET /api/v1/chats/?…` list must not match. Count a request when any of these holds:
    - a POST or DELETE whose pathname equals `/api/v1/chats/`;
    - a GET whose raw URL is `/api/v1/chats/` with no `?` (this is `getChatById('')`);
    - any request whose pathname starts with `/api/v1/chats//`.
  - Put the action sequence used by E1, E3 and E4 in one shared helper, in `e2e/chat-send-fixtures.ts` or inside the new spec. Do not copy it: anti-drift is at 2.97%.
  - Assert each action with `expect.soft`, so the red log shows every action. Also assert that the action's local effect stayed on the page:
    - after Delete, the sibling is gone;
    - after the Overview click, the chosen branch is shown;
    - after thumbs-up, the selected state shows and the button is clickable again (`feedbackLoading` was reset);
    - after the action, the marker shows in the reply;
    - after Merge, the merged text is visible.
  - Response actions need two stubs; do not install a real Function, because the harness DB is shared:
    - give the model `actions: [{ id, name }]` in the models stub;
    - make `POST /api/chat/actions/{id}` return 200 `{ messages: [{ id: <request body.id>, content: '<marker>' }] }`, so that `chatActionHandler` (`Chat.svelte:2595`) shows the marker in the reply.
  - (E1) New chat, early Stop before the answer. Run each action in turn, with the reply done:
    - Save As Copy, so that Delete renders (it needs `siblings.length > 1`, `ResponseMessage.svelte:1509`);
    - Delete on the sibling it creates;
    - a node click in the Overview panel (ChatControls);
    - thumbs-up rating;
    - one response action.
    - After each action, assert that no empty-id request was logged and there are no console errors.
    - If an action cannot be rendered with the stub, say so in the report and cover it by code reading. Do not drop the others.
  - (E2) Multi-model new chat:
    - Put two models in the models stub.
    - Answer `POST /api/v1/tasks/moa/completions` with an SSE stub (one delta, then `[DONE]`). Without it, `mergeResponses` stops at `console.error(res)` (`Chat.svelte:3957`).
    - Early Stop, then Merge Responses.
    - Assert there is no `POST /api/v1/chats/` and that the merged text is visible.
  - (E3) New chat whose first completion fails (the stub answers 500 or an error JSON).
    - The failure itself logs a console error: Chromium's "Failed to load resource … 500", or `handleOpenAIError`'s `console.error`. Declare that one expected error and allow only it; assert every other error as usual (pattern: `e2e/agent-fixtures.ts:23`).
    - Run Save As Copy, then Delete, Overview, rating and the action. Assert the same as E1.
  - (E4) After adoption: in a new chat, release the first answer so the chat is adopted, then Stop so the reply is done. Run Save As Copy, then Delete, the Overview click, rating and the action. Assert that each one requests `/api/v1/chats/{id}` or feedback with that id. E4 is a must-preserve case and passes on `main` too.
- [x] 1.2 Run E1–E3 on unchanged `main` and save the output as `.run/queue/1238/e2e-red.log`.
  - Each must fail on an empty-id request or a console error caused by one.
  - If any passes, or fails for another reason, stop and report.

## 2. Fix

- [x] 2.1 Apply the changes in `proposal.md`:
  - the `Chat.svelte` conditions;
  - the `Messages.svelte` `persisted` helper;
  - the `ResponseMessage.svelte` guard and fold.

  Line budgets:
  - `Chat.svelte` stays at 4673 lines or fewer.
  - `ResponseMessage.svelte` stays at 1612 or fewer, with a net-zero line change. Move the `updatedMessage` computation before `feedbackLoading = true`. Add one line, `if (!chatId) return saveMessage(message.id, updatedMessage);`. Fold `if (!chat) { return; }` into one line that also resets `feedbackLoading`. That reset fixes an existing case where a failed `getChatById` left the buttons disabled. Run `npx prettier --check` on each changed file.

- [x] 2.2 Get these green:
  - E1–E4 (`e2e-green.log`);
  - E1–E4 with `--repeat-each=5` (`e2e-repeat.log`);
  - `stop-before-answer.e2e.ts` whole (`e2e-file.log`).

## 3. Verification

- [x] 3.1 Run these and save the logs under `.run/queue/1238/`:
  - `make test-frontend`;
  - `make typecheck` (ceiling 7570, not raised);
  - `make lint-scoped`;
  - `make fmt-check`;
  - `make anti-drift`;
  - `make verify-ui SHARD=i/3` for the shard that holds the new spec (find it with `--list --shard`);
  - `make verify-ui-ocu`.

  Then run `make dev-stop`. Write nothing under `docs/` or `.run/` during a browser run. Point Playwright `--output` to the scratchpad.

- [x] 3.2 Add a bullet to `docs/decisions/implemented/bug-fix/2026-12-21-stop-before-answer.md`: reply actions write no chat row without an id (#1238). Then run `make doc-gate` and `make decisions-verify`.

## Risk packs

- **Error handling / rollback / partial outputs.** Selected: skipped writes leave local-only state. Covered by E1–E3, which assert no request and no error, and by the stated limit in `design.md`.
- **Legacy compatibility / examples.** Selected: post-adoption and saved-chat writes, and temporary chats. Covered by E4, the whole `stop-before-answer.e2e.ts`, and `make verify-ui-ocu`.
- **Concurrency / shared state / ordering.** Not selected: no ordering or shared state changes. `showMessage`, `mergeResponses` and `chatActionHandler` compare the `_chatId` captured at the click with the current `$chatId`, and the new check only adds that the captured id is non-empty. Behaviour across adoption is unchanged from `main`.
- **Auth / permissions / secrets.** Not selected.
- **Public API / CLI / script entry.** Not selected: no API signature changes.
- **Config / project setup.** Not selected.
- **File IO / path safety / overwrite.** Not selected.
- **Schema / columns / units / field names.** Not selected.
- **Resource limits / large input / discovery.** Not selected.
- **Release / packaging / dependency compatibility.** Not selected.
- **Documentation / migration notes.** Selected (light): the 3.2 bullet.
