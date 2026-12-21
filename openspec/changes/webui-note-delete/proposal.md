# Proposal

## Why

(#1220): `DELETE /api/v1/notes/{id}/delete` (`backend/open_webui/routers/notes.py`, `delete_note_by_id`) awaits `Notes.delete_note_by_id(id, db=db)` and ignores its result. It then publishes `NOTE_DELETED` and returns `True`.

`Notes.delete_note_by_id` (`backend/open_webui/models/notes.py:420-429`) catches every exception and returns `False`. It first calls `AccessGrants.revoke_all_access('note', id, db=db)` with its default `commit=True`. With session sharing off (the default), that commits the grant deletion in a session of its own before the pins and the note are deleted. Its `except` does not roll back.

So a failed note delete:

- tells the client it succeeded and publishes `NOTE_DELETED`;
- leaves the surviving note without its grants;
- with sharing on, leaves the router's session in a failed transaction.

This is the same class of defect as (#1200), (#1211) and (#1201).

## What Changes

- **Model.** `Notes.delete_note_by_id` passes `commit=False` to `revoke_all_access`, so the grants, pins and note are deleted in its one commit. In its `except`, it rolls the session back before returning `False`. The session is opened outside the `try`, as (#1211) did for `update_prompt_by_id`, so the rollback has a session.
- **Route.** When the model returns `False`, the route raises `400 DEFAULT()` and publishes nothing. On success, it behaves as today: it publishes `NOTE_DELETED` and returns `true`.
- No other route or model changes.

## Capabilities

New: `webui-note-delete`.

## Out of scope

- Other resources' delete paths.
- The note authorization checks, which the (#1213) matrix covers.
- `routers/notes.py` cleanup (#1215, merged before this).

## Impact

- Issue type: bug
- Fixture level: compact (one reviewer seat)
- Blast radius: one route and one model method. `routers/notes.py` is about 552 lines; `models/notes.py` 437.
- Risk packs: transaction, error handling, compatibility.
- Must preserve:
  - a successful delete removes the note, its pins and its grants, publishes `NOTE_DELETED` and returns `true`;
  - the route's 401/403/404 answers (matrix);
  - the other callers of `Notes.delete_note_by_id`, if any (check with `git grep`).
- Evidence floor:
  - a route case red on `main`;
  - a store case with sharing on, red on `main`;
  - the success case;
  - the matrix green;
  - `make lint-scoped`, `make coverage-gate PART=backend`, `make smoke`.
