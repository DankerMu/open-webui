# Tasks

## 1. Red first

- [x] 1.1 Unit cases in `src/lib/components/chat/new-chat-setup.test.ts`:
  - **(a)** `cancelWaiters()` resolves a pending `ready()` while a step is still running, and `waiting()` becomes false.
  - **(b)** A `ready()` called after the cancel, while the step still runs, stays pending until the step ends.
  - **(c)** After a cancel, advancing fake timers past `NEW_CHAT_SETUP_WAIT_MS` changes nothing.
    - To catch a double decrement (`waiters === -1` also reads as `waiting() === false`), call a fresh `ready()` while the step still runs, and assert `waiting()` is true.
    - End the step, then assert `waiting()` is false and the fresh waiter resolved. This covers `releaseAll`.
  - **(d)** `cancelWaiters()` with no waiter is a no-op.
  - **(e)** A live waiter with no cancel keeps `waiting()` true. Assert it explicitly, even if an existing test implies it.

  Run against `main`, which fails because `cancelWaiters` is missing, and save the run as `.run/queue/1228/unit-red.log`.

- [x] 1.2 Browser case in `e2e/reasoning-effort.e2e.ts`, in the style of the #1219 cases (`:531-690`). Reuse their helpers and stubs, and do not duplicate them.
  - **Stubs:**
    - The tools list (`/api/v1/tools/` or the route `getTools` uses) answers with one tool whose `authenticated` is `false`.
    - The selected model's `info.meta.toolIds` lists that tool.
    - **The OAuth start is intercepted.**
      - `initiateOAuthRedirect` (`src/lib/apis/configs/index.ts:568-577`) sets `sessionStorage.oauthRedirectInProgressToolId` and calls `window.open('/oauth/clients/mcp:<serverId>/authorize', '_self')`.
      - Route exactly that URL for a tool id without a colon, and record the request.
      - Answer with a response that keeps the page and logs no console error, for example `route.fulfill({ status: 204 })` or `route.abort('aborted')`. The `afterEach` fails on any console error; check which response satisfies it.
      - A second signal: `sessionStorage.oauthRedirectInProgressToolId === <toolId>`.
    - `sessionStorage.oauthRedirectInProgressToolId` starts empty.
    - **Name the source of chat B's model.** `submitPrompt` writes `sessionStorage.selectedModels` (`Chat.svelte:2935`), and `initNewChat` reads it back (`:2119-2122`) once New Chat drops `?models=`. Either rely on that path and say so, or set the model explicitly. Without it, B falls back to another model and never reaches `:1075`.
  - **Hold the setup** the way the existing cases do, for example by holding the functions list, so a first send S1 waits.
  - **(h) New Chat in place while S1 waits.** Click New Chat on `/` (in place, not from `/c/<id>`).
    1. Wait until the retirement is visible: the URL is `/` and S1's text is gone.
    2. Assert chat B selects the OAuth-tool model. The connect entry cannot show yet: A's held `setDefaults` fills `pendingOAuthTools` only after the release (`:1029-1037`, `:1074`).
    3. Release the functions hold, all well within `NEW_CHAT_SETUP_WAIT_MS`. Released before the retirement, S1 is still live. Past 10 s, the waiter times out and the case passes on `main`.
    4. Assert the tool's connect entry (`pendingOAuthTools`) shows, the OAuth start is requested for the tool, the session flag is set, and no completion request carries S1's text. On `main` the connect entry shows with no OAuth request, so the red comes only from the skipped redirect.
  - **(i) Live waiter.** On the same stubs, with no New Chat, S1 waits.
    - Release the hold. S1's completion request is made.
    - Assert that no OAuth request happened from the release until after S1's completion request plus a settle delay. Before the release the assertion proves nothing, because `setDefaults` is held before `:1074`.
    - This pins the `:1075` deferral, which no test covered (issue, AC 3).
    - The case must fail if the `!setupGate.waiting()` check at `:1075` is removed. Show that once with a temporary local revert (`e2e-i-revert.log`), then restore.

  If a case cannot observe the redirect deterministically within one cycle, stop and report what was tried; do not weaken it to an assertion that also passes on `main`. Run (h) against `main` (it must fail on the missing redirect) and save it as `.run/queue/1228/e2e-red.log`. Case (i) is expected to pass on `main`.

## 2. Fix

- [x] 2.1 `new-chat-setup.ts`: add `cancelWaiters()`, which releases every pending waiter through the existing `release` closures, and return it from `createSetupGate`. Update the doc comment.
- [x] 2.2 `Chat.svelte`: make the `onRetire` callback (`:164-166`) also call `setupGate.cancelWaiters()`. `Chat.svelte` must not grow past 4673 lines (`make lint-scoped` ratchet). Prettier turns the arrow into a block, which adds one line. Absorb it locally, for example by moving the queue-clear comment or folding the gate declaration. Do not reformat unrelated code. Declare `setupGate` before `workspaceChat` if needed.
- [x] 2.3 Green:
  - the unit cases (`unit-green.log`);
  - (h) and (i) (`e2e-green.log`);
  - all of `e2e/reasoning-effort.e2e.ts` (`e2e-file.log`), so the #1219 cases (a)-(g) still pass.

## 3. Docs and verification

- [x] 3.1 Decision record `docs/decisions/implemented/bug-fix/2026-12-21-first-send-setup-gate.md`: add a short section, or one bullet, saying retirement cancels the gate's waiters, so a dropped send never defers the redirect (#1228). Keep the record's decision unchanged.
- [x] 3.2 Run `make test-frontend`, `make typecheck` (the ceiling is 7599 and must not rise), `make lint-scoped`, `make fmt-check`, and `make verify-ui`, or the shard that runs `reasoning-effort.e2e.ts`. Save the logs under `.run/queue/1228/`. Run `make dev-stop` at the end.

## Risk packs

- **Concurrency / shared state / ordering — selected.** The gate is shared across epochs in one `Chat` instance, and the order of retire before setup matters. Covered by 1.1 (a)-(c), 1.2 (h), and design.md "Approach".
- **Error handling / rollback / partial outputs — selected.** A released retired send must be dropped cleanly: reply done, queue cleared, nothing sent. Covered by 1.2 (h) (no completion request) and the #1219 cases in 2.3.
- **Legacy compatibility / examples — selected.** The live-waiter deferral and the #1219 behaviour must stay. Covered by 1.1 (e), 1.2 (i), and the whole file in 2.3.
- **Auth / permissions / secrets — not selected.** The OAuth flow itself (`oauthRedirectHandler`, `initiateOAuthRedirect`) is unchanged. Only when it is called changes.
- **Public API / CLI / script entry — not selected.** There is no route or script. `createSetupGate` is an internal module, and its only consumer is `Chat.svelte`.
- **Config / project setup — not selected.** No config.
- **File IO / path safety / overwrite — not selected.** Not touched.
- **Schema / columns / units / field names — not selected.** No data shape.
- **Resource limits / large input / discovery — not selected.** Not touched.
- **Release / packaging / dependency compatibility — not selected.** No dependency.
- **Documentation / migration notes — selected (light).** The decision record note in 3.1.
