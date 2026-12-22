# Proposal: a note chat's first send re-checks its context after the chat is created (#1250)

```text
Issue type: bugfix
Fixture level: expanded
Upstream suggested level: absent
Blast radius: every send passes the changed exit of `sendMessage`; a wrong check abandons live sends or lets a stale send adopt its chat into another view
Selected risk packs: Concurrency / shared state / ordering; Error handling / partial outputs; Legacy compatibility; Documentation (light)
Evidence floor: `early-stop` unit tests, browser cases N5, N6 and N7 red on `main` and green with the fix, N1–N4 unchanged and green
```

## Why

A note chat draft has no chat id. Its first send S1 creates the chat with a round trip (`POST /api/v1/notes/{id}/chat`, then a list `GET`). `sendMessage` checks that its context is still current only before that round trip. When the user leaves the draft while the create is in flight, S1 goes on in the view the user moved to.

Measured on `main` `a5798b1c9c` with throwaway probes (`.run/queue/1250/probe.log`, `.run/queue/1250/probe-select.log`):

- **New Chat during the create.** The new draft D2 is bound to S1's chat: the history dropdown marks that chat "Current". S1 throws `TypeError: Cannot read properties of undefined (reading 'parentId')` and sends no completion. A later message S3 in D2 goes out with S1's chat id, and no second chat is created.
- **A saved note chat C picked in the history dropdown during the create.** The panel shows C's messages but is bound to S1's chat. The same TypeError is thrown. A later message S3 goes out with S1's chat id and a parent id of C's history. The issue did not name this shape; it is the same window.

## What changes

- `sendMessage` re-checks its context right after `await onCreateEmbeddedChat()`, with the predicate the send already uses for a send that is not a first send (the epoch is current and `history` is the send's). A stale send leaves through the same exit as before the create: nothing of the created chat is adopted.
- The exit is shared, so that it is not copied. Its "mark the replies done" loop moves into `earlyStop.drop`, which keeps `Chat.svelte` at 4675 lines (measured with a prettier probe).

## Stated limits

- The chat created for the abandoned send stays in the note's chat list, empty. It is the note's newest chat, so the note's chat button opens the panel on it next (review round 1 of the PR). Deleting it is the issue's alternative and is not done.
- **Behaviour change, accepted:** on `main` a first message is still sent when the user closes the panel or leaves the note page during the create. With the change it is abandoned, as a first message that waits for the setup already is. After a panel close the note editor reopens the panel (it does so after every successful create); it now shows the empty draft, not the sent message.
- Not covered at runtime, by code reading only: the note page left during the create; the temporary-chat shortcut pressed during the create; a create that fails after the user left.
- A message typed in D2 while S1's create is still in flight gets "Failed to create chat" (`noteChatCreating`). Unchanged, out of scope (issue Boundary).
