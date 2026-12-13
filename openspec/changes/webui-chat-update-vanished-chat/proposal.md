## Why

`POST /api/v1/chats/{id}` answers 500 when the chat is deleted while the update runs (#1157).

- **The cause.** `update_chat_by_id` in `backend/open_webui/routers/chats.py` checks ownership, then reads `chat.chat` from the result of `Chats.update_chat_by_id`. That result is `None` once the row is gone.
- **When it happens.** A chat is deleted in another tab, or by a browser spec's cleanup, while its autosave is in flight.

This change makes the server's answer correct. It does not remove the browser flake seen in `e2e/ocu-skill-display-name.e2e.ts:168`. After it, the same race still logs a 404 resource error, and the client's `console.error` (`src/lib/apis/chats/index.ts:1300`) still fires. `collectErrors` (`e2e/agent-fixtures.ts:36-59`) counts both. The client side is a separate follow-up.

## What Changes

- **404 when the update step finds no row.** When the chat update step (`Chats.update_chat_by_id`) finds no row, the route answers 404 with `ERROR_MESSAGES.NOT_FOUND`. The check comes right after that step, before the variables step.
- **Nothing more for that chat.** The route then neither runs the variables step, nor reconciles messages, nor publishes `CHAT_UPDATED`.
- **Unchanged**:
  - a successful update;
  - the 401 for a chat the caller does not own, or that is already gone at the ownership check;
  - the variables step's `or chat` fallback.
- **Non-goals**:
  - **The client.** Teaching the autosave to tolerate this 404 is a separate change. That change must not treat the 404 as a reliable "deleted" signal. The model returns `None` for a swallowed write error too, such as a SQLite lock under load, and the route answers 404 for both.
  - **The later window.** A chat deleted after the update step but before the variables step, or before reconcile or publish, is not covered (see the concurrency pack in tasks.md).

## Triage

- Issue type: bugfix
- Fixture level: compact. A public status code changes and a race is involved, which are expanded triggers. Compact still holds: the change is one error branch, and the race is reproduced deterministically by a real delete inside a wrapper. `design.md` is omitted.
- Upstream suggested level: absent.
- Selected risk packs: error handling / contract; concurrency / ordering.
- Must preserve: the 200 path, the 401 at the ownership check, and the response shape.
- Evidence floor: red-then-green route tests, `make lint-scoped`, `make coverage-gate PART=backend` and `make smoke`.
- Blast radius: the one route. `routers/chats.py` is inherited and at its base length (2235 lines); `make lint-scoped` lets it shrink, not grow.

## Capabilities

### New Capabilities

- `chat-update-vanished`: the chat update route's answer when the chat disappears before its update writes it.

## Impact

- `backend/open_webui/routers/chats.py` (`update_chat_by_id`).
- New `backend/open_webui/test/routers/test_chat_update_vanished.py`.
