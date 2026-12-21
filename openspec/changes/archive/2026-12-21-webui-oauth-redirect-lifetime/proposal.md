# Proposal

## Why

(#1234): `/` mounts `<Chat />` without `chatIdProp` (`src/routes/(app)/+page.svelte:15`), so it keeps the default `''`. `continueOAuthRedirect` (`src/lib/components/chat/Chat.svelte:980-997`) guards only on `chatIdProp`, and that guard never fires on `/`.

When the user leaves `/` while `setDefaults` is still awaiting the functions or Skills list on a fresh load, the destroyed instance's `setDefaults` resumes. It reaches `:1075-1077` and calls `continueOAuthRedirect` → `oauthRedirectHandler` → `initiateOAuthRedirect` (`src/lib/apis/configs/index.ts:568-577`), and `window.open(…, '_self')` takes the whole tab from the page the user just opened to the tool's authorize URL.

This is inherited from upstream. With #1228 (PR #1233) merged it also happens when a first send is held, because retirement now releases the gate's waiters. Nothing in `Chat.svelte` tracks whether the component is destroyed.

## What Changes

- A `destroyed` flag, set in the existing `onMount` cleanup (`:1644-1645`, where `workspaceChat.retire()` runs) or in `onDestroy`.
- `continueOAuthRedirect` returns early when the flag is set, next to the `chatIdProp` check. That covers its single caller (`:1077`), so every automatic redirect path is guarded at one place.
- The connect buttons in `MessageInput` call `oauthRedirectHandler` directly on a live instance (`:4441`, `:4533`, `:4599`). They are user clicks and are unchanged.
- `Chat.svelte` must not grow past 4673 lines. The flag and the check fit by folding into existing lines, for example putting the check in the `chatIdProp` condition.

## Capabilities

New: `chat-oauth-redirect-lifetime`.

## Out of scope

- The setup-gate semantics (#1228), the `settingDefaults` guard (`:1029`) and `initiateOAuthRedirect`.
- Other stale `setDefaults` side effects after unmount, which write selection state on a dead component. They are harmless and the issue excludes them.
- New Chat in place on `/`, where the instance stays alive and the redirect is intended.

## Impact

- Issue type: bugfix
- Upstream suggested level: absent (size S).
- Fixture level: compact (one `correctness+test-evidence` seat). It is one lifetime flag and one guard on a single-caller function. No shared state between epochs or chats is added. `design.md` is omitted at compact.
- Blast radius: two or three lines in `Chat.svelte`, and one browser case in `e2e/reasoning-effort.e2e.ts`, which is at 735 lines with an 800 limit.
- Risk packs: Error handling / partial outputs (a stale async continuation after destroy); Legacy compatibility (the intended live redirect). Reasons are in `tasks.md`.
- Must preserve:
  - The #1228 case (h) "New Chat in place while a first message waits for setup starts the OAuth redirect for the next chat" still redirects.
  - Case (i), the live-waiter deferral, still defers.
  - The connect buttons still redirect on click. This is review-only: the guard sits in `continueOAuthRedirect`, not in `oauthRedirectHandler`, which the buttons call.
- Evidence floor:
  - The new browser case is red on `main` (an OAuth start is requested after leaving `/`) and green with the guard.
  - The whole `reasoning-effort.e2e.ts` passes.
  - `make test-frontend`, `make typecheck`, `make lint-scoped` and `make verify-ui` on the shard that holds the spec, found with `--list --shard`, pass.
