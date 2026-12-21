# Proposal

## Why

(#1213): `POST /api/v1/notes/{id}/update` (`backend/open_webui/routers/notes.py:525`) always assigns `form_data.access_grants = await filter_allowed_access_grants(...)` at `:557-564`.

1. That assignment puts `access_grants` in the form's `model_fields_set` even when the request did not send it.
2. `Notes.update_note_by_id` (`models/notes.py:348`) dumps with `exclude_unset=True`, sees `access_grants`, and calls `set_access_grants(..., None)`.
3. `normalize_access_grants(None)` returns `[]`, so every grant is deleted.

The effect is that an API client updating only a note's title or content clears its sharing. The web UI always sends `access_grants` (`NoteEditor.svelte:214-219`), so it is not affected today.

## What Changes

Wrap the filter-and-assign in `if 'access_grants' in form_data.model_fields_set:`. A request that sends `access_grants` (including `[]` or `null`) is filtered and stored exactly as today. A request that does not send it leaves the grants untouched. Because the field is now unset, the model's early return for an unmodified note (`models/notes.py:358`) becomes reachable from the route.

## Duplicate code (owner decision, 2026-12-20)

Changing `routers/notes.py` brings it into `make anti-drift`'s scope for the first time: it was byte-identical to the upstream base `2a960a5`. Its own upstream duplicates (15 clones, 308 lines) push jscpd from 2.96% to 3.23%, over the 3% threshold. The owner chose to unify them in this change, as in (#1200).

Two module-private helpers in `routers/notes.py` replace the repeated blocks:

- `_check_notes_feature(user, db)` raises the 401 `UNAUTHORIZED` that every route raises for a non-admin without `features.notes`.
- `_get_note_with_access(id, user, permission, db)` reads the note, raises the 404 `NOT_FOUND` when it is missing, and raises the 403 `DEFAULT()` when a non-admin, non-owner lacks a grant of `permission`. It returns the note.

They apply only where a route's existing block is behaviourally identical: same checks, same order, same status and detail. The fixture review found all 11 routes qualify for the first helper and all 8 `{id}` routes for the second. If jscpd is still at or above 3% after that, two chat helpers are pre-authorized for the byte-identical hidden-chat create and the params rewrite shared by the note-chat routes. No route's answers change.

## Capabilities

New: `webui-note-update-grants`.

## Out of scope

- Which grants a non-owner writer may send.
- `NoteEditor`'s `note?.access_grants ?? []` fallback.
- The other note routes (`/access/update`, create, pin).
- The model.

## Impact

- Issue type: bug
- Fixture level: standard (two reviewer seats), because the refactor touches every note route's authorization
- Blast radius: one route's behaviour; a behaviour-preserving refactor of the repeated permission blocks in the other note routes. `routers/notes.py` is 755 lines (under 800) and shrinks.
- Selected risk packs: compatibility, authorization (the filter still runs whenever grants are sent).
- Must preserve: an update with `access_grants` stores the filtered grants; every note route's 401/403/404 answers, checked in the same order; the response body and the `note:update` event of a successful update.
- Evidence floor: a route case red on `main`; an authorization matrix over every refactored route, green on `main` and after; the existing note route cases green; `make lint-scoped`, `make coverage-gate PART=backend`, `make smoke`.
