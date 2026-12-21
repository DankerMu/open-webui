# Proposal

## Why

(#1229): if the user presses Stop while a message's completion request is still in flight, the turn does not stop.

- **New saved chat** (mechanism 1 in the issue, clear from the code). Before the answer arrives, `$chatId` is `''` and `taskIds` is `null`, so `stopResponse` (`src/lib/components/chat/Chat.svelte:3768-3817`) skips its whole stop block. It sends no stop request, aborts nothing and marks nothing done. When the answer arrives, `onToolCallResolved` sets `taskIds` and adoption sets `$chatId`. The backend task then streams to the end.
- **Temporary or existing chat** (mechanism 2, inferred). The stop block runs, but on a real backend the stop request can arrive before `main.py:1748` creates the task. In that case nothing is stopped, and the answer adds the task ids back again.
- **Case (e) of `e2e/reasoning-effort.e2e.ts` is unexplained.** Case (e) is a temporary chat whose stub answers without task ids, yet a Stop pressed before the answer did not end the turn there either.

The e2e suite works around this by waiting for the answer before pressing Stop. No test covers an early Stop. The issue is marked needs-triage. The owner decided (2026-12-21) to diagnose first, then fix. Three fixture-review rounds found that a real fix reaches past `stopResponse` into the send entry (`submitPrompt`'s queue decision). The owner then decided (2026-12-21) to continue with that wider scope. The gaps are recorded on the issue.

Verified for this fixture:

- `POST /api/tasks/stop/{task_id}` requires `get_admin_user` (`backend/open_webui/main.py:2025-2026`).
- `POST /api/tasks/chat/{chat_id}/stop` takes `get_verified_user` with an owner check (`:2057-2069`). Only the second works for employees.

## What Changes

The diagnosis (tasks section 1) comes first and decides the details. The intended fix is the issue's recommended approach, frontend only:

- **Remember a Stop pressed before the answer**, per send.
  - The send side marks its response ids as pending when it creates them, before the setup wait.
  - `stopResponse` records a stop for a pending send and marks the reply done at once, even when `$chatId` is still `''`.
  - It does not advance the `''` queue before adoption, so a queued message cannot create a second chat.
  - A Stop during the setup wait keeps the #1219 rule: the send is not cancelled. The stop is recorded and requested after the answer, so it is not lost.
  - `submitPrompt` queues a new message while a send is pending or not adopted, even after its reply is marked done.
- **Act on the answer.** When the completion request for a send with a recorded Stop answers, the code calls `stopTasksByChatId` for the answered chat id (`res.chat_id`, or `_chatId` when the answer carries none). It does not keep the answer's task ids. The reply stays done. Adoption of a new chat goes on as today, because the chat row exists on the backend.
- **Close the gap that keeps case (e) running** in the same change, once the diagnosis names it. The diagnosis reproduces case (e) as it was before its workaround. "Not reproduced" is an allowed outcome; it is reported to the owner before any fix.
- **Retirement does not drop a recorded stop**: the stop is still requested when the answer arrives.
- **No backend change.** A cancel marker before `create_task` (issue, "Alternative") is out of scope unless the diagnosis shows the frontend cannot close the gap. In that case the orchestrator stops and reports.

## Capabilities

New: `chat-stop-before-answer`.

## Out of scope

- The MoA merge stop (`generating` / `generationController`).
- The stop of tool calls in a saved chat with no tasks (`main.py:2071`).
- The admin-only `stopTask` branch. Making it employee-safe is a separate concern; the fix must not depend on it.
- The workaround waits in `send()` and in cases (c), (e) and (f). They may stay (issue, AC 3).

## Impact

- Issue type: bugfix
- Upstream suggested level: absent. The issue gives size M and readiness needs-triage.
- Fixture level: expanded. This is an ordering and state change on the send path (in-flight request, Stop, answer, adoption, socket events), which is an expanded trigger. `design.md` names the invariant, the sibling surfaces and the diagnosis gate.
- Blast radius:
  - `Chat.svelte`: `stopResponse` and the answer handling in `sendMessageSocket`. The file is at 4673 lines and must not grow, so extract into a small module, for example `src/lib/components/chat/early-stop.ts` with its own unit test.
  - A new e2e spec file, because `e2e/reasoning-effort.e2e.ts` is at 799 lines and the limit is 800.
- Risk packs: Concurrency / shared state / ordering; Error handling / partial outputs; Auth / permissions (employee-safe stop path); Legacy compatibility. Reasons are in `tasks.md`.
- Downstream consumers:
  - `stopResponse` callers: the Stop button (`MessageInput.svelte`), `processNextInQueue`, and the queue.
  - Adoption in `sendMessageSocket` (`:3687-3700`).
  - `workspaceChat.releaseFirstSendEvents`.
  - The #1219 e2e cases and the `send()` helper.
- Must preserve:
  - A Stop pressed after the answer behaves as today.
  - Queue processing after a Stop pressed after the answer is unchanged.
  - Adoption of the new chat (URL `/c/<id>`, chat list) still happens.
  - The `reasoning-effort.e2e.ts` cases and the other Stop-using specs pass.
  - No admin-only endpoint is called on the employee path.
- Evidence floor:
  - The diagnosis report: (A), (A2), (A3), (A4), (A5), (B) and (B2) on `main`, each with its failing assertion or marked as passing, plus case (e)'s mechanism from (E) and (B2), or "not reproduced" with evidence.
  - With the fix, all seven cases are green.
  - Unit tests for the extracted module.
  - `make test-frontend`, `make typecheck` and `make lint-scoped`.
  - `make verify-ui` (the shard that runs the new spec).
  - `make verify-ui-ocu`, which drives adoption and `releaseFirstSendEvents`.
