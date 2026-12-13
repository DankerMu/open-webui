## Facts found before the work (2026-12-13)

- **The route** (`routers/chats.py:1353-1394`):
  - `chat = await Chats.get_chat_by_id_and_user_id(id, user.id, db=db)`; with none, 401 `ACCESS_PROHIBITED` (`else` `:1390`, `raise` `:1391-1394`, with a magic trailing comma).
  - Then `chat = await Chats.update_chat_by_id(id, form_data.chat, db=db, touch=touch)` (`:1364`).
  - If `variables` is set, `chat = await Chats.update_chat_variables_by_id(...) or chat` (`:1365-1374`).
  - Then it reads `chat.chat` (`:1378`), reconciles messages when `history.messages` is non-empty, publishes `CHAT_UPDATED` with `chat.title`, and returns `ChatResponse`.
  - `publish_event` is imported by name (`:11`), so `open_webui.routers.chats.publish_event` can be monkeypatched with an async spy (precedent `test_models_access_update.py:347`).
- **The model** (`models/chats.py:717-756`):
  - `Chats.update_chat_by_id` returns `None` when `session.get` finds no row (`:734-735`), and on any exception (`:755-756`).
  - The route cannot tell those apart and answers 404 for both. That is an inherited conflation, stated as a risk; the model is not changed, and no test pins the exception case.
- **The harness's sessions.**
  - `DATABASE_ENABLE_SESSION_SHARING` is false by default (`env.py:362`), and the harness does not set it. So `get_async_db_context(db)` (`internal/db.py:516-523`) ignores the request's `db`, and every `Chats.*` call opens and closes its own session.
  - SQLite runs with WAL (`env.py:326`) and `busy_timeout` 5000 (`env.py:338`).
  - So a delete through `Chats.delete_chat_by_id(id)` inside the request succeeds, and the original update then finds no row.
- **Deleting for real.** `Chats.delete_chat_by_id(id, db=None)` (`models/chats.py:2481`) deletes the row, its messages and its shares, and clears `AutomationRun.chat_id`. It returns `False` on a swallowed exception.
- **Server errors in tests.** `main.py` has no catch-all exception handler, and `get_client()` raises server exceptions. Before the change, the red case's request therefore raises `AttributeError` rather than returning a 500. To observe the status, the red cases use `closing(TestClient(get_client().app, raise_server_exceptions=False))` (precedent `test_ocu_resource_grants.py:131`).
- **The ratchet.** `routers/chats.py` has 2235 lines at base `2a960a5` and now. `scripts/lint-scoped.sh` fails a modified inherited file that grows.
  - **Both raises on one line, no trailing comma.** The 401 moves to an early `if not chat:` guard, and the 404 is added. Both raises are written on one line without a trailing comma, so ruff keeps them on one line:
    - `raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail=ERROR_MESSAGES.ACCESS_PROHIBITED)`;
    - `raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=ERROR_MESSAGES.NOT_FOUND)`.
  - **The result** is about 2233 lines. A trailing comma on either raise makes the file grow and fails `make lint-scoped`.
- **The test harness.** `open_webui.test.ocu_harness` provides `_insert_user`, `_insert_chat`, `_session_headers` and `get_client`. The wrapper pattern is `_wrap_failing` in `test_chat_sandbox_cleanup.py:136-143`.

## 1. Answer 404 for a chat deleted before its update writes it

- [ ] 1.1 **Tests first, shown red.** New file `backend/open_webui/test/routers/test_chat_update_vanished.py`. Cases marked (red) fail before the change; (guard) cases pass before and after.
  - **(red) Deleted between the ownership check and the update.**
    - **The wrapper.** Monkeypatch `Chats.update_chat_by_id` with:
      ```python
      async def wrapped(id, chat, db=None, *, touch=True):
          assert await Chats.delete_chat_by_id(id) is True
          return await original(id, chat, db=db, touch=touch)
      ```
      The delete is called without the request's `db`.
    - **The request** carries `history.messages`.
    - **The asserts**:
      - the answer is 404, its JSON `detail` is `ERROR_MESSAGES.NOT_FOUND`, and the chat is gone;
      - async spies record no `CHAT_UPDATED` from `open_webui.routers.chats.publish_event`, and no call to `Chats.reconcile_messages_by_chat_id`.
  - **(red) The same, with `variables` set.** A spy on `Chats.update_chat_variables_by_id` records no call. This pins the 404 before the variables step.
  - **(guard) A normal update** with `history.messages` answers 200 with the new title, reconciles once, and publishes `CHAT_UPDATED` once.
  - **(guard) A chat that is gone, or another user's,** before the ownership check still answers 401 `ACCESS_PROHIBITED`.
- [ ] 1.2 **The change.**
  - `update_chat_by_id` raises 401 early with `if not chat:`.
  - Right after `Chats.update_chat_by_id` (`:1364`), and before the variables step, it raises 404 `ERROR_MESSAGES.NOT_FOUND` when the result is `None`.
  - Both raises are one line without a trailing comma (see facts).
  - The variables step keeps `or chat`.
  - `routers/chats.py` does not grow.
- [ ] 1.3 **Gates**:
  - the new test module, three times;
  - `make lint-scoped`, `make fmt-check` and `make coverage-gate PART=backend`;
  - `make smoke`. It proves the router loads; `smoke/api.hurl` does not call `POST /api/v1/chats/{id}`, so it does not exercise this branch.

## Risk packs

- **Error handling / contract**: selected. 1.1's red cases cover the switch from a 500 with a plain-text body to a JSON 404. A swallowed model write error also answers 404, and the proposal's non-goal records that.
- **Concurrency / ordering**: selected.
  - **Covered**: the red cases reproduce the delete-before-update race deterministically.
  - **Residual, out of scope**: a chat deleted after the update step but before the variables step, reconcile or publish. There, `or chat` keeps the earlier model, so the route may reconcile messages for a vanished chat and publish `CHAT_UPDATED`. It answers 200.
- **Auth**: not selected. The ownership check is unchanged, and the 401 guard pins it.
- **Persistence, format, migration**: not selected, because none is touched.
