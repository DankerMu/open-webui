---
id: 2026-12-24-chat-event-ownership
title: Keep delayed chat events on their owning page
kind: bug-fix
status: implemented
date: 2026-12-24
supersedes: none
references: 'https://github.com/DankerMu/open-webui/issues/1278, docs/decisions/implemented/bug-fix/2026-12-24-chat-load-identity.md'
---

# Keep delayed chat events on their owning page

## Problem

A title or tag event carries a chat ID and a message ID. In `Chat.svelte` the handler kept the message while waiting for a list or a row. On return it put that message into the history then on screen. A tag read could also replace the page's chat row.

In a browser, opening Y while X waited changed Y's reply to X's when both IDs matched. With distinct IDs the editor's next save of Y sent X's extra entry in the history map. The latter was visible in the request even though the extra message was off the active branch.

## Decision

Check ownership after the initial tick, including the interval when the route already names Y and the store still names X. Use `ownsChat` to check the active ID, the route under which the chat took over and the component lifetime. The route becomes active after the outgoing save. Embedded drafts and their first saved chat also update that route. While the outgoing save waits, the page still refreshes the user-wide list and tags for the old ID, leaving both the title and the row alone.

A chat started at home can have an empty route prop. Mobile New Chat can also adopt a new ID while keeping a previous saved chat's route prop. Comparing the prop to the event ID directly lost the new chat's events. The two event reloads use the event ID explicitly to avoid reopening the earlier chat.

Title and tag events finish without writing any message. A tag row must match the event ID and still belong to the page. List and global tag refreshes keep their user-wide scope. The handler reports failed refreshes locally, ending the event without redirecting or clearing the next chat. The API already logs failed reads.

## Sibling audit

- The shared tail signals in-place edits to Svelte only while the same message object is still current. Waiting for queue processing after cancellation or for an execution callback can no longer reinsert a captured message. The embed scroll checks the same condition when its timer fires.
- Reload and inactive-task events use the guarded load path from (#1273). Outlet events replace entries directly and return. First-send buffering still runs before the page checks ownership.
- The background handler in `src/routes/+layout.svelte` refreshes shared lists only. The chat list store handles overlapping refreshes. The note callback in `NoteEditor.svelte` updates the matching history item by chat ID. None of these places writes the page's message map.
- The socket and middleware supply both IDs. No server change is needed. The editor in `Messages.svelte` and the page's save handler both submit the full history.

## Alternatives considered

Guarding only the last assignment would leave the earlier row write exposed. Checking just the message ID would allow a collision across chats. A request counter shared by all events would also discard valid edits in the same chat.

## Evidence and limits

In `e2e/unnamed-chat-send.e2e.ts`, E1–E4 exercise each event with equal and distinct reply IDs. They wait for JSON consumption, edit Y and inspect its save and stored messages. E5 makes a late row read-only to detect a row change independently. E6–E8 reject the list, row and global tag reads. E9 checks ordinary edits, list and tag refreshes and the active row. E11 holds the outgoing save and checks user-wide refreshes, the absence of local reads and the next save. E10 in `e2e/queue-order.e2e.ts` checks buffered and live events, completion and reload after mobile New Chat. N10 in `e2e/note-chat-draft.e2e.ts` checks the embedded title after switching to a draft.

The original handler failed E1–E8. The first patch failed E10 and E11. Removing the row guard, global tag update and embedded callback made E5, E9 and N10 fail respectively. The cases inject socket frames and control responses in the browser. They do not test model generation, order same-chat metadata updates or repair previously saved histories.
