# Design

## Context

Two send paths bypass the early-Stop hold. One is Edit then Send, which inserts its user message before it reaches `sendMessage`. The other is a follow-up prompt click (`submitMessage`, `Chat.svelte:3821-3851`), which calls `sendMessage` directly. For Edit then Send, a guard inside `sendMessage` would leave that message orphaned, with no reply. The issue lays this out in its Suggested approach.

## Decision

- Guard where the user commits the edit (`UserMessage.svelte` `editMessageConfirmHandler`). The guard runs before `editMessage` and before the editor is cleared, so the typed text survives.
- `UserMessage` is the only caller of `editMessage` for a user message with `submit = true`. The assistant branch with `submit` is Save As Copy, which sends nothing.
- `submitMessage` returns at its top under the same predicate. The follow-up stays clickable.
- The predicate `waits(chatId, history) = held(messages) || unnamed(chatId, history)` lives in `early-stop.ts` next to the predicates it combines. One prop carries it down the component tree.

Alternatives considered:

- **Return a refusal from `editMessage`.** Rejected. `editMessage` is async and awaits the whole send, and its caller does not await it. Reading the refusal would mean awaiting the send, which keeps the editor open for the whole request.
- **Disable the Send button.** Rejected. A function prop is not reactive in legacy mode.
- **Guard in `Messages.svelte` `editMessage`.** Rejected. The editor would already be cleared by then.

## States

| State                                                                                                          | `held`                | `unnamed` | Edit then Send                                                  |
| -------------------------------------------------------------------------------------------------------------- | --------------------- | --------- | --------------------------------------------------------------- |
| Existing chat, stop before the answer, answer pending                                                          | true                  | false     | held                                                            |
| Existing chat, normal send pending (no Stop)                                                                   | false                 | false     | sends, as on `main` (out of scope; the backend runs both tasks) |
| Existing chat, after the stopped answer: `stopChat` was awaited before `consume` (`Chat.svelte:3693`, `:3411`) | false after `consume` | false     | sends; the stop request has already gone out                    |
| New chat, first send pending                                                                                   | false or true         | true      | held                                                            |
| New chat after a failed first send (pending consumed)                                                          | false                 | false     | sends, as on `main` (#1243)                                     |
| Retire / New Chat (`history` replaced)                                                                         | false                 | false     | sends                                                           |

## Risks

- A Send click during the window does nothing visible. The text stays and Send works after the answer. That is review-only UX.
- Clicking Edit and Send more than once is safe: each click re-checks `held()`.
