# Proposal

## Why

(#1228): `createSetupGate` (`src/lib/components/chat/new-chat-setup.ts`) counts a first send's `ready()` waiter until every setup step has finished or until `NEW_CHAT_SETUP_WAIT_MS` (10 s) passes. It has no way to cancel a waiter. When New Chat is opened in place on `/`, the `Chat` instance and its gate stay, and `initNewChat` retires the waiting send's epoch (`Chat.svelte:2033`). Retirement does not touch the gate, so the dropped send still counts as waiting for the whole of the next chat's setup.

`setDefaults` (`Chat.svelte:1075`) skips `continueOAuthRedirect()` while `setupGate.waiting()` is true. So the new chat's setup never starts the sign-in redirect for an unauthorized default OAuth tool, and nothing starts it again until the next `setDefaults`. The connect entry (`MessageInput.svelte`, `pendingOAuthTools`) and the send guard (`Chat.svelte:3114`) still work, so the user can connect by hand. The automatic redirect is lost once.

The deferral exists to protect a pending message from the redirect navigating away (decision record `docs/decisions/implemented/bug-fix/2026-12-21-first-send-setup-gate.md:39`). A retired send is never sent (same record, `:30`), so it has nothing left to protect.

## What Changes

- **The gate gets `cancelWaiters()`.** It releases (resolves) every pending `ready()` waiter at once, clears their timers, and sets `waiting()` to false. Steps in flight are not touched, and a waiter that calls `ready()` after the cancel waits normally.
- **Retirement cancels the waiters.** The `onRetire` callback that `createWorkspaceChatPersistence` already takes (`Chat.svelte:164-166`) calls `setupGate.cancelWaiters()` beside the queue clear. Retirement covers New Chat (`initNewChat`), navigation (`navigateHandler`), the temporary-mode change (`observeTemporary`) and unmount. The released send then fails `canAdoptSend()` / `workspaceChat.current(sendEpoch)` and is dropped at once, through the existing path at `Chat.svelte:3310-3316`. `retire()` runs `epoch++` before `onRetire()` on every path (`workspace-chat-persistence.ts:143-150`), so a cancel never releases a send that is still current.
- **`setDefaults` is unchanged.** With no live waiter, `waiting()` is false, so the new chat's `setDefaults` calls `continueOAuthRedirect()`.
- The deferral for a live waiter stays: a send that is still pending is never lost to the redirect.

## Capabilities

Modified: `chat-new-chat-first-send`, which gains one scenario under "A first message carries the new chat's full default selection".

## Out of scope

- The upstream `settingDefaults` guard (`Chat.svelte:1029`) and `oauthRedirectHandler` / `initiateOAuthRedirect`.
- Per-epoch waiter counting (issue, "Alternative"). It adds epoch state to a gate that has none and leaves the dropped send waiting.
- New Chat from `/c/<id>`, which mounts a fresh `Chat` with a fresh gate and is not affected.

## Impact

- Issue type: bugfix
- Upstream suggested level: absent (the issue gives size S).
- Fixture level: expanded. The change is a shared-state and ordering change in the first-send state machine (gate, epoch, retirement), which is an expanded trigger. `design.md` names the invariant and the sibling surfaces.
- Blast radius: `new-chat-setup.ts` and its test, the `onRetire` wiring in `Chat.svelte` (a few lines; the file is over 800 lines and must not grow: 4673 now), and a browser case in `e2e/reasoning-effort.e2e.ts`.
- Risk packs: Concurrency / shared state / ordering; Error handling / partial outputs; Legacy compatibility. Reasons in `tasks.md`.
- Downstream consumers: the first-send path in `sendMessage` (`:3309-3316`), `setDefaults` (`:1075`), the #1219 browser cases (a)-(g) in `e2e/reasoning-effort.e2e.ts`, and `new-chat-setup.test.ts`.
- Must preserve:
  - A live waiter keeps `waiting()` true, and the redirect stays deferred while a send is pending.
  - A held send still waits for the setup, including steps that start while it waits.
  - The 10 s bound and the failing-step release still hold.
  - A retired send is dropped and never sent. Its reply is marked done, and the queue under `''` is cleared at retirement.
  - All #1219 cases pass.
- Evidence floor:
  - Unit red/green for `cancelWaiters`.
  - A browser case for New Chat in place while a first send waits, on a model with an unauthorized default OAuth tool: the redirect starts for chat B and S1 is never sent. It is red on `main` and green with the fix.
  - A browser or unit check that pins the deferral for a live waiter.
  - `make test-frontend`, `make typecheck`, `make lint-scoped`, and `make verify-ui` (or the shard that runs `reasoning-effort.e2e.ts`).
