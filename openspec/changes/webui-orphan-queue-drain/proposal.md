# Proposal: a queue does not drain on its own in a chat whose first send failed, and the rest of (#1252) is closed out

```text
Issue type: bugfix + test hardening + accepted limits
Fixture level: expanded
Upstream suggested level: absent (issue priority p3; the owner delegated the open decisions to the orchestrator on 2026-12-22)
Blast radius: the queue drain of every chat (`processNextInQueue`) and "Send now"; a wrong condition strands queued messages
Selected risk packs: Concurrency / shared state / ordering; Error handling / partial outputs; Legacy compatibility; Documentation
Evidence floor: unit case U12; browser cases Q7, Q8, Q10 and Q11 red on `main` and green with the fix; Q9 green before and after, red under its mutation; F3 and F4 red under the stop-order mutation after the tightening and green under it before; the answer-entry delay runs
```

## Why

(#1252) collects the limits accepted while (#1245), (#1249), (#1243) and (#1250) were fixed. Item 1 is merged (PR #1254). This change handles what is left, in three parts.

1. **A queue drain still sends a message with a parent and no chat id.** After a new chat's first send failed, the chat has messages and no id. (#1243) made "Send now" refuse there. Three other triggers drain the `''` queue in that state. All three were measured on `main` `db0a9f44bb`; each sends the queued message with no chat id and the failed reply as its parent, which the backend answers directly, with no chat row and no task:
   - **An upload ends** (`.run/queue/1252/probe.log`, "PB reject" and "PB error"). S2 was sent with a file still uploading, so it is queued behind the upload; S1 fails; the upload ends and its `onUpdate` drains the queue.
   - **Escape in the composer** (`probe-ef.log`, "PE"). `MessageInput.svelte` calls `stopResponse()` on every Escape, and `stopResponse` ends with a drain. S1 fails with S2 queued; Escape sends S2.
   - **The queue's own re-advance** (`probe-ef.log`, "PF"). The first message waited for its own upload, so the drain sent it; a second message is queued during that send; the send fails; the drain re-advances and sends the second message.
2. **Two test gaps recorded on (#1252).**
   - F3 and F4 assert that the answer-time stop request leaves before the queued message's request. A change that sends the stop without waiting for its answer stays green. A real backend needs the stop answered first: otherwise the stop by chat id can cancel the queued message's task.
   - `stopsAfterAnswer` counts stops from the `answer` log entry, which the stub pushes after `route.fulfill`. A stop sent between the two goes uncounted.
3. **The remaining items are decided: accepted, with reasons, in the decision record.** The issue's third acceptance criterion asks for a fix with a case each or an accepted entry with the owner's decision. The owner delegated that decision on 2026-12-22.

## What changes

- **Part 1.** The drain does nothing in a chat that has no id, whose current reply failed (an error and no content, the composer's own test), and whose send would not create an id (not a note draft, not a temporary chat). The rule: in such a chat the queue stops exactly where the composer refuses. The message stays queued and visible. The exit is the one of (#1243): Regenerate, "Try Again" on the failed reply, whose answer names the chat and takes the queue with it. The condition moves into `early-stop.ts` as `orphan`, shared by the drain and "Send now".
  - **"Send now" narrows.** (#1243) refused whenever the chat had messages and no id. The shared condition asks for a failed current reply. After a failed first send nothing changes (Q4, Q5). In the other states with messages and no id, "Send now" sends again, as before (#1243) and as the composer does there:
    - the wait of a first send for a pending workspace save, and `createMessagePair` or `addMessages` while their save is pending: the send waits for the same save and goes out with the saved chat's id (PR #1256's review had found the refusal's toast in the first of these);
    - the two states of accepted entry 9 (a create that failed after `createMessagePair`; a temporary chat's abandoned first send, whose queue the retire has already emptied): the send goes out with a parent and no chat id, as the composer's does.
  - **The trade.** A condition by the request's shape (messages and no id) would also stop the queue in entry 9's states, but it strands a queued message in the save waits above, where `main` sends it with the saved id: the save's adoption does not move the `''` queue. The fixture review found that. The failed-reply condition strands nothing and leaves entry 9's states as they are for the composer.
- **Part 2.** F3 and F4 hold the answer-time stop request and assert that the queued message is not sent while it is unanswered. The stub pushes the `answer` log entry before it fulfils.
- **Part 3.** The decision record `2026-12-21-stop-before-answer.md` gets an "Accepted limits" list; see `design.md`, "Docs".

## Probe results that shaped the scope

- **The composer in a chat without an id whose current reply is not the failed one** was named as a limit by (#1243) in two shapes. Neither is a send path on `main` (`probe.log`, `probe-pc.log`):
  - A lone failed reply has no Delete button (`ResponseMessage.svelte` shows it only with more than one sibling), so "the failed reply deleted while its user message stays" cannot be reached from a failed first send. (The two "PA" probe tests stopped at that missing button; their source was then removed from the saved probe file.)
  - A first send to two models that answers with an error leaves the second column pending. The chat stays busy, so the composer queues; nothing is sent. Stop does nothing there. That stuck state is a separate defect and goes on the accepted list.
- The fixture review found two other states by code reading where the composer does send with a parent and no chat id (accepted entry 9). They are not probed and not changed: the composer gets no new guard in this change.

## Stated limits

- The drain guard is driven through the upload, Escape and the re-advance. In a chat with several models whose first send was rejected, the same state arises (the failed column becomes the current message); no case runs it.
- The `namesItself` argument at the two call sites (`embedded || $temporaryChatEnabled`) has no browser case: U12 covers the predicate, and the existing note-draft and temporary-chat cases pass unchanged.
- The save waits (states table, rows 2a and 9) and the narrowed "Send now" states are by code reading only.
- Continue Response on the failed reply does not go through the queue and was not looked at.
- One window where the guard keeps a message that `main` sends with a chat id: the workspace opened in an orphan chat, with a drain inside the save's request (`design.md`, under the states table; accepted entry 11). By code reading.
- A real backend is not in the loop: the completion and the upload are stubbed.
