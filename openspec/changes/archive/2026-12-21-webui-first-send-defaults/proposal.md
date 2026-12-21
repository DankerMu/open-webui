# Proposal

## Why

(#1219): `initNewChat` (`src/lib/components/chat/Chat.svelte:2025`) resets the chat before its first await (#1204). It sets up the composer's selection only at its end:

1. `await restoreChatInput(...)` (`:2174`) writes a `chat-input` draft's tool, Skill and filter selection, then awaits `updateUserSettings`.
2. `await resetInput()` (`:2175`) clears the selection and awaits `setDefaults()`. That fetches tools, functions and Skills if they are not loaded yet, and only then writes the model's default tools, Skills, filters and features.
3. The URL `tools` / `tool-ids` parameters and the `pendingOAuthToolId` restore run after that (`:2197-2217`).

`setDefaults` is guarded by `settingDefaults`. A second call while one is running returns at once, without waiting. The model-change call (`:750-758`) usually takes the lock first on a fresh load.

The composer is usable throughout. A first message sent in these windows is kept (#1204), but its request goes out with whatever selection exists at the click: the draft's, or none. It lacks the model's default tools, Skills and filters, because `sendMessage` reads `selectedToolIds`, `selectedSkillIds` and `selectedFilterIds` with no wait (`:3571`, `:3587`, `:3608`).

## What Changes (owner decision, 2026-12-20: hold the send until setup is done)

### The setup gate

A new module `src/lib/components/chat/new-chat-setup.ts`, with a paired unit test, exports `createSetupGate()`:

- `run(fn)` tracks an async step, with finally semantics, and returns or rethrows its result.
- `wrap(fn)` returns a function that runs `fn` through `run`. It lets `const setDefaults = setupGate.wrap(async () => { … })` stay line-neutral without re-indenting.
- `waiting()` is true while a `ready()` call is pending.
- `ready()` resolves when no tracked step is in flight, including steps added while it waits. A failing step does not reject it. It waits at most `NEW_CHAT_SETUP_WAIT_MS` (10 000 ms) and then resolves anyway, so the send goes with the current selection, which is today's behaviour. The constant's comment names the failure it bounds: a hung request must not hang the send.

### Chat.svelte

- **`setDefaults`.** It is wrapped by the gate. The `settingDefaults` lock stays inside, so the call that holds the lock is the tracked one, and a caller that returns early does not matter.
- **OAuth redirect.** Inside `setDefaults`, `continueOAuthRedirect()` runs only when `!setupGate.waiting()`. A held send goes out first; the redirect is left to the next `setDefaults`. Otherwise the `_self` redirect would unload the page after the prompt was cleared, and the held message would be lost.
- **`initNewChat`.** Its selection tail, from `restoreChatInput` through the `pendingOAuthToolId` restore, runs as `await setupGate.run(async () => { … })`. The two `uploadWeb` blocks (`youtube`, `load-url`) move unchanged to just after that restore and before the `call` block. A send queued behind an uploading file is resubmitted when the upload ends; if the upload sat inside the gate, that resubmit would wait on the gate and always hit the 10 s bound. The `desktopEvent` and `q` auto-submits stay after the gate and are not awaited.
- **Where the send waits.** The wait is in `sendMessage`, after the assistant placeholder exists and `beginSend` has run (after `:3316`, before `:3319`), not in `submitPrompt`. That way:
  - a second send during the wait sees a generating message and is queued;
  - (#1132)'s event hold has already started before the HTTP request.

  The code:

  ```js
  const heldHistory = history;
  await setupGate.ready();
  if (firstSend ? !canAdoptSend() : history !== heldHistory) {
  	if (firstSend) chatRequestQueues.update((q) => ({ ...q, [_chatId]: [] }));
  	if (history === heldHistory) {
  		for (const { message_id } of messageIdsList) history.messages[message_id].done = true;
  		history = history;
  	}
  	return workspaceChat.finishSend(sendEpoch);
  }
  ```

  A retired send is dropped and never sent into the chat now on screen. Retirement comes from opening another chat or a new chat, or from toggling a temporary chat on the home page. The drop also:
  - clears the `''` request queue, so a message queued behind the dropped first send cannot move into the next new chat at its adoption;
  - marks the placeholder done when the same `history` is still on screen, as after a temporary-chat toggle, so the composer does not stay "generating"

- **Line budget.** `Chat.svelte` does not grow (`wc -l` ≤ 4679). The additions, about 7 lines (an import, the gate, the tail wrapper and the wait), are paid back inside the touched functions:
  - write the `history` literal in `initNewChat` (`:2030-2033`) on one line;
  - merge the URL `tools` / `tool-ids` branches (`:2197-2209`) into one `const urlTools = … || …;` branch.

  Those two save about 10 lines, while the drop branch makes the additions about 12. The implementer finds the remaining payback inside the touched functions (`initNewChat`, `sendMessage`, `setDefaults`), with no unrelated edits, and reports each one.

### What the user sees

They can send at any time, and the message appears at once with its reply placeholder. The request leaves as soon as the new chat's defaults are written, usually within a few hundred milliseconds, and carries the model's defaults. A second message typed during that time is queued behind the first. Leaving the chat, or toggling a temporary chat, during that time drops the pending send and the messages queued behind it, and the composer stays usable. Stop during the wait does not cancel the send; it goes out when the wait ends, as in today's window before adoption.

## Capabilities

Modified: `chat-new-chat-first-send`, which gains a requirement.

## Out of scope

- The `history` reset and chat-id adoption (#1204).
- Socket events before the HTTP answer (#1132).
- `meta.skillIds` typing (#1116).
- `initEmbeddedDraft`, which already awaits `setDefaults()` before it clears `loading`.
- Model switches inside an open chat.
- The `settingDefaults` lock semantics themselves.

## Impact

- Issue type: bug
- Fixture level: standard (two reviewer seats)
- Blast radius: the first-send path of `Chat.svelte`, plus one new module. Every send passes through `submitPrompt`, but `ready()` resolves at once when nothing is in flight.
- Risk packs:
  - compatibility (every later send, regenerate and continue unchanged);
  - concurrency (gate correctness, steps added while waiting, the bound);
  - UI.
- Must preserve:
  - (#1204)'s kept first message and its adoption;
  - (#1132)'s first-send event hold, which starts before the HTTP request;
  - the request queue: a second send during the wait is queued, and the queue moves at adoption;
  - the draft and URL parameters, with the model's defaults on top in the order `initNewChat` applies them today;
  - OAuth redirect continuation, deferred only while a send waits;
  - every existing browser case.
- Evidence floor:
  - unit tests of the gate (red first);
  - two browser cases red on `main`;
  - `make test-frontend`, `make typecheck` (≤ 7600), `make lint-scoped`, `make verify-ui`, `make verify-ui-ocu`;
  - `wc -l Chat.svelte` ≤ 4679.
