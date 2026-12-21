# Tasks

## 1. Tests first (red on `main`)

- [x] 1.1 In `backend/open_webui/test/routers/test_resource_create_grants.py`, add a route case **"a note update without access_grants keeps the note's grants"**, reusing the module's `rows` fixture and its `_admin`, `_invited`, `_made`, `_row`, `_raw` and `_unique`. Do not use `_update`, which always sends `access_grants`. Adjust the module docstring in one sentence.

  ```python
  admin, invited = _admin(rows), _invited(rows)
  resource_id = _made(rows, NOTE, admin, invited)
  before = _row(NOTE, resource_id)
  renamed = _unique('resource-update')
  response = _raw(admin, '/api/v1/notes/{}/update'.format(resource_id), {'title': renamed})
  assert before[1] == [(invited.id, 'read')]
  assert (response.status_code, _row(NOTE, resource_id)) == (200, (renamed, before[1]))
  ```

  On `main` this is red, because the grants are `[]` after the update. Save the run as `.run/queue/1213/red.log`.

- [x] 1.2 An update that sends `access_grants` is already covered by the existing `test_a_valid_update_stores_the_row_and_its_new_grants_together[note]` (`:230`), which posts a new title with `PUBLIC` and asserts `(200, (renamed, [('*', 'read')]))`. Add no new case.

## 2. Fix

- [x] 2.1 In `routers/notes.py` `update_note_by_id`, guard the `form_data.access_grants = await filter_allowed_access_grants(...)` statement (`:557-564`) with `if 'access_grants' in form_data.model_fields_set:`. Change nothing else.
- [x] 2.2 Green run: `.run/queue/1213/green.log`, then the whole module.

## 2b. Unify the duplicated permission blocks (owner decision)

- [x] 2.3 Before refactoring, add an authorization matrix to the same test module and run it on the unrefactored tree (`.run/queue/1213/matrix-before.log`, green).
  - **Feature setting.** Bind the `denied` fixture from `test_models_access_update` by name (as `isolated` is bound at `test_resource_create_grants.py:27`). Set `denied[('features', 'notes')] = False` for the 401 row and `True` for the others. Do not write the stored `user.permissions` row, which the dev server and `make smoke` share.
  - **Callers.** The non-admin caller is a user from `_invited` (no groups, so the override decides).
  - **Rows:**
    1. **401 `UNAUTHORIZED`** for all 11 routes with `features.notes` off. On the 8 `{id}` routes, send a missing id, which shows the 401 comes before the 404.
    2. **404 `NOT_FOUND`** on the 8 `{id}` routes for a missing id.
    3. **403 `DEFAULT()`** on the 8 `{id}` routes for an existing note of another user with no grant, which shows the 404 comes before the 403.
    4. **Read-grant row.** Use a note from `_made(rows, NOTE, admin, invited)`, where the invited user holds only a read grant. As that user, update, access/update and delete answer 403 `DEFAULT()`; get, GET chat, chats, POST chat and pin answer 200. This catches a helper call with the wrong permission. `Notes.delete_note_by_id` removes pins, and the hidden chats belong to the invited user, whom `rows` deletes.
- [x] 2.4 Add two module-private helpers to `routers/notes.py`:
  - `_check_notes_feature(user, db)`, used in all 11 routes in place of the byte-identical 401 block. In `get_note_chat_by_id`, keep its log line (`:314`) above the call.
  - `_get_note_with_access(id, user, permission, db)`, used in the 8 `{id}` routes in place of the 404 + 403 sequence:
    - `'read'` for get, GET chat, chats, POST chat and pin;
    - `'write'` for update, access/update and delete.

    The nested `and (not …)` shape at `:273-284` means the same as the flat one and merges too. `get_note_by_id` keeps its own `write_access` computation after the call.

  Do not change any other module.

- [x] 2.5 Run `make anti-drift`. If it is still at or above 3% after 2.4, apply only these two further helpers in the same behaviour-preserving way, and no other unification:
  - `_create_note_chat(note, user, db)`: the byte-identical hidden-chat create tails of GET and POST `/{id}/chat` (`:363-394`, `:487-520`), including the error log, the 400 and the info log.
  - `_normalized_note_chat(chat, note, db)`: the params and system rewrite at `:341-361` and `:431-451`. It returns `await Chats.update_chat_by_id(...) or chat` when the params changed.
- [x] 2.6 The matrix and the whole module are green after the refactor (`matrix-after.log`, `module.log`). `make anti-drift` is under 3%. `wc -l routers/notes.py` is lower than on `main` (755).

## 3. Verification

- [x] 3.1 `make lint-scoped`; `make coverage-gate PART=backend`; `make fmt-check`; `make anti-drift`.
- [x] 3.2 `make smoke` against the dev stack, restarted after the change (`make dev-stop && make dev-bg`).

## Risk packs

- Compatibility: requests that send `access_grants` behave exactly as before (`test_a_valid_update_stores_the_row_and_its_new_grants_together[note]`); the web UI always sends it.
- Authorization: the filter still runs on every request that sends grants; a request without grants writes none. The refactored permission checks keep every route's 401/403/404 answers and their order (2.3–2.6).
- Schema, concurrency, dependencies: not touched.
