# Tasks

## 1. Tests first (red on `main`)

- [x] 1.1 Extend `backend/open_webui/test/routers/test_resource_create_grants.py` (its module docstring now covers update too), reusing its `rows` fixture, `_admin`, `_post`, `_invited`, `_grants` and `_read`. Do not add a new module. The update cases use their own table of the column that fails, because the create table's `PROMPT.column` is `command`, and a `'\ud800'` command fails in the route's own `get_prompt_by_command` SELECT (`routers/prompts.py:284-285`) before any grant is written:

  | Resource | Update route                     | Failing column                              | Expected answer                                   |
  | -------- | -------------------------------- | ------------------------------------------- | ------------------------------------------------- |
  | calendar | `/api/v1/calendars/{id}/update`  | `name`                                      | `(500, 'Internal Server Error')`, through `_post` |
  | channel  | `/api/v1/channels/{id}/update`   | `name`                                      | `(400, {'detail': ERROR_MESSAGES.DEFAULT()})`     |
  | note     | `/api/v1/notes/{id}/update`      | `title`                                     | `(400, {'detail': ERROR_MESSAGES.DEFAULT()})`     |
  | prompt   | `/api/v1/prompts/id/{id}/update` | `name`; the body keeps the stored `command` | `(400, {'detail': ERROR_MESSAGES.DEFAULT()})`     |

  For each, add a route case **"an update whose row write fails keeps the row and its grants"**:
  1. Create the resource through its create route with the grants `[_read(<an invited user's id>)]`, and record its stored failing column and `_grants`.
  2. Post its update route with `PUBLIC` and the failing column set to `'\ud800'`, which the database cannot bind. On `main` the grants are committed in their own session first, then the row's commit fails.
  3. Assert the expected answer from the table, and that the stored failing column and `_grants` equal what step 1 recorded.

  The channel update form is `ChannelForm` (no `type`). On `main` each case is red, because the grants are `PUBLIC` after the failed update. Save the run as `.run/queue/1211/red.log`.

- [x] 1.1b A store case on group 41's `isolated` engine with session sharing on, directly after `test_a_failed_grant_write_on_prompt_create_rolls_the_shared_session_back` (`test_resource_create_grants.py:294-300`): **"a failed prompt update rolls back the shared session"**.
  1. `await _tables(session)` (the `isolated` engine creates only the `Model` and `AccessGrant` tables, `test_models_write_transaction.py:186`, so without this the seed fails for the wrong reason). Seed with `await _insert(PROMPT, [_read('other')], session)`; the stored command is `'created'`. Take `_state(sessions, PROMPT)` before the update.
  2. On the shared session, call `Prompts.update_prompt_by_id(id, PromptForm(command=<stored>, name='\ud800', content='', access_grants=PUBLIC), 'owner', db=session)`.
  3. Assert the result is `None`, `_state(sessions, PROMPT)` equals the state taken before (grant ids change if the grants are replaced), and `_usable(session)` is `'usable'`.

  On `main` this is red: the failed commit is not rolled back, so the session raises `PendingRollbackError`. It is the only case on the sharing-on side.

- [x] 1.2 A route case per resource: **"a valid update stores the row and its new grants together"**. Update the name to a new unique value with `PUBLIC`, and assert the stored name and `_grants` both changed. Green on `main` and after.
- [x] 1.3 A prompt case: **"a prompt update's history snapshot records the new grants"**. After a valid `/api/v1/prompts/id/{id}/update` with `PUBLIC`, the history entry named by the response's `version_id` (`is_production` defaults to true) has `snapshot['access_grants']` holding the `PUBLIC` grants. Do not pick the newest entry by `created_at`: it is in seconds and ties with the create. Green on `main` (the grants are committed before the read today). It guards the read move in 2.2: without that move the fix makes this red.
- [x] 1.4 No case may reach `Models.sync_models` or `delete_all_models`. The `rows` fixture's cleanup already removes prompt history and grants through `Prompts.delete_prompt_by_id` (`prompts.py:670-671`).

## 2. Fix

- [x] 2.1 `calendar.py:384`, `notes.py:362`, `channels.py:847`: add `commit=False` to the `set_access_grants` call. Keep the calls on one line: with `, commit=False` they are 119 columns (`calendar.py:384`) and 113 (`channels.py:847`), and neither file may grow (`wc -l` before and after).
- [x] 2.2 `prompts.py` `update_prompt_by_id`: add `commit=False` at `:520` (the call then needs wrapping; this file is 723 lines), move `current_access_grants = await self._get_access_grants(prompt.id, db=session)` from `:521` to directly after `await session.commit()`, and in the `except Exception:` add the session rollback before `return None`. `session` may be unbound if opening the session failed, so follow the shape #1200 used in `insert_new_prompt`: open the session outside the `try`, or guard the rollback.
- [x] 2.3 Leave `update_prompt_by_command` unchanged (dead code, out of scope).
- [x] 2.4 Green run: `.run/queue/1211/green.log`. Then run the whole of `test_resource_create_grants.py`, `test_resource_write_transaction.py` and the prompt and note router test modules that exist (`ls backend/open_webui/test/routers | grep -E 'prompt|note|channel|calendar'`), and save the output.

## 3. Verification

- [x] 3.1 `make lint-scoped`; `make coverage-gate PART=backend`; `make fmt-check`; `make anti-drift`.
- [x] 3.2 `make smoke` against a dev stack restarted after the change (`make dev-stop && make dev-bg`). Smoke does not reach the failure paths; the route tests do.
- [x] 3.3 `wc -l` of the four model files before and after.

## Risk packs

- Transaction: one commit per update; `commit=False` flushes in the caller's session (tasks 1.1, 2.1, 2.2).
- Compatibility: valid updates, grant-less updates and the notes early return keep their behaviour (1.2, must-preserve list).
- Error handling: the prompt rollback, and the statuses the routes already answer (1.1, 1.1b, 2.2).
- Concurrency, schema, authorization, dependencies, configuration: not touched.
