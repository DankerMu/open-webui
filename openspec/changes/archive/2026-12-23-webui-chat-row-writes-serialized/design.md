# Design

**Change surface**

- New `backend/open_webui/models/chat_row_write.py`:

  ```python
  """How a chat row is taken for a read-modify-write of its JSON (#1269)."""

  _locks: weakref.WeakValueDictionary[str, asyncio.Lock] = weakref.WeakValueDictionary()


  def serialized_by_chat(method):
      """Run `method(self, id, …)` alone among the serialized writes of chat `id` in this process.

      The methods read the chat's JSON, change it and write all of it back; two of them at once
      would each write over the other's change. PostgreSQL orders them by the row lock of
      `chat_row_for_update`; SQLite has none. Not reentrant: a serialized method must not call
      another one for the same chat. The registry keeps a lock only while a write uses or waits
      for it (after an exception, until its traceback is collected), so it does not grow with
      the number of chats.
      """

      @functools.wraps(method)
      async def wrapper(self, id, *args, **kwargs):
          lock = _locks.get(id)
          if lock is None:
              lock = _locks[id] = asyncio.Lock()
          async with lock:
              return await method(self, id, *args, **kwargs)

      return wrapper


  async def chat_row_for_update(session, model, id):
      """The row as stored now, row-locked until the commit where the database can (PostgreSQL)."""
      return await session.get(
          model, id, populate_existing=True, with_for_update=session.bind.dialect.name == 'postgresql'
      )
  ```

  The registry holds a lock only while a write uses or waits for it (weak values): it does not grow with the number of chats. Found during implementation: after an exception (or a cancellation) passes through the wrapper, asyncio keeps the traceback in a cycle with the finished task, and the traceback holds the lock until the cycle collector runs. The lock itself is released; only the object stays that long. W5 collects before it checks the registry.

- `backend/open_webui/models/chats.py`, six methods and one import, nothing else: `update_chat_by_id`, `update_chat_title_by_id`, `upsert_message_to_chat_by_id_and_message_id`, `delete_message_from_chat_by_id_and_message_id`, `add_message_status_to_chat_by_id_and_message_id`, `add_message_files_by_id_and_message_id`. Each gets `@serialized_by_chat`, and its six-line `session.get(Chat, id, populate_existing=True, with_for_update=…)` becomes `chat_item = await chat_row_for_update(session, Chat, id)`. The file shrinks (about 23 lines); it must not grow past 2697.
- New `backend/open_webui/test/models/test_chat_row_write.py`: W1 to W6 below.
- Docs: a decision record (see "Docs").

**The measured form**: `.run/queue/1269/probe-backend.txt`. The probe (`probe-test.py.txt`) holds the first writer between its read and its commit by replacing `open_webui.models.chats.get_async_db_context` with a context whose first session waits in `commit`. Unchanged code: the reply's text is lost (1 failed). With the lock wrapped around the two methods: both changes survive (1 passed).

**Must preserve**

1. Each method's result and its error handling (five return `None` on any exception; `add_message_files_by_id_and_message_id` raises). The decorator adds no `try`.
2. The row read: `populate_existing=True`, and `with_for_update` true on PostgreSQL only.
3. `update_chat_by_id` still accepts and uses the caller's session (`db`).
4. Writes of different chats do not wait for each other.
5. A method that raises or returns early releases the lock.
6. No serialized method calls another one for the same chat, directly or through `ChatMessages` or `backfill_messages_by_chat_id` (read for each; the code after the session block of `upsert…` and `delete…` runs inside the lock too).
7. `chats.py` does not grow; no other method of it changes.
8. Tests that replace these methods on `Chats` (`monkeypatch.setattr(Chats, name, …)`) keep working: the decorator is applied in the class body and `functools.wraps` keeps the names.

**Governing invariant**: after any two of the six methods of `Chats` ran for one chat in one process, in any overlap, the row holds both changes. The invariant is about these six; the other writers of the column are listed under "Sibling surfaces".

**Sibling surfaces**

- The callers (41 call sites: the chat routers, the middleware's reply saves, the socket handlers, tasks): unchanged; they call the same names with the same arguments (the wrapper takes `id` by position or by keyword).
- The other writers of the JSON column of an existing row, not serialized by this change (stated limits):
  - the repair on read in `get_chat_by_id` and `get_chat_by_id_and_user_id`;
  - three blocks outside `chats.py` that read the parent chat's JSON, add messages and write it back: `utils/subagents.py` (`process_pending_internal_messages`, and the block that posts a sub-agent's result into the parent chat) and `utils/timers.py` (`execute_due_timer`). On PostgreSQL each takes the row lock, so they are ordered against the six there. Among themselves they are ordered by `_parent_locks` (`utils/subagents.py`). On SQLite nothing orders them against the six.
- The inserts, imports and clones write new rows.
- **The existing registry `_parent_locks`** (`utils/subagents.py`, also used by `utils/timers.py`) is not reused, and the new one is not a copy of it: one of its holders, `process_pending_internal_messages`, keeps it for a whole processing step of a parent chat (the active-task check, the write, and the call of the chat completion handler for that chat), and the completion handler saves the chat through the six methods before it returns, so the six cannot take the same lock. It also keeps one lock per chat for the life of the process. The new registry is held for one write and drops idle locks.
- Writers of other columns of the row (`update_chat_variables_by_id`, tags, folder, archive, read marks): the ORM updates only the columns a method changed, so they do not write the JSON back.
- The PostgreSQL path: the row lock still exists and now nests inside the process lock (lock order: process lock, then row lock, in every method, so no cycle).
- The page: unchanged.

**Seams under test**: the six public methods of `Chats` against the harness database (SQLite), with the first writer held at its commit; the decorator and the helper directly for what the database cannot show (the PostgreSQL flag, the release after an exception, the registry).

**Required evidence**

| Id  | Case                                                                                                                                                                                                         | Expect                                                                                                                                                                                                                                 |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| W1  | A params update (`update_chat_by_id`) is held after its read; a reply save (`upsert_message…`, text and `done: true`) starts; then the update is released                                                    | The row holds the reply's text and `done: true`, and the params. Red before the change (the text is lost)                                                                                                                              |
| W2  | The reverse: the reply save is held after its read; the params update starts; release                                                                                                                        | The row holds both. Red before the change (the params are lost)                                                                                                                                                                        |
| W3  | One row per method of the six: `update_chat_by_id` (a params update) is held; the method starts for the same chat; it has not finished while the first is held; after the release the row holds both changes | Each row red before the change for a method without the decorator (the method finishes while the first is held). For `update_chat_by_id` itself the second call changes another key                                                    |
| W4  | A write of chat A is held; a write of chat B starts                                                                                                                                                          | B's write finishes while A's is held                                                                                                                                                                                                   |
| W5  | Decorator alone, on a small class: a method that raises                                                                                                                                                      | The exception reaches the caller; the next call for the same id runs; the registry is empty when no call is in flight (checked after the exception and its traceback are released: they hold the wrapper's frame and with it the lock) |
| W6  | `chat_row_for_update` with a recording session                                                                                                                                                               | `session.get(model, id, populate_existing=True, with_for_update=True)` for dialect `postgresql`, `with_for_update=False` for `sqlite`                                                                                                  |

The hold: replace `open_webui.models.chats.get_async_db_context` so that the first session entered after the hold is armed waits in `commit` until released (as the probe does). "Has not finished while held" is a bounded wait (`asyncio.wait(…, timeout=…)`), not a sleep followed by a guess; before the change the second write finishes inside it.

Commands: `make test-backend`, `make coverage-gate PART=backend` (the new module at 80% or more), `make smoke` (critical path), `make lint-scoped`, `make fmt-check`, `make anti-drift`, `make doc-gate`, `make decisions-verify`; `make verify-ui-ocu-repeat SPEC=ocu-image-placeholder.e2e.ts REPEAT=5` (the case of the CI failure; it passed before as well, so it shows only that nothing broke).

**Non-goals**: a database-level lock on SQLite; ordering across processes; the repair-on-read writers; removing the page's repeated params write; any change to what the methods write.

**Review focus**

1. Deadlock: can any path call a serialized method for a chat while it already holds that chat's lock (nested call, callback, `ChatMessages`, a caller-provided session)?
2. Is the lock held from before the read until after the commit in all six, and released on every exit?
3. Are the six the complete set of read-modify-write methods of the JSON column in `chats.py`, and are the writers left out (the repair on read; the sub-agent and timer blocks) stated as they are?
4. Do W1 to W3 fail on unchanged code for the right reason, and would W3 catch one method left without the decorator?
5. Is anything in the six methods changed beyond the decorator and the row read?

## Docs

- New decision record `docs/decisions/implemented/bug-fix/2026-12-23-chat-row-writes-serialized.md` (kind `bug-fix`): the problem with the measured order, the decision and the alternatives of `proposal.md`, the stated limits. `make decisions-verify` and `make doc-gate` pass.
- `AGENTS.md` and `CONTEXT.md`: not changed (no new command, no new invariant of the domain map; the critical-path list already names `models/chats.py`).
