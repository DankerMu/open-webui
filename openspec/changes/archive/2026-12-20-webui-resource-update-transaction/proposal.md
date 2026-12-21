# Proposal

## Why

(#1211): four live update paths set a resource's grants with `AccessGrants.set_access_grants(..., db=db)` and its default `commit=True`, then commit the row's own changes:

- `backend/open_webui/models/calendar.py:384` (`update_calendar_by_id`, commit `:387`);
- `backend/open_webui/models/notes.py:362` (`update_note_by_id`, commit `:366`);
- `backend/open_webui/models/prompts.py:520` (`update_prompt_by_id`, commit `:525`);
- `backend/open_webui/models/channels.py:847` (`update_channel_by_id`, commit `:850`).

Session sharing is off by default (`env.py:362`). Then `get_async_db_context(db)` opens a session of its own instead of reusing the caller's (`internal/db.py:519`), so `set_access_grants` commits the grants on its own before the row's commit. If the row's commit then fails, for example on a value the database cannot bind, a constraint or a locked database, the resource keeps its old content under its new grants.

(#1175) fixed the same defect for the knowledge, Skill and tool updates, and (#1200) for these four resources' create paths.

## What Changes

- Each of the four update paths passes `commit=False` to `set_access_grants`. `commit=False` uses `nullcontext(db)`, which is the caller's session whatever the sharing setting (`access_grants.py:454`). The existing single commit then writes the row and its grants together.
- `update_prompt_by_id` reads `current_access_grants` for its history snapshot **after** `session.commit()`, not between `set_access_grants` and the commit. `_get_access_grants` opens its own session when sharing is off, so it would not see the flushed, uncommitted grants, and the snapshot would record the old ones.
- `update_prompt_by_id`'s `except Exception` rolls its session back before returning `None`, as (#1200) did for the prompt create. With sharing on, that session is the router's, and it would otherwise stay in a failed transaction.
- No route, schema, response or permission changes.

## Capabilities

New: `webui-resource-update-transaction`, the update-side counterpart of `webui-resource-create-transaction` (#1200). It is a separate capability because that one's Purpose is about creation.

## Out of scope (reported, not fixed)

- `Prompts.update_prompt_by_command` (`prompts.py:414`) has the same pattern but **no caller** in `backend/` (`grep -rn update_prompt_by_command backend/open_webui` finds only its definition). It is upstream dead code. It is left unchanged, and the issue body names the four live paths only.
- `routers/notes.py:557` always assigns `form_data.access_grants`, so an API update of a note without `access_grants` reaches the model with `None` and clears the note's grants, and the model's early return for an unmodified note is unreachable from the route. This is pre-existing and separate; it is reported, not fixed.
- The prompt history entry is still written after the commit, in its own step; a failure there is a separate question.
- Delete paths, calendar events, and other resources.

## Impact

- Issue type: bug (data integrity)
- Fixture level: standard (two reviewer seats)
- Blast radius: four model functions; `calendar.py` (860 lines) and `channels.py` (1009) are over 800 and may not grow, `prompts.py` (723) and `notes.py` (437) are under.
- Selected risk packs: transaction/concurrency, compatibility, error handling.
- Must preserve: a valid update stores the row and the new grants; at the model level, an update without `access_grants` leaves the grants untouched, and the notes early return for an unmodified note without grants; each route's status and body on success and on failure; the prompt history entry and `version_id` behaviour on a valid update.
- Evidence floor: a route-level case per resource that is red on `main` and green after; a store-level prompt case with session sharing on that is red on `main` (the rollback); the prompt snapshot case; the existing #1200 and #1175 modules unchanged and green; `make lint-scoped`, `make coverage-gate PART=backend`, `make smoke`.
