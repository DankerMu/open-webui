# Keep chat loads on their own page (#1273)

Issue type: bugfix
Fixture level: expanded
Upstream suggested level: absent
Blast radius: saved-chat navigation and event reloads share page state.
Selected risk packs: concurrency, error handling, legacy compatibility, documentation.
Evidence floor: S1, S2, R3, failure and same-chat controls, frontend and browser gates.

## Why

After opening X and then Y, a late X response can show X's messages under Y's URL or redirect Y to New Chat. A send could then include the wrong history.

## What Changes

- Bind each load and its navigation continuation to the chat it started for. Ignore late successes and failures for another chat.
- Preserve same-chat event reloads and the current chat's task reconciliation.

## Capabilities

### New Capabilities

- `chat-load-identity` governs which chat may receive an asynchronous load result.

## Impact

The load and navigation paths in `src/lib/components/chat/Chat.svelte`, their tests and a decision record. The interrupted-reply rules stay in force. No server or API changes.
