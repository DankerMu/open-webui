---
id: 2026-12-23-chat-row-writes-serialized
title: Writes to one chat row keep each other's changes
kind: bug-fix
status: implemented
date: 2026-12-23
supersedes: none
references: 'https://github.com/DankerMu/open-webui/issues/1269; openspec/changes/archive/2026-12-23-webui-chat-row-writes-serialized'
---

# Writes to one chat row keep each other's changes

## Problem

A chat's messages, params and title live in one JSON column. Six methods of `Chats` (`backend/open_webui/models/chats.py`) change it. Each reads the row, changes the JSON and writes the whole JSON back:

- `update_chat_by_id`
- `update_chat_title_by_id`
- `upsert_message_to_chat_by_id_and_message_id`
- `delete_message_from_chat_by_id_and_message_id`
- `add_message_status_to_chat_by_id_and_message_id`
- `add_message_files_by_id_and_message_id`

On PostgreSQL they read with a row lock (`with_for_update`), which orders them. On SQLite they take no lock. Two of them can read the same JSON, and the later commit removes the earlier one's change (#1269).

Measured on `main` with the harness SQLite database. A params update read the row. The reply save then committed the reply's text. Then the params update committed. The row held the reply with no text and `done: false`. The page meets this order after a first send. It writes the chat twice within about half a second: the params save once the chat id is adopted, then the controls autosave. Meanwhile the backend saves the reply. A reload then shows the first reply empty. This is the CI failure of `e2e/ocu-image-placeholder.e2e.ts`.

The harness and CI run SQLite. The LAN deployment runs PostgreSQL, where the row lock already orders these writes.

## Decision

Decided by the orchestrator under the owner's delegation. Revisable.

- **The rule.** The six methods run one at a time per chat inside the backend process, on every database. A save that starts while another save of the same chat is between its read and its commit waits for that commit. Then it reads the row again. Saves of different chats do not wait for each other.
- **The module.** `backend/open_webui/models/chat_row_write.py` holds the rule.
  - `serialized_by_chat` is a decorator. It keeps one `asyncio.Lock` per chat id in a `weakref.WeakValueDictionary`. The registry keeps a lock only while a write uses or waits for it (after an exception, until its traceback is collected). It does not grow with the number of chats.
  - `chat_row_for_update(session, model, id)` is the row read the six methods share: a fresh read (`populate_existing=True`), row-locked on PostgreSQL only.
- **The change in `chats.py`.** The six methods take the decorator in the class body. Each reads the row through the helper in place of its six-line `session.get`. Nothing else in them changes: the results, the error handling and the caller's session of `update_chat_by_id` stay. The file falls from 2697 to 2674 lines.
- **Fix the backend, not the case.** The case could wait for the page's two writes before it reloads. The lost update would stay in the product on SQLite. It would return in the next case that reloads early.
- **A lock in the process, not a database lock.** SQLite has no row lock. Opening the write transaction before the read (`BEGIN IMMEDIATE`) would change the driver's transaction control for every session of the application. A lock per chat id around the six methods is local and can be read in one place.
- **On every database, not only SQLite.** One rule and no dialect branch. On PostgreSQL the row lock already orders the same six methods. The process lock is taken first and the row lock second, in every method, so the two cannot form a cycle.
- **No timeout on the lock.** A write waits as long as the write before it takes, as on PostgreSQL, where `lock_timeout` is off by default.
- **The existing `_parent_locks` is not reused.** It lives in `utils/subagents.py`, and `utils/timers.py` uses it too. `process_pending_internal_messages` holds it for a whole processing step of a parent chat. That step calls the chat completion handler, which saves the chat through the six methods before it returns. The six cannot take the same lock. It also keeps one lock per chat for the life of the process.

The tests are in `backend/open_webui/test/models/test_chat_row_write.py`. They hold the first writer between its read and its commit. They replace `get_async_db_context` in `open_webui.models.chats` with a context whose first session waits in `commit` until released.

| Case | What it does                                                                                                                  | Expect                                                                                       |
| ---- | ----------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| W1   | a params update is held; a reply save starts; release                                                                         | the row holds the reply's text, `done: true` and the params                                  |
| W2   | the reply save is held; a params update starts; release                                                                       | the row holds both                                                                           |
| W3   | one row per method of the six: a params update is held; the method starts for the same chat                                   | the method has not finished while the first is held; after the release the row holds both    |
| W4   | a write of chat A is held; a write of chat B starts                                                                           | B's write finishes while A's is held                                                         |
| W5   | the decorator on a small class: a call that raises while a second call for the same id waits                                  | the exception reaches the caller; the waiting call runs; the registry is empty afterwards    |
| W6   | `chat_row_for_update` with a recording session                                                                                | `with_for_update=True` for `postgresql`, `False` for `sqlite`, `populate_existing=True`      |
| W7   | the decorator on a small class: a call holds the lock, a second waits; cancel the waiter then the holder, or the holder alone | both end cancelled and the next call runs, or the waiter runs; the lock is not left acquired |

On unchanged code W1 lost the reply's text and W2 lost the params. Every W3 row finished while the first write was held, and a change was then lost. W4 passed.

## Alternatives considered

- **Make the case wait for the page's writes before it reloads.** Rejected. The lost update stays in the product on SQLite and returns in the next case that reloads early.
- **A database lock on SQLite (`BEGIN IMMEDIATE`).** Rejected. It needs the driver's transaction control changed for every session of the application.
- **Lock only on SQLite.** Rejected. A dialect branch for a rule PostgreSQL already enforces by the row lock. One rule on every database is simpler to read and to test.
- **Reuse `_parent_locks`.** Rejected. Its holder saves the chat through the six methods while it holds it, so the six would wait for themselves.
- **Keep the six reads in `chats.py` and add the decorator only.** Rejected. `chats.py` is at the ratchet's base (2697 lines) and may not grow. The six reads were the same six lines each. The helper replaces them with one line each.

## Consequences

- **Several worker processes on SQLite** are not ordered by this change. The default and the deployment run one worker. PostgreSQL has the row lock.
- **The repair on read is not ordered.** `get_chat_by_id` and `get_chat_by_id_and_user_id` write the JSON back when they repaired or sanitized it. They take no lock on any database. They write only for a row that needs a repair.
- **The sub-agent and timer writers are not ordered against the six on SQLite.** Three blocks add messages to a parent chat: two in `utils/subagents.py` and `execute_due_timer` in `utils/timers.py`. On PostgreSQL the row lock orders them. No failing run of them is on record, and no test drives those flows.
- **The page's second write after a first send stays.** The controls autosave repeats the params save, because the page has no loaded chat to compare with yet. It is redundant. With ordered writes it loses nothing.
- **Not reentrant.** A serialized method must not call another one for the same chat: it would wait for itself. None does today. The same rule already holds for the PostgreSQL row lock. The comment in `add_message_files_by_id_and_message_id` records it.
- **A lock held by a raised exception is freed by the cycle collector.** When a serialized method raises out of a task, asyncio keeps the traceback in a cycle with the finished task. The traceback holds the wrapper's frame and with it the lock, until the cycle collector runs. W5 collects before it checks the registry. `add_message_files_by_id_and_message_id` raises on any error. The other five return `None` for an exception inside their `try`; a cancellation (`asyncio.CancelledError` is not an `Exception`) or an error outside the `try` passes through the wrapper. In every case the `async with` exits and releases the lock; only the lock object stays until the collector runs.
- **Session sharing can hold connections while saves wait.** With `DATABASE_ENABLE_SESSION_SHARING=true` (off by default; the deployment does not set it) a request in `update_chat_by_id` waits for the chat's lock while its session already holds a pooled connection. Many such requests queued on one chat could leave the holder, which opens its own session, without a connection until `DATABASE_POOL_TIMEOUT`. On PostgreSQL the wait for the row lock held a connection in the same way before this change.
- **The code after the commit runs inside the lock.** In `upsert_message_to_chat_by_id_and_message_id` that is the `chat_message` dual write; in `delete_message_from_chat_by_id_and_message_id` the backfill and the `chat_message` deletes. Later saves of the same chat wait for it. Nothing else changes.
- **No browser case.** The order between the page's writes and the backend's save cannot be forced from a browser case without changing the backend. The backend tests force it at the session's commit. `e2e/ocu-image-placeholder.e2e.ts` passed before as well, so its repeated run shows only that nothing broke.
