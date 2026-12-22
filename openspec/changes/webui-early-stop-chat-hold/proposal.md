# Proposal

## Why

(#1245) A Stop pressed before a send's completion request answers is recorded, and the answer then stops the chat by its id (`Chat.svelte:3690-3691`, #1229). Until that answer, the chat is held: a new send would be cancelled by that late stop. Stopping the one task instead is not possible for an employee: `POST /api/tasks/stop/{task_id}` is admin-only (`backend/open_webui/main.py:2025-2026`), so the late stop goes by chat id.

The hold is decided from the history on screen: `held(messages)` is true while a stopped reply id is a key of `history.messages` (`early-stop.ts:30`). The record itself is kept per `Chat` instance (`createEarlyStop()`, `Chat.svelte:166`). But the pending stop belongs to the chat id, and it outlives both:

1. **Delete.** Deleting the stopped send's user message or its reply removes the reply id from `history.messages` (`Messages.svelte` `deleteMessage`). The hold lifts.
2. **Return in the same instance.** `/c/C` → `/c/B` → `/c/C` reloads `history` from the server. The hold stays only if the reloaded history already has the reply id.
3. **Return through a remount.** `/` and `/c/[id]` mount separate `Chat` instances. A fresh instance has an empty record. The old instance still awaits the request and still stops chat C at the answer.

In each case every gated path lets a send through: the composer, Regenerate, Continue, Edit then Send, a follow-up click and the queue. That send's task is registered under C, and the late stop cancels it. The user loses a reply they never stopped.

## What Changes

- **The hold belongs to the chat.** `early-stop.ts` keeps, at module level, the stops recorded for a chat that has an id (reply id → chat id). `stop` takes the chat id. `held`, `busy` and `waits` are true for a chat id with a recorded stop, whatever the history shows and whichever instance asks. A chat with no id keeps today's match on reply ids.
- **The release belongs to the chat too.** `consume` removes a record at every exit of a send. When a chat's last record goes, every live instance is told, and the one that shows that chat moves its queue on. Without this, a message queued during the longer hold would never be sent: after a delete the send's own `finally` sees its reply gone and does not drain, and after a remount only the destroyed instance would.
- **A failed send still moves nothing on.** When the stopped send's reply has an error, the hold ends but no instance is told, as on `main` (`early-stop.ts:83`, and the decision record's rule).
- **A send that never went out drops its record quietly.** A send that leaves at the retire check (`Chat.svelte:3310-3316`) has made no request, so no late stop will come. It drops its ids there, with no release. Without this, a retirement that releases a waiting send (`setupGate.cancelWaiters()`) would run the release callback in the middle of a chat switch. It also ends the drain that such a send makes on `main` through the `finally`, which is the defect of (#1249): the queued message now stays with its chat.
- **A destroyed instance drains nothing.** `processNextInQueue` returns at once when the instance is destroyed. Today the old instance's `finally` can call it on the shared queue store with its own stale `history`.
- `Chat.svelte` passes `$chatId` at the call sites, registers the release callback, drops it on unmount, and drops a retired send's ids. The file stays at 4673 lines or fewer.

## Capabilities

`chat-stop-before-answer`: one requirement added.

## Out of scope

- Stopping only the answered task. The per-task route is admin-only (`main.py:2025-2026`); changing who may call it is an authorization change.
- A chat with no id when Stop is pressed (a new chat, a temporary or embedded draft before its id is set). Nothing is recorded for the chat, and the reply-id match and `unnamed` apply as before. A temporary or embedded chat that gets its id after such a Stop keeps the gaps this issue describes.
- Other browser tabs. The record is per page.
- The composer with the message queue off, and "send now", during a hold. Both stop and send at once today, in the same instance too. Unchanged.
- Reordering `navigateHandler` (it retires, awaits, and replaces `history` later; #1249). This change removes that issue's reported loss through the quiet drop above and proves it with case F5. If F5 is red on `main` and green with the change, (#1249) is closed by hand with this PR; its unmount and `NEW_TEMPORARY_CHAT` shortcut paths take the same branch and are covered by code reading only. A narrower window stays and is stated in `design.md`.
- #1243.

## Impact

- Issue type: bugfix
- Fixture level: expanded, because the Concurrency / shared state pack is selected (a module-level record shared by `Chat` instances, and who drains the shared queue store).
- Upstream suggested level: absent.
- Blast radius: `early-stop.ts` (the predicate and the release), about eight call sites in `Chat.svelte`, unit tests and e2e cases. Every chat send path reads `busy`.
- Risk packs:
  - Concurrency / shared state / ordering: the module-level record, the release callback, two instances.
  - Legacy compatibility: the #1229, #1236 and #1239 cases, chats with no id, and chats other than the held one.
  - Error handling / partial outputs: a failed or never-settled request and the hold's lifetime.
  - Documentation (light).
- Must preserve:
  - Every case of `e2e/stop-before-answer.e2e.ts`, `e2e/empty-chat-id-writes.e2e.ts`, `e2e/note-chat-draft.e2e.ts` and `e2e/reasoning-effort.e2e.ts`.
  - A stopped send that fails leaves the queue where it is.
  - A chat other than the held one sends at once.
  - A new chat's hold (no chat id) behaves as before.
  - After the answer, every path sends normally, and exactly one stop by chat id follows the answer.
- Evidence floor:
  - New unit tests fail before the `early-stop.ts` change and pass after.
  - New e2e cases F1–F4 are red on `main` at "no completion goes out during the hold", and F5 at "Q is sent in C after the return". All are green with the change, also under `--repeat-each=5`.
  - `make test-frontend`, `make coverage-gate PART=frontend`, `make typecheck`, `make lint-scoped`, `make fmt-check`, `make anti-drift`, `make doc-gate` and `make decisions-verify` pass.
  - `make verify-ui SHARD=i/3` for the shard that holds the changed spec, and `make verify-ui-ocu`, pass.
