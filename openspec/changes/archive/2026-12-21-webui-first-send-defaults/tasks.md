# Tasks

## 1. Tests first

- [x] 1.1 Write `src/lib/components/chat/new-chat-setup.test.ts` before the module. It covers:
  - `ready()` resolves at once with nothing tracked;
  - it waits for a tracked step;
  - it waits for a step added while waiting;
  - a rejecting step does not reject `ready()`, and `run` rethrows to its own caller;
  - `wrap(fn)` tracks each call;
  - `waiting()` is true only while `ready()` is pending;
  - the bound with fake timers;
  - concurrent `ready()` callers.

  Red log: `.run/queue/1219/red-unit.log`.

- [x] 1.2 Add browser cases to `e2e/reasoning-effort.e2e.ts`, which owns PR #1207's first-send case and its stubs.
  - **Stubs.**
    - The model has `info.meta.toolIds`, `skillIds` and `defaultFilterIds`, and a top-level `filters: [{ id }]` (`Chat.svelte:1083`).
    - Tools list entries do not carry `authenticated: false`.
    - Skills carry `is_active: true` (`src/lib/utils/default-skill-ids.ts:12`).
    - The list URLs end in `/?`, so use URL predicates or trailing wildcards.
    - Register each case's model route after the spec's `beforeEach`.
  - **Every case** intercepts `POST /api/chat/completions` and asserts the body's `tool_ids`, `skill_ids` and `filter_ids` equal the defaults. It also checks the message is visible, the URL adopts `/c/<id>`, and the screenshots have new names.
  - **(a) Draft restore in a New Chat opened from a saved chat.**
    1. Create a saved chat through the stub and `goto /c/<id>`, so the stores load.
    2. Write a `chat-input` draft whose selection differs from the defaults, with `toolApprovalMode` set.
    3. Click New Chat. `/` and `/c/[id]` are separate pages, so this mounts a new `Chat`: its mount `init()` and `initNewChat` both restore the `chat-input` draft, and each saves the settings.
    4. Hold every `POST /api/v1/users/user/settings/update`; `reached` settles on the second held request, so `initNewChat`'s save, inside the gate, has been sent.
    5. Send while they are held, then release. Assert that the completion request arrived only after the held saves were released, so it waited for `initNewChat`'s save; the mount `init()` save is outside the gate and may still be unanswered.
  - **(b) Fresh load.** With no draft, hold `GET /api/v1/functions/`, the first request `setDefaults` awaits on a fresh load (tools are prefetched by the layout). Send while it is held, then release.
  - **(c) Second send during the wait.** As (b), but send two messages while it is held, then release. After the URL becomes `/c/<id>`, click Stop, as `send()` does: the stubbed completion sends no done event, so Stop is what drains the moved queue. Assert that the second request carries the adopted `chat_id` and that `createChat` was called once.
  - **(d) Leaving during the wait.** As (b), but send a first message, queue a second, then open another saved chat while it is held, then release. Neither message appears in any completion request, and the opened chat shows no new message.
    - Before leaving, the queued second message is visible.
    - After the drop, New Chat does not show it, and a message sent there, ended with Stop after the URL becomes `/c/<id>`, is the only one sent: no completion request carries either held message.
  - **(e) Temporary-chat toggle during the wait.** As (b), but toggle the temporary chat on the home page while it is held, then release. No completion request carries the message. The placeholder is shown as done, and a new message can be sent.
  - **(f) Temporary chat turned off during the wait.** As (b), but load with `?temporary-chat=true`, send, and turn the temporary chat off while it is held, then release. No completion request carries the message, no chat is created (the URL never becomes `/c/<id>`), and a new message can be sent.
  - **(g) Second send in a temporary chat during the wait.** As (f), but send a second message while it is held and assert it is shown as queued. Release; after the first completion answers, click Stop to drain the queue. A second completion request carries the second message with the first request's `temporary:` chat id.

  Run them red on `main` (Playwright against `make dev-bg`, as #1207 did) and save `.run/queue/1219/red-e2e.log`. (a) and (b) must be red for the stated reason: the request lacks the defaults. If (c), (d) or (e) are green on `main`, they stay as guards; say so. If (a) or (b) are not red, stop and report what the request carried.

- [x] 1.3 Review fix pass 1 (PR #1225), red before each fix:
  - (f) red on the PR head: the held temporary message went out without a temporary id (`red-f.log`).
  - the extended (d) red with the `''` queue clear removed: New Chat still showed the queued message (`red-d3.log`).
  - `workspace-chat-persistence.test.ts`: the retire callback runs on every retirement, including a temporary-mode change, and `current(epoch)` turns false for a later send once its context retires (`red-unit-3.log`).

## 2. Fix

- [x] 2.1 Create `new-chat-setup.ts` as specified: `run`, `wrap`, `waiting`, `ready`, and `NEW_CHAT_SETUP_WAIT_MS` with its comment.
- [x] 2.2 In `Chat.svelte`:
  - Create one gate per component instance.
  - `const setDefaults = setupGate.wrap(async () => { … })`, keeping the lock inside.
  - In `setDefaults`, call `continueOAuthRedirect()` only if `!setupGate.waiting()`.
  - Wrap `initNewChat`'s tail, from `restoreChatInput` through the `pendingOAuthToolId` restore, in `await setupGate.run(async () => { … })`, and move the two `uploadWeb` blocks unchanged to just after it.
  - In `sendMessage`, insert the wait and the drop branch from the proposal (queue clear, placeholder done, `finishSend`) after the placeholder and `beginSend` (`:3316`), before `:3319`.
  - Pay back lines as the proposal names, plus what else is needed inside the touched functions, so `wc -l` stays at or below 4679. List each payback in the report.
  - Do not change `initEmbeddedDraft` or `submitPrompt`.
- [x] 2.3 Green:
  - unit tests (`green-unit.log`);
  - the new browser cases (`green-e2e.log`);
  - the whole `e2e/reasoning-effort.e2e.ts` with `--repeat-each=5`, including #1207's case (`spec-repeat.log`);
  - `ocu-image-placeholder.e2e.ts` through `make verify-ui-ocu-repeat SPEC=ocu-image-placeholder.e2e.ts REPEAT=3`, because #1132's first-send cases share the path (`ocu-repeat.log`).

- [x] 2.4 Review fix pass 1 (PR #1225):
  - `createWorkspaceChatPersistence(onRetire)` calls `onRetire` synchronously in `retire()` and returns `current`. `Chat.svelte` passes a callback that clears the `''` request queue, so the queue is cleared when the epoch retires, and the clear in the drop branch is gone. A late drop can no longer clear a queue that the next new chat has filled.
  - A later send (in a saved or temporary chat) is dropped when `!workspaceChat.current(sendEpoch)` or its `history` changed, so turning the temporary chat off during the wait no longer sends the message as a saved chat.
  - `wc -l Chat.svelte` stays at 4679.
- [x] 2.5 Review fix pass 2 (PR #1225), red before the fix:
  - `moveRequestQueue(queues, from, to)` in `new-chat-setup.ts` moves the requests queued under `from` in front of those under `to`, and returns `queues` itself when nothing is queued under `from` or the id does not change. Unit tests in `new-chat-setup.test.ts` were red first (`red-unit-4.log`).
  - `sendMessage` moves the `''` queue to the temporary or embedded id it settles on, and the adoption move uses the same helper. (g) was red without the move: the queued second message was never sent (`red-g.log`).
  - `wc -l Chat.svelte` is 4673.

## 3. Verification

- [x] 3.1 `make test-frontend`, `make typecheck` (at or below 7600), `make lint-scoped`, `make coverage-gate PART=frontend`, `make fmt-check`, `make anti-drift`.
- [x] 3.2 `make verify-ui` and `make verify-ui-ocu`, with zero new console errors.
- [x] 3.3 `wc -l src/lib/components/chat/Chat.svelte` is at or below 4679.

## Risk packs

- Compatibility: later sends resolve `ready()` immediately; queue, chat switches and temporary toggles are guarded (1.1; 1.2 c, d, e, f, g; 1.3; 2.5; the 2.3 repeats; 3.2).
- Concurrency: steps added while waiting, failures, the bound, no self-wait through `uploadWeb` (1.1, 2.2).
- UI: the message appears at once, and the request carries the defaults (1.2).
