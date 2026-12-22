# Proposal: queued messages keep their order after a new chat is named, and "Send now" sends nothing without a chat id (#1243)

```text
Issue type: bugfix
Fixture level: expanded
Upstream suggested level: absent (issue readiness: needs-triage; the open choice was settled by the owner on 2026-12-22)
Blast radius: the composer's send path and the Stop of every chat; a wrong branch reorders or strands the user's messages
Selected risk packs: Concurrency / shared state / ordering; Error handling / partial outputs; Legacy compatibility; Documentation (light)
Evidence floor: browser cases Q1–Q5 red on `main` and green with the fix; Q6 green before and after; the mutation of Q3; C1–C3b and A8 unchanged and green
```

## Why

Measured on `main` with throwaway probes (`.run/queue/1243/probe.log`, `probe-c.log`, `probe-de.log`):

1. **Message queue off: a message sent after the chat is named overtakes one queued before.** S1 is a new chat's first send; S2 is sent before the answer names the chat, so it is queued (#1236). After the answer, S3 is sent while S1's reply generates.
   - Without any race: the Stop sends S2, and S3 then goes out on its own under S2's unfinished reply. Two replies generate at once.
   - S3 sent between the adoption and the end of S1's send (the chat list refresh held): S3 goes out at once, before S2.
   - The cancel event arrives before the stop request answers (the stop request held, the event injected): S2 goes out, then S3 on its own, and S2's message and its reply vanish from the page. `stopResponse` writes S1's reply into `history.messages[history.currentId]` after its await, and by then the current id is S2's reply.
2. **After a failed first send, "Send now" posts a request the backend cannot attach.** The new chat has no id. A message queued behind the failed send stays queued; "Send now" sends it with no chat id and the failed reply as its parent. The composer refuses in this state; "Send now" does not.

## What changes

- **Part 1.** With the queue off, a message sent while the chat generates and its queue is not empty joins the queue, and the reply is then stopped. The queue goes out as one send, in order, by whichever drain runs: the stop's, the cancel event's, or the end of S1's send. `stopResponse` writes its reply back under the reply's own id.
- **Part 2** (owner decision, 2026-12-22: "Send now" refuses). In a chat that has messages and no id, "Send now" shows the composer's error toast and sends nothing. The message stays queued. The exit is the one measured in `probe-c.log`: Regenerate, "Try Again" on the failed reply sends the first message again, the answer names the chat, and the queue follows into it.

## Stated limits

- Not changed: a drain of the `''` queue started by an upload that finishes after a failed first send (`processNextInQueue('')` from `onUpdate`) still sends without a chat id. Same hazard, another trigger; it needs the upload fixture. To be recorded on (#1252) with this PR (tasks 4.3).
- Not changed: the composer itself in a chat without an id whose current reply is not the failed one (several models with an error answer; the failed reply deleted). As above.
- Not taken from the issue's comment: `regenerateResponse` and `continueResponse` check `held`, not `waits`. Non-goal; as above.
- `stopResponse` still clears `taskIds` after its await; in the cancel-event race that can clear the ids of the send the event started. The Stop still works by chat id. Not changed.
