---
id: 2026-12-24-chat-load-identity
title: Apply a chat load only to the chat that requested it
kind: bug-fix
status: implemented
date: 2026-12-24
supersedes: none
references: 'https://github.com/DankerMu/open-webui/issues/1273, docs/decisions/implemented/bug-fix/2026-12-23-load-ends-interrupted-replies.md'
---

# Apply a chat load only to the chat that requested it

## Problem

One `Chat.svelte` instance can open X, then Y, while X is still loading. A late read of X can put X's messages under Y's URL. A late task read can send Y to New Chat. If Y is still loading, X's navigation can mark it read and restore the wrong input.

## Decision

Capture the destination before the Office leave guard runs. Check that destination again after saving the outgoing controls, while the active store still names the outgoing chat.

Once a load sets the active ID, check both the route and that ID before applying asynchronous results. The route changes first on a sidebar click. On the home page a first send can set the active ID while the route prop stays empty. A destroyed instance owns neither.

Keep the row and tags local until both reads finish. A departed load returns `undefined` and ends its navigation. A current read failure returns `null`, retaining the home redirect and the embedded panel's local fallback. A newer task update for the same chat wins over the task read, and the navigation can still finish. The inactive-task event handler also stops before it can write a pre-load message into the replacement history.

## Alternatives considered

- Comparing task IDs alone failed when both chats had no tasks. It also mistook a concurrent event reload of the same chat for a failed navigation.
- A counter incremented on every load would discard an overlapping navigation when an event refreshed the same chat.
- Aborting requests would still require guards for already resolved reads, rejected reads, render ticks and queued callbacks.

## Consequences

The old request may finish. Its result cannot redirect or resume the old navigation. We do not order refreshes of the same ID or cancel a send already started by the queue. Reopening X before X's read finishes counts as the same chat.

In `e2e/unnamed-chat-send.e2e.ts`, R3 checks that only Y's own navigation marks it read. S1–S4 release an older task, row, tags or rejected row after Y finishes. S5 checks a current rejection. S6 overlaps navigation with a socket reload and finishes the message to show that its active task alone keeps Stop visible. S7 uses the same message IDs in both chats to detect an inactive event writing back X's reply. The tests observe JSON consumption in the browser before checking the page. They run against the local harness with controlled responses.
