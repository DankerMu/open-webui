# Keep delayed chat events on their owning page (#1278)

Issue type: bugfix
Fixture level: expanded
Upstream suggested level: expanded (agree)
Blast radius: an old message or chat row can reach a different chat and its next save.
Selected risk packs: concurrency, error handling, legacy compatibility, documentation.
Evidence floor: controlled browser races, save inspection, row isolation, same-chat and failure controls, full UI and frontend gates.

## Why

The title and tag handlers capture a message, await requests and then write the message to whichever history is on screen. A tag read can also replace another chat's row. This path bypasses the load checks added for (#1273).

## What Changes

- Bind event continuations to the owning chat. Keep metadata refreshes separate from message edits.
- Prove the visible state and subsequent save of the next chat remain isolated.

## Capabilities

### Modified Capabilities

- `chat-load-identity` adds a requirement for asynchronous event results and saved history.

## Impact

Change the event handler in `src/lib/components/chat/Chat.svelte`, baseline Playwright tests and a decision record. Preserve server protocols, list and tag refreshes, embedded titles and message editing.
