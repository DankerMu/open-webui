# Tasks

## 1. Tests first (red on `main`)

- [x] 1.1 In `backend/open_webui/test/routers/test_resource_create_grants.py`, add the cases below.
  - **Failure injection.** Add a context-manager helper that registers a SQLAlchemy `before_cursor_execute` listener, as `test/ocu_harness.py:155-159` and `test_ocu_skills.py:485-491` do. It raises `RuntimeError('injected note delete failure')` only when `statement.lstrip().upper().startswith('DELETE FROM NOTE WHERE')` and the parameters carry the note's id. It counts its hits.
    - Remove the listener (`event.remove`) in a `finally` inside the test body, before teardown. The `rows` cleanup deletes notes through the same method and ignores the result.
    - Do not patch `Notes.delete_note_by_id` or the `AsyncSession` class.
  - **Route case: "a failed note delete answers 400, publishes nothing and keeps the note's grants and pins".**
    1. As `admin = _admin(rows)`, create the note with `_made(rows, NOTE, admin, invited)`, so it has `[_read(invited)]`.
    2. Pin it once with `POST /api/v1/notes/{id}/pin`; the route toggles.
    3. Monkeypatch `open_webui.routers.notes.publish_event` to record calls (filter on `EVENTS.NOTE_DELETED`, since pin publishes too).
    4. With the listener on `open_webui.internal.db.async_engine.sync_engine`, send `get_client().request('DELETE', f'/api/v1/notes/{id}/delete', headers=_session_headers(admin.id))`, as the matrix does at `:273`.
    5. Assert 400 with `ERROR_MESSAGES.DEFAULT()`, no `NOTE_DELETED`, the listener hit once, `_row` unchanged (title and grants), and the pin row still present via `_all(select(PinnedNote.id).filter_by(note_id=id))`.

    On `main` it is red on the status, the event and the grants. The pin survives on `main` too, because its uncommitted delete is discarded.

  - **Store case** on the `isolated` engine with sharing on, after the (#1211) prompt rollback case:
    1. Add `PinnedNote.__table__` to `_tables` (`:408-418`); `isolated` creates only `Model` and `AccessGrant`.
    2. Seed the note with a grant and one pin: `session.add(PinnedNote(id=_unique('pin'), user_id='owner', note_id=note.id, created_at=0)); await session.commit()`. Read the before values after that commit.
    3. With the listener on `session.bind.sync_engine`, assert `Notes.delete_note_by_id(id, db=session)` returns `False` and the listener hit once.
    4. Assert `_state` and `select(PinnedNote.id)` equal their values before.

    On `main` it is red because the grant is gone from `_state`: with sharing on, `revoke_all_access` commits on the given session. `_state` and the pin read share the `StaticPool` connection, so without the fix's rollback they would still see the uncommitted grant and pin deletes; that is what proves the rollback. `_usable` alone would not catch it.

  - **Success case: "a note delete removes the note, its pins and its grants".** As the owner, with no listener, it answers 200 `true`, records one `NOTE_DELETED`, and leaves no note row, pin or grant. It is green on `main`.

  Save the red run as `.run/queue/1220/red.log`.

## 2. Fix

- [x] 2.1 In `models/notes.py` `delete_note_by_id`, open the session outside the `try`. Pass `commit=False` to `revoke_all_access`, keep the single `commit`, and call `await db.rollback()` in the `except` before `return False`.
- [x] 2.2 In `routers/notes.py` `delete_note_by_id`, if the model returns a falsy result, raise `HTTPException(400, ERROR_MESSAGES.DEFAULT())` before `publish_event`. The existing `except` already maps to the same 400, so a raise inside the `try` is caught and re-raised as the same answer; either placement is fine if the answer and the absence of the event are as tested.
- [x] 2.3 Green: `green.log`, then the whole module (`module.log`), including the note authorization matrix.

## 3. Verification

- [x] 3.1 `make lint-scoped`, `make fmt-check`, `make anti-drift`, `make coverage-gate PART=backend`.
- [x] 3.2 `make smoke` against the dev stack, restarted after the change, then `make dev-stop`.

## Risk packs

- Transaction: one commit for the grants, pins and note (1.1 route and store cases, 2.1).
- Error handling: 400 and no event on failure; rollback with sharing on (1.1, 2.1, 2.2).
- Compatibility: the success path and the matrix (1.1 success case, 2.3).
