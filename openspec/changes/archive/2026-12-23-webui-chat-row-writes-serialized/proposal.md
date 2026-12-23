# Writes to one chat row keep each other's changes (#1269)

Issue type: bugfix
Fixture level: expanded (persisted state, concurrency, a critical path: `backend/open_webui/models/chats.py`)
Upstream suggested level: absent
Blast radius: every save through `Chats` of a chat's messages, params or title passes through the six changed methods; a wrong lock loses writes or stops a chat's saves for good
Selected risk packs: Concurrency / shared state / ordering, Error handling / rollback / partial outputs, Legacy compatibility, Resource limits, Documentation
Evidence floor: the new backend tests red before and green after; `make test-backend`; `make coverage-gate PART=backend`; `make smoke`; `make lint-scoped`

## Why

A chat's messages, params and title live in one JSON column. Six methods of `Chats` change it by reading the row, changing the JSON and writing the whole JSON back. On PostgreSQL they read with a row lock (`with_for_update`). On SQLite they take no lock, so two of them can read the same JSON and the later commit removes the earlier one's change.

Reproduced (`.run/queue/1269/probe-backend.txt`): a params update reads the row; the reply save commits the reply's text; the params update commits. The row then holds the reply with no text and `done: false`. That is the state behind the CI failure of `e2e/ocu-image-placeholder.e2e.ts:274` (the first reply empty after a reload): after a first send the page writes the chat twice within about half a second (the params save once the id is adopted, then the controls autosave), while the backend saves the reply (`.run/queue/1269/probe-page-writes.log`).

Who meets it: the harness and CI (SQLite). The LAN deployment runs PostgreSQL, where the row lock already orders these writes.

## What changes

The six methods that take the row lock on PostgreSQL also run one at a time per chat inside the backend process, on every database.

- A new module `backend/open_webui/models/chat_row_write.py`: a decorator `serialized_by_chat` (a lock per chat id, in this process) and `chat_row_for_update` (the row read the six methods share: re-read, row-locked on PostgreSQL).
- `backend/open_webui/models/chats.py`: the six methods take the decorator and read the row through the helper. Nothing else in them changes.

## Decisions (mine, revisable)

- **Fix the backend, not the case.** The case could wait for the page's two writes before it reloads, but the lost update would stay in the product on SQLite and would return in the next case that reloads early.
- **A lock in the process, not a database lock.** SQLite has no row lock. Opening the write transaction before the read (`BEGIN IMMEDIATE`) would need the driver's transaction control changed for every session of the application. A lock per chat id around the six methods is local and can be read in one place. Its limit: several worker processes on SQLite are not ordered (the default and the deployment run one worker; PostgreSQL has the row lock).
- **On every database, not only SQLite.** One rule and no dialect branch. On PostgreSQL the row lock already orders the same six methods, so writers of one chat wait for each other there today.
- **The row read moves into the new module.** `chats.py` is at the ratchet's base (2697 lines) and may not grow; six decorator lines and an import need room. The six reads are the same six lines each; the helper replaces them with one line each.
- **No timeout on the lock.** A write waits as long as the write before it takes, as on PostgreSQL (`lock_timeout` is off by default).

## Stated limits

- **Several processes on SQLite** are not ordered by this change.
- **The repair on read** (`get_chat_by_id`, `get_chat_by_id_and_user_id` write the JSON back when they repaired or sanitized it) takes no lock on any database. It writes only for a row that needs a repair. Not changed.
- **The sub-agent and timer writers** (three blocks in `utils/subagents.py` and `utils/timers.py` that add messages to a parent chat) are not ordered against the six on SQLite. On PostgreSQL the row lock orders them. Not changed: they are another pair of writers than the issue's, no failing run of them is on record, and no test drives those flows, so a lock added there would nest inside `_parent_locks` in code this change could not exercise.
- **The page's second write** after a first send (the controls autosave repeats the params save, because the page has no loaded chat to compare with yet) is redundant and stays. With ordered writes it loses nothing.
- **Not reentrant.** A serialized method must not call another one for the same chat: it would wait for itself. None does today (read for each of the six). The same rule already holds for the PostgreSQL row lock; the comment in `add_message_files_by_id_and_message_id` records it.
- **No browser case.** The order between the page's writes and the backend's save cannot be forced from a browser case without changing the backend; the backend tests force it at the session's commit.
