---
id: 2026-12-20-note-update-keeps-grants
title: A note update without access_grants keeps the note's grants; note routes share their permission checks
kind: bug-fix
status: implemented
date: 2026-12-20
supersedes: none
references: 'https://github.com/DankerMu/open-webui/issues/1213; https://github.com/DankerMu/open-webui/pull/1214; openspec/changes/archive/2026-12-20-webui-note-update-grants'
---

# A note update without access_grants keeps the note's grants; note routes share their permission checks

## Problem

`POST /api/v1/notes/{id}/update` always assigned `form_data.access_grants = await filter_allowed_access_grants(...)`. That assignment marks the field as set even when the request did not send it. `Notes.update_note_by_id` dumps the form with `exclude_unset=True`, saw `access_grants: None`, and replaced the note's grants with none. An API client that changed only a note's title cleared its sharing (#1213). The web UI always sends grants, so it was not affected.

Fixing the route raised a second problem. `routers/notes.py` was byte-identical to the upstream base, so `make anti-drift` had never scanned it. Touching it brought its upstream duplicates into scope, and jscpd went from 2.96% to 3.23%, over the 3% threshold.

## Decision

- The route filters and assigns the grants only when the request set the field: `if 'access_grants' in form_data.model_fields_set:`. An explicit `null` or `[]` is still set, so it clears or replaces the grants as before. The model's early return for an unmodified note is now reachable from the route, when nothing changes and no grants are sent.
- By owner decision, the duplicates are unified in the same change, as in (#1200). Four module-private helpers in `routers/notes.py` carry the repeated blocks, each where the existing block was behaviourally identical:
  - `_check_notes_feature`: the 401 `UNAUTHORIZED` block of all 12 routes;
  - `_get_note_with_access`: the 404 `NOT_FOUND` + 403 `DEFAULT()` sequence of the 8 `{id}` routes, with `'read'` for get, GET chat, chats, POST chat and pin, and `'write'` for update, access/update and delete;
  - `_normalized_note_chat` and `_create_note_chat`: the hidden note chat's params rewrite and create.

  The file went from 755 to 555 lines, and jscpd to 2.96%.

- An authorization matrix guards the refactor. It runs as a non-admin over every note route: 401, 404 and 403, in that order of precedence, plus a read-only sharee who gets 403 on the three write routes and 200 on the five read routes. It overrides `features.notes` in-process and never writes the stored `user.permissions` row. It was green before and after the refactor, and it fails when a write route is given `'read'`.
- The PR carries `diff-limit-exempt` by owner decision: 467 lines, most of them deletions in `notes.py`.

## Alternatives considered

- **Check `form_data.access_grants is not None`** — it would silently turn an explicit `null` from "clear the grants" into "keep them".
- **Fix the model instead of the route** — the model's `exclude_unset` handling is correct; the route corrupted the form's set fields.
- **Raise the jscpd threshold, or exempt the file** — it relaxes a gate. The owner chose to remove the duplication.
- **Split into three PRs (matrix, refactor, fix)** — the refactor alone would still be near the 400-line limit. The owner chose one labelled PR.

## Consequences

- Two branches of the chat helpers have no test: reusing an existing chat, and storing a changed params rewrite. Their equivalence rests on an exact-text replacement with asserted occurrence counts and on reading the code.
- Changing any other upstream-identical file can trip jscpd in the same way while the repo sits just under 3%.
- Left as they were, and filed separately: `routers/notes.py`'s unused upstream imports and the unused `note =` in its delete route.
