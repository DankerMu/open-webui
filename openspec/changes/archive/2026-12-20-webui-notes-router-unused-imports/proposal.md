# Proposal

## Why

(#1215): `backend/open_webui/routers/notes.py` carries five unused upstream imports, at `:5` (`BackgroundTasks`), `:8`, `:9`, `:30` and `:33` (`get_admin_user`). It also has two dead bindings in the delete route:

- `note = await _get_note_with_access(...)` at `:542`, which became dead when (#1213) moved the check into the helper;
- `note = await Notes.delete_note_by_id(...)` at `:545`, which comes from upstream.

`ruff check --select F401,F841` reports six findings. AGENTS.md § Code Canonicality treats unused code as debt.

## What Changes

- Remove the five imports. Change only the names on a line that also imports live names.
- In the delete route, keep both calls and drop only the `note =` bindings. `_get_note_with_access(id, user, 'write', db)` still runs first and still raises the 404/403.
- No behaviour change. The route's handling of the delete result is (#1220), which follows this change.

## Capabilities

No new or modified capabilities: behaviour-preserving cleanup, `skip_specs: true`, after `2026-10-17-lifecycle-unused-runner` and `2026-12-20-webui-remove-unused-chat-import`. Compact fixture.

## Impact

- Issue type: refactor (dead code)
- Fixture level: compact (one reviewer seat)
- Blast radius: imports and two bindings in one route module, 555 lines.
- Risk packs: compatibility.
- Must preserve: every note route's answers, which the (#1213) authorization matrix guards.
