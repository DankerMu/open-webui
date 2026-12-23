---
id: 2026-12-21-first-send-setup-gate
title: Hold a new chat's first send until its setup is ready
kind: bug-fix
status: implemented
date: 2026-12-21
supersedes: none
references: 'https://github.com/DankerMu/open-webui/issues/1219; openspec/changes/archive/2026-12-21-webui-first-send-defaults'
---

# Hold a new chat's first send until its setup is ready

## Problem

A new chat sets up its composer selection asynchronously. `initNewChat` restores the draft, applies the model's defaults through `setDefaults`, and then reads the URL parameters and the pending OAuth tool. `setDefaults` awaits the tool, function and Skill lists. Until (#1259) the draft restore also awaited a settings save. `sendMessage` reads `selectedToolIds`, `selectedSkillIds` and `selectedFilterIds` when it runs. So a message sent before that work finished went out without the model's default tools, Skills and filters, or with the draft's selection (#1219). The button is enabled the whole time, and nothing on screen showed that the selection was not final.

## Decision

The owner decided (2026-12-20) that a send made before the setup finishes waits for it, and that the send button is not disabled.

- `createSetupGate()` (`src/lib/components/chat/new-chat-setup.ts`) counts the setup steps in flight.
  - `run(fn)` and `wrap(fn)` count a step until it settles, even when it throws.
  - `ready()` resolves when none is in flight, or after `NEW_CHAT_SETUP_WAIT_MS = 10000`, so a hung request cannot hang the send.
  - `waiting()` says whether a send is waiting.
- `Chat.svelte` creates one gate per instance.
  - `setDefaults` is wrapped.
  - The `initNewChat` tail, from the draft restore through the pending OAuth tool, runs in `setupGate.run`. The `uploadWeb` calls run after it, so a send never waits on a page fetch.
- `sendMessage` waits after it shows the placeholder and calls `beginSend`, so a click is visible at once.
  - A second message sent during the wait sees a generating reply and is queued, as before.
  - After the wait, a send that was retired is dropped and is never sent into the chat now on screen. A send is retired by opening another chat or a new chat, or by toggling a temporary chat.
    - A first send asks `canAdopt`.
    - A later send, in a saved or temporary chat, is dropped when its epoch is no longer current (`workspaceChat.current(sendEpoch)`) or its `history` changed. Without the epoch test, turning a temporary chat off during the wait kept the same `history`, so the message went out without a temporary id, and the backend saved it as a new chat (PR #1225 review).
  - When the same `history` is still on screen, the drop marks the placeholder done.
- The `''` request queue is cleared when the epoch retires, not in the drop. `createWorkspaceChatPersistence` takes an `onRetire` callback that `retire()` calls synchronously, and `Chat.svelte` passes one that clears the queue.
  - One place covers every retirement: `initNewChat`, `navigateHandler`, the temporary-mode change and unmount.
  - A queued message therefore cannot move into the next new chat when that chat is adopted.
  - A clear in the drop branch ran late: a send released after the next new chat had queued a message would have deleted that message.
  - The note chat panel's New Chat (`initEmbeddedDraft`) retires too (#1242). Before, it reset `history` without retiring. A message queued behind the draft's waiting first send, or behind its own upload, was then sent from the next draft.
    - The call sits directly above the `history` reset, not before the `await saveControls()` at the top. A retirement releases the waiting send at once. If `history` and the chat id were still the old ones when it resumed, a send stopped before its answer would move a saved note chat's queue on, and that message would be lost.
    - It does not call `workspaceReconciliation.retire()`: an embedded chat never has workspace files (`workspaceEnabled` is false when `embedded`), so there is nothing to retire.
    - The draft's first send re-checks its context after `await onCreateEmbeddedChat()` too (#1250). Before, New Chat, a saved chat picked or the panel closed during the create let the send adopt the new chat in the view the user moved to.
      - The re-check is the predicate of a send that is not a first send: the epoch is current and `history` is the send's. It runs before anything of the created chat is read.
      - An abandoned send leaves its created chat in the note's chat list, empty. It is not deleted. It is the note's newest chat, so the note's chat button opens the panel on it next.
      - Closing the panel or leaving the note page during the create abandons the message too. Before, the destroyed instance still sent it. The owner chose this on 2026-12-22: one rule for both waits.
      - Both checks leave through one `abandon` exit. It drops the ids with `earlyStop.drop(ids, messages)`. The replies are marked done only when `history` is still the send's.
- A temporary or embedded first send gets its id only after the wait, so `sendMessage` then moves the `''` queue to that id with `moveRequestQueue` (`new-chat-setup.ts`), the helper the adoption move also uses; otherwise a message queued during the wait was never sent (PR #1225 review).
- While a send is waiting, `setDefaults` does not start the OAuth redirect for an unauthorized default tool. The redirect would navigate away and lose the pending message.
  - Retirement also cancels the gate's waiters: the `onRetire` callback calls `setupGate.cancelWaiters()`. A dropped send therefore never defers the redirect; before, it stayed counted for the whole of the next new chat's setup, and that chat lost its redirect (#1228).
  - A destroyed `/` Chat never starts the redirect. The unmount cleanup sets a `destroyed` flag, and `continueOAuthRedirect` returns on it next to the `chatIdProp` check. Before, a `setDefaults` that resumed after the user left `/` took the tab from the page they had opened to the tool's authorize URL (#1234).

## Alternatives considered

- **Disable the send button until the setup is ready**: the owner chose holding the send instead (2026-12-20). The click is accepted, and the user does not have to retry it.
- **Wait in `submitPrompt` before the placeholder**: the click would show nothing for up to the wait. A second click could also start a second first send, which the queue does not see.
- **Snapshot the selection at send time and patch it later**: the request body has already gone by then. The backend uses the ids it receives.

## Consequences

- Stop during the wait does not cancel the send. It goes out when the wait ends, as a send already did in the window before the chat id was adopted.
- A setup step that hangs delays a send by up to 10 seconds. The send then goes with the selection the page has, which was the behaviour before the gate.
- The mount `init()` of a page also restores the draft, outside the gate. It resumes while `initNewChat` waits at its first await, before the gate's `resetInput`, so it cannot overwrite the defaults applied inside the gate. Since (#1259) it makes no request.
- `Chat.svelte` is at 4673 lines. The added lines were paid back inside `initNewChat`: the `history` literal on one line, one `urlTools` branch, one-line URL flags, and a `query` alias. The adoption move's inline queue code became a `moveRequestQueue` call.
- The typecheck ceiling dropped from 7600 to the measured 7599.
