# Tasks

## 1. Cleanup

- [x] 1.1 Before the change, save the output of `ruff check --select F401,F841 backend/open_webui/routers/notes.py` (6 findings) to `.run/queue/1215/ruff-before.log`.
- [x] 1.2 Remove the five imports and the two `note =` bindings of the delete route (`:542`, `:545`), keeping both calls and their order. No other edit.
- [x] 1.3 `ruff check --select F401,F841 backend/open_webui/routers/notes.py` exits 0 (`ruff-after.log`). `grep -nE 'BackgroundTasks|ENABLE_ADMIN_CHAT_ACCESS|ENABLE_ADMIN_EXPORT|has_public_read_access_grant|get_admin_user' backend/open_webui/routers/notes.py` prints nothing. `git diff --numstat -- backend` lists only `backend/open_webui/routers/notes.py`. `git diff -U0 -- backend/open_webui/routers/notes.py` has hunks only at old lines 5, 8–9, 30, 33, 542 and 545. `sed -n '/^async def delete_note_by_id/,/^    except/p' backend/open_webui/routers/notes.py` shows `await _get_note_with_access(id, user, 'write', db)` before `await Notes.delete_note_by_id(id, db=db)`, with no `note =` in between. Save all three as `diff-check.log`.

## 2. Verification

- [x] 2.1 `uv run --no-sync pytest -q -p no:cacheprovider backend/open_webui/test/routers/test_resource_create_grants.py` passes. That includes the four note authorization matrix tests, `test_every_note_route_answers_401_…`, `…404…`, `…403…` and `test_a_read_grant_opens_the_note_reading_routes_and_no_writing_route`. Save it as `module.log`.
- [x] 2.2 `make lint-scoped`, `make fmt-check`, `make anti-drift` and `make coverage-gate PART=backend` pass.
- [x] 2.3 `make smoke` passes against the dev stack, restarted after the change.

## Risk packs

- Compatibility: imports with no use and bindings with no reader; the calls stay. Covered by the matrix (2.1) and smoke (2.3).

Equivalence / Light: no artificial red test. The evidence is the ruff before/after logs and the unchanged matrix.
