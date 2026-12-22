# Proposal

## Why

(#1242) A note chat draft has no chat id, so its request queue uses the key `''`. The note panel's New Chat starts the next draft through `initEmbeddedDraft` (`Chat.svelte:907`). That function resets `history` and sets `$chatId` to `''`, but it never calls `workspaceChat.retire()`. The other reset paths do: `navigateHandler` (`:840`), `initNewChat` (`:2032`) and unmount (`:1645`). Retirement empties the `''` queue and releases the setup waiters (`:167-170`).

So a message queued in draft D1 survives New Chat. Draft D2 shows it in its queue, and D2's first send takes it along: `sendMessage` moves the `''` queue to D2's new chat id (`:3344`), and the queue drains after that answer. The message is sent in a chat the user did not write it in.

Reachability, read from the code on `main` (`eeec23c4a0`):

- New Chat is offered only when the draft has messages and is not loading (`Chat.svelte:4287-4288`, `EmbeddedChatHistoryDropdown.svelte:50`). A draft has messages once a first send has started. So a draft with no send at all cannot reach New Chat, and the issue's path A does not happen in that exact form.
- The reachable state is a draft whose first send S1 is still waiting (`await setupGate.ready()`, `:3311`). In that state a second message reaches the `''` queue in two ways:
  - **Behind the busy reply** (`:3181`), with the message queue on, and with it off through `earlyStop.unnamed` (#1236). After New Chat it shows in D2 and is sent after D2's first answer. This is the issue's path B.
  - **Behind an upload** (`:3160-3171`). That branch runs before the busy check and before the queue setting is read, and the send button stays enabled during an upload. After New Chat, the upload's end calls `onUpdate` (`:1882-1897`), which runs `processNextInQueue('')` against D2's empty history. Nothing is busy there, so D1's message goes out as D2's first send, with no send made in D2. This is the issue's path A, reached with S1 waiting.
- A third route leaves a draft with messages and no send in flight: `onCreateEmbeddedChat` fails (`:3324-3327`). New Chat is offered there, and a later message can sit under `''`. The same call covers it. It is not tested.

## What Changes

- `initEmbeddedDraft` calls `workspaceChat.retire()` in the same synchronous step as its `history` reset, as `initNewChat` does. That one call empties the `''` queue, releases the setup waiters and advances the epoch, so the waiting S1 leaves at `:3312` at once. The call does not sit before the `await saveControls()` above the reset: a released send would then still find the old `history` and chat id (review round 1, `design.md`).
- `Chat.svelte` stays at 4673 lines or fewer. The added line is paid back in the same function: the `history` literal goes on one line, as #1219 did in `initNewChat`.
- A new browser spec for the note chat. No e2e spec covers it today.

## Capabilities

`chat-new-chat-first-send`: one requirement added.

## Out of scope

- `workspaceReconciliation.retire()` in `initEmbeddedDraft`. An embedded chat never has workspace files (`workspaceEnabled` is false when `embedded`, `:172`), so there is nothing to retire.
- New Chat pressed while S1 awaits `onCreateEmbeddedChat` (`:3323`). After that await the send does not check the epoch or `history` again. With this change S2 is dropped there too, and S1's continuation is unchanged. It is reported as a follow-up.
- Cancelling the upload request of a dropped item. The item leaves with the queue; its upload runs to its end and then finds nothing to update.
- #1243, #1245.

## Impact

- Issue type: bugfix
- Fixture level: expanded, because the Concurrency / shared state pack is selected (a store keyed by chat id, cleared on a context change). Seats: `correctness`, `test-evidence+spec-compliance`, `invariant-state`.
- Upstream suggested level: absent.
- Blast radius: one call in `Chat.svelte` `initEmbeddedDraft`, which only note chats reach (`embeddedDraftKey`, `:825-828`), plus a new e2e spec.
- Risk packs:
  - Concurrency / shared state / ordering: the `''` queue, the epoch and the setup waiters at New Chat.
  - Legacy compatibility: New Chat in a note chat with nothing pending, and a saved note chat's own queue.
  - Documentation (light).
- Must preserve:
  - New Chat from a note chat starts an empty draft; a send there creates the note chat and goes out once.
  - A saved note chat's queue (keyed by its id) is not touched by New Chat.
  - The whole `stop-before-answer.e2e.ts`, `empty-chat-id-writes.e2e.ts` and `reasoning-effort.e2e.ts`.
- Evidence floor:
  - The new cases (N1, N2, N3) are red on `main` at the named assertions and green with the fix, also under `--repeat-each=5`.
  - `make test-frontend`, `make typecheck`, `make lint-scoped`, `make fmt-check`, `make anti-drift`, `make doc-gate` and `make decisions-verify` pass.
  - `make verify-ui SHARD=i/3` for the new spec's shard and `make verify-ui-ocu` pass.
