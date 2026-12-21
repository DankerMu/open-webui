# Design

## Governing invariant

The sign-in redirect is deferred only while a send that can still be sent is waiting for the setup. A retired send can never be sent, so it must never defer the redirect, and it must stop counting as waiting the moment its epoch retires.

## Approach

`createSetupGate` gains `cancelWaiters()`, which runs every pending `release` (resolve, clear the timer, decrement `waiters`). The `onRetire` callback passed to `createWorkspaceChatPersistence` calls it synchronously at every retirement. The released `ready()` resolves, `sendMessage` checks `canAdoptSend()` / `workspaceChat.current(sendEpoch)`, finds the epoch retired, marks the reply done and calls `finishSend`. All of that is existing code.

The order inside `initNewChat` matters:

1. `retire()` runs (`:2033`). The waiters are released and `waiting()` is false.
2. Then the selection tail runs in `setupGate.run` (`:2176`), and `setDefaults` reaches `:1075` with no waiter, so it starts the redirect.

If chat A's `setDefaults` was in flight and resumes after the retirement, it also sees no waiter. That is the same outcome as a new chat with no held send.

`setupGate` is declared after `workspaceChat` (`:164` vs `:168`). The callback only runs at retirement, after both exist. Declare the gate first anyway if that reads more clearly; that is an ordering choice, not a behaviour change.

## Sibling surfaces

- Every caller of `workspaceChat.retire()`: `initNewChat` (`:2033`), `navigateHandler` (`:837`), unmount cleanup (`:1646`), and `observeTemporary` (the temporary toggle).
- `ready()`'s timer path and `releaseAll()` when `inFlight` reaches 0. A waiter that was already released by cancel must not be released twice; `release` filters itself out of `releases`.
- `waiting()` has no caller besides `:1075`.
- The second-send path, `workspaceChat.current(sendEpoch) || history !== held`, which is also released by cancel and dropped.

## Required evidence

- Unit:
  - Cancel releases a pending `ready()` and makes `waiting()` false.
  - A `ready()` that starts after the cancel waits for the running step.
  - The timer does not fire after a cancel.
  - Cancel with no waiters is a no-op.
- Browser, New Chat in place on `/`, on a model whose default tools include a tool with `authenticated: false`:
  - With a first send held, New Chat starts the redirect for chat B, and no completion request is made for S1.
  - With no New Chat, a held send still defers the redirect.

## Review focus

- Can a cancel release a send that is still current? That would happen only if retirement can run without bumping the epoch. Check `retire()`.
- Does a double release corrupt `waiters`?
- Does the browser case really go red on `main`, through the skipped redirect and not through some other path?
