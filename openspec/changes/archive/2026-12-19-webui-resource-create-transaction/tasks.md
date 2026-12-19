## 1. A new calendar's, channel's, note's or prompt's row and grants are written in one transaction (#1200)

Facts found before the work (2026-12-18, `main` at `4c9f11c829`), which the tasks below rest on.

- **The grant write.** `AccessGrants.set_access_grants` (`backend/open_webui/models/access_grants.py:442-474`) opens `get_async_db_context(db)` and commits at `:473`. With `commit=False` it uses the caller's session as is (`nullcontext(db)`, `:454`) and only flushes. `get_async_db_context` (`internal/db.py:517-523`) reuses a passed session only when `DATABASE_ENABLE_SESSION_SHARING` is on, which is off by default.
- **The four inserts.**
  - `insert_new_calendar` (`models/calendar.py:343-363`): `db.add(cal)` `:359`, commit `:360`, grants only `if form_data.access_grants is not None` `:361-362`. No `try`.
  - `insert_new_channel` (`models/channels.py:343-377`): for `group` and `dm` it adds the memberships (`:363-373`), then `db.add(new_channel)` `:374`, commit `:375`, grants `:376`. No `try`.
  - `insert_new_note` (`models/notes.py:167-187`): `db.add` `:184`, commit `:185`, grants `:186`. No `try`.
  - `insert_new_prompt` (`models/prompts.py:112-175`): inside a `try`, `session.add` `:133`, commit `:134`, grants `:136-141`, then the first history entry (`PromptHistories.create_history_entry`, which commits on its own) and a `version_id` commit at `:170`. The `except` logs and returns `None` (`:173-175`).
- **The routes and their answer when the insert fails.**
  - `POST /api/v1/calendars/create` (`routers/calendar.py:112-134`): gated by `check_calendar_permission`, which needs `calendar.enable` (`:37-49`). No `try`, so the exception becomes a 500. The harness `TestClient` (`test/ocu_harness.py:67`) re-raises server exceptions.
  - `POST /api/v1/channels/create` (`routers/channels.py:296-370`): gated by `check_channels_access` (`channels.enable`, `:141-143`). The insert at `:344` is inside a `try` that answers 400 `DEFAULT`. The DM create in `get_dm_channel_by_user_id` (insert at `:263`) has the same `try`.
  - `POST /api/v1/notes/create` (`routers/notes.py:206-245`): the insert at `:231` is in a `try` that answers 400 `DEFAULT`. An admin passes the `features.notes` gate.
  - `POST /api/v1/prompts/create` (`routers/prompts.py:143-196`): `None` answers 400 `DEFAULT`; a command already stored answers 400 `COMMAND_TAKEN`.
  - Each route runs `filter_allowed_access_grants`, which strips only `anyone`-type grants and then returns an admin's user-type grants as they are (`utils/access_control/__init__.py:236-250`).
- **Other callers.** `tools/builtin.py:1329` inserts a note without `db` and with `access_grants=[]`, so its grant write cannot fail on a principal. The DM create sends no grants.
- **No existing tests.** None of the four create routes has a test (`grep` finds them only in `test/routers/__snapshots__/routes.json`), and `make smoke` does not reach them.
- **Test seams that do not carry over.** `rows` in `test_resource_write_transaction.py:82-100` is keyed to users, knowledge, Skill and tool only. `isolated` creates only the model and grant tables (`test_models_write_transaction.py:186-188`); a scenario creates its own tables on the isolated connection, as `_seed` does (`test_resource_write_transaction.py:274-283`). `delete_channel_by_id` does not delete `channel_member` rows (`models/channels.py:912-917`); `delete_prompt_by_id` deletes the prompt's history and grants. `channels.enable` defaults to False (`config.py:2042`).
- **The precedent and its test seams.** PR #1195 (#1193) and `backend/open_webui/test/routers/test_resource_write_transaction.py`:
  - the failing grant `BAD` (principal `\ud800`, which the database cannot bind) and `_raw` from `test_models_write_transaction`;
  - `PUBLIC` and `_read` from `test_models_access_update`;
  - group 41's `isolated` fixture, which runs a scenario on an isolated engine with session sharing on;
  - a `rows` fixture that deletes every row and grant a case wrote.
- **The sizes.** `models/calendar.py` 878 lines and `models/channels.py` 1009 lines may not grow (AGENTS.md note 4). `models/prompts.py` has 722 and `models/notes.py` 437.

- [x] 1.1 **Tests first.** Add `backend/open_webui/test/routers/test_resource_create_grants.py`. Import only `_admin`, `_all`, `BAD`, `_raw`, `PUBLIC`, `_read`, `isolated` and `_usable` from the existing modules; write a new cleanup fixture for this module. It yields a dict with a `'users'` list, which `_admin` appends to (`test_resource_write_transaction.py:110-113`) and the invited user joins. Each route case calls the route as an administrator.
  - **Cleanup.** The fixture deletes every calendar, channel (with its `channel_member` rows, deleted explicitly), note and prompt (through `delete_prompt_by_id`) that a case wrote, with their grants, and the users it inserted. A row found by name is added to the cleanup before any assertion, so a red run leaves nothing in the shared harness database.
  - **Feature flags.** The cases enable `calendar.enable` and `channels.enable` for their duration. Afterwards each is restored as `test_images_aspect_ratio.py:40-58` does: `Config.delete` if the row was absent, `Config.upsert` of the old value otherwise.
  - **Route: a failed grant write stores nothing.** Red before the change. For each of calendar, channel (`group`, with one other user in `user_ids`), note and prompt, create with grants `[*PUBLIC, BAD]` under a unique name. Assert:
    - the answer: the calendar answers 500, sent through `closing(TestClient(get_client().app, raise_server_exceptions=False))` with the body encoded as `_raw` does it (`content=json.dumps(body).encode('ascii')` and `Content-Type: application/json`, because httpx cannot encode the lone surrogate in `BAD`, `test_models_write_transaction.py:48-51`); channel, note and prompt answer 400 `DEFAULT()`;
    - no row with that name: a calendar by `name`, a channel by its lowercased `name` (`models/channels.py:350`), a note by `title`, a prompt by `command`;
    - for the channel, no `channel_member` row for the invited user;
    - for the prompt, a retry with the same command and `PUBLIC` grants answers 200, not `COMMAND_TAKEN`.
  - **Route: the success path.** A regression guard, green before and after. For each of the four, a create with `PUBLIC` grants answers 200 and stores the row with exactly those grants. A calendar created without `access_grants` stores no grant.
  - **Store: the shared session.** On group 41's `isolated` engine with session sharing on. Each scenario first creates on the isolated connection the tables it needs: calendar, channel, channel_member, note, prompt, prompt_history and the grant table.
    - Prompt: `insert_new_prompt` with `[_read('other'), BAD]` returns `None`; no prompt row and no grant remain; and the session is usable **without** the test rolling it back (`_usable(session) == 'usable'`). Red before the change.
    - Calendar, channel (`group`, with `user_ids` and no `group_ids`, so `_collect_unique_user_ids` opens no harness session, `models/channels.py:288-293`) and note: the insert raises; after the test's own `await session.rollback()`, no row, no grant and no membership remain. Red before the change, because the row was committed first.
  - The red run goes to `.run/queue/1200/red.log`.
- [x] 1.2 **The four inserts.** Each adds its row (and the channel its memberships), calls `set_access_grants(..., db=db, commit=False)` (the calendar only when `access_grants` is not `None`, as today), then commits once.
  - The channel passes `channel.id` (the same value as `new_channel.id`, `models/channels.py:346-356`) so the call fits in 120 columns and `models/channels.py` does not grow.
  - `insert_new_prompt` adds `await session.rollback()` at the start of its `except`.
  - Calendar, channel and note gain no `try`.
  - `models/calendar.py` and `models/channels.py` end at or under their current line counts.
- [x] 1.3 **The spec.** The `webui-resource-create-transaction` requirement is in this change; nothing to edit beyond ticking.

- [x] 1.4 **Bring the duplicate-code gate back under 3% (owner decision 2026-12-19).** Editing the four inherited model files puts them into jscpd's change scope for the first time. With them in scope `make anti-drift` measured 3.01% against the 3% threshold. The new test module adds no duplication: 2.88% without the model files, 2.88% with the test added. The largest inherited clone is in `models/calendar.py`: `get_events_by_range` (`:503-608`) and `search_events` (`:610-693`) each batch-load the attendees of their `(event, user)` rows and build `CalendarEventUserResponse` items with the same 20 lines (`:586-607` and `:671-692`).
  - **Tests first.** Add regression tests to the new module through the routes, green before and after:
    - `GET /api/v1/calendars/events?start=…&end=…` returns the admin's stored events in range, each with its attendees and its `user`;
    - `GET /api/v1/calendars/events/search?query=…` returns the matching events with their attendees and `user`, and the right `total`;
    - an event without attendees comes back with `attendees == []`;
    - every event and attendee row they write is cleaned up.
  - **The change.** Move the shared block into one private method of `CalendarEventTable` that takes the session and the `(event, user)` rows and returns the list of `CalendarEventUserResponse`. Both functions call it. Nothing else in the file changes; the other calendar clones stay.
  - `make anti-drift` passes. `models/calendar.py` ends shorter than 878 lines.
  - The PR names this as a refactor beyond (#1200), made at the owner's request to keep the gate green.

Verify with:

- `uv run --no-sync pytest -q backend/open_webui/test/routers/test_resource_create_grants.py backend/open_webui/test/routers/test_resource_write_transaction.py`;
- `make lint-scoped`, `make coverage-gate PART=backend`, `make fmt-check`, `make anti-drift`;
- `make smoke`, which does not reach these routes and is no evidence of compatibility here (as for #1195).

Must preserve: see `proposal.md`. Estimated diff: about 330 lines (models 15, calendar dedupe 25, tests 290).

Minimal mergeable slice: atomic.
