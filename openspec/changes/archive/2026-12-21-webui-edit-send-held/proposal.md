# Proposal

## Why

(#1239) PR #1237 added a stop that is requested at answer time. When a send is stopped before its answer, the answer handler calls `stopChat` for the answered chat (`src/lib/components/chat/Chat.svelte:3693`). The backend `stop_item_tasks` then cancels every task of that chat (`backend/open_webui/tasks.py:269-281`).

While such a send is still unanswered (`earlyStop.held`), Regenerate, Continue, the composer and the queue all wait. Edit then Send on a user message does not. In `Messages.svelte`, `editMessage` (submit branch `:358-389`) inserts the edited message and calls `sendMessage` directly. The Edit button is gated only on `!readOnly` (`Messages/UserMessage.svelte:534`).

In an existing chat, the resend gets its own task. If that task registers before the stopped send's answer arrives, the answer-time `stopChat` cancels the resend as well, and its reply is lost.

The same bypass exists in a new chat. Edit then Send on the first message during the unanswered first send goes out as a second first send (`parent_id: null`, no `chat_id`), and `main.py:1114` creates a second chat row. That case is pre-existing on `main`, and the issue lists it as a related gap. It is covered here because the same guard and predicate close it.

## What Changes

- **`early-stop.ts`:** add `waits(chatId, history)`, true when `held(messages) || unnamed(chatId, history)`. That means a send of this history was stopped and is unanswered, or the chat has no id and a send is pending.
- **`Chat.svelte`:** passes `held={() => earlyStop.waits($chatId, history)}` to `Messages`. The line budget is net 0 or less. The `setInputText` prop of the same `<Messages>` tag (`:4391-4393`) folds from 3 lines to 1 (`setInputText={(text) => messageInput?.setText(text)}`). Its return value is not used by any caller (`ResponseMessage.svelte:832`), so this is equivalent.
- **Prop path:** `Messages.svelte` and `Messages/Message.svelte` pass `held` through to `UserMessage.svelte`. Each declares it with the default `() => false`.
- **`Chat.svelte` `submitMessage`** (a follow-up prompt click, `:3821-3851`) calls `sendMessage` directly. It returns at once while `earlyStop.waits($chatId, history)`. It is one line, so the fold keeps the net change in `Chat.svelte` at 0.
- **`UserMessage.svelte`:** `editMessageConfirmHandler` returns at once when `submit && held()`, before it calls `editMessage` and before it clears the editor. The editor stays open with the edited text. Save without Send (`submit = false`) is unaffected. No new i18n string is added. The Send click does nothing until the answer arrives, which is usually under a few seconds.

## Capabilities

`chat-stop-before-answer` is modified: one requirement is added.

## Out of scope

- "Send now" and the no-queue send in an existing chat. They stop by chat id themselves; see #1243.
- Empty-id writes (#1238).
- Note chats' `''` queue (#1242).
- Visually disabling the Send button. Svelte's legacy reactivity would not re-evaluate a function prop, and that needs more plumbing.

## Impact

- **Issue type:** bugfix.
- **Fixture level:** expanded. The Concurrency / ordering pack is selected. Seats: `correctness`, `test-evidence+spec-compliance`, `invariant-state`.
- **Blast radius:**
  - `early-stop.ts` plus its unit test;
  - one prop in `Chat.svelte`, which stays at 4673 lines or fewer;
  - a pass-through in `Messages.svelte` and `Message.svelte`;
  - a guard in `UserMessage.svelte`;
  - e2e cases.
- **Risk packs:** Concurrency / ordering; Legacy compatibility (Edit then Send outside the window, and Save). Reasons are in `tasks.md`.
- **Must preserve:**
  - the whole `stop-before-answer.e2e.ts` (#1229 and #1236 cases);
  - follow-up prompt clicks outside the window;
  - Edit then Send and Save in a normal chat outside the window;
  - the response-message edit paths (`ResponseMessage.svelte`), which do not use `held`.
- **Evidence floor:**
  - the new cases are red on `main` for the stated reason, green with the fix, and green under `--repeat-each=5`;
  - the whole file is green;
  - `make test-frontend`, `make typecheck`, `make lint-scoped` and `make fmt-check` pass;
  - `make verify-ui SHARD=i/3`, for the shard that holds the spec, passes;
  - `make verify-ui-ocu` passes, as the issue asks.
