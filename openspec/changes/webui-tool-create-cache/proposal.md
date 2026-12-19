## Why

`POST /api/v1/tools/create` (`backend/open_webui/routers/tools.py:350-431`) writes the process's tool cache and the tool's cache directory **before** it knows the insert succeeded (#1201):

- `:396-397` sets `get_tools_cache(request)[form_data.id] = tool_module`;
- `:400` inserts the row;
- `:402-403` creates `CACHE_DIR/tools/<id>`;
- only then `:405` checks `if tools:`. A failed insert (`None`, `:414-418`) or an exception (`:421-426`) removes neither.

The id check at `:380` and the insert at `:400` are not atomic, so two creates of one id can both pass the check. The loser's insert fails, but it has already replaced the winner's entry in `TOOLS`. The effect is narrower than the issue says:

- Chat calls reload a tool when its stored content differs from `TOOL_CONTENTS[id]` (`utils/tools.py:305-309`, `utils/plugin.py:358-360`). The create route never writes `TOOL_CONTENTS`, so they normally reload the stored code.
- The list route reads the stale entry directly for `has_user_valves` (`routers/tools.py:88-93`).
- The loser's code runs only if an old `TOOL_CONTENTS[id]` happens to equal the stored content. That can happen because delete removes only `TOOLS` (`:679-680`).

Any failed create also leaves a cached module and a directory for a tool that does not exist.

The update route already writes the cache only after a successful update (`:556-557`, fixed in (#1175)).

**Owner decision (2026-12-18)**: file the issue and fix it in this round.

## What Changes

- In `create_new_tools`, the cache entry and the cache directory are written only inside the `if tools:` branch, after the insert succeeded, in the same order as before (cache entry, then directory). `get_tool_specs` takes the loaded `tool_module` directly, as the update route does (`:538`).
- **Unchanged:**
  - every answer code and detail of the route;
  - the success path: the row, the cache entry, the directory and the `TOOL_CREATED` event;
  - delete leaving `TOOL_CONTENTS[id]` (`:679-680`), and a `mkdir` failure after the row is stored, which still answers 400;
  - `load_tool_module_by_id` (`utils/plugin.py:206-256`), which registers `sys.modules['tool_<id>']` while loading. A losing create still replaces that entry; that is the loader's behaviour on every load, including updates, and stays out of scope.

## Triage

- **Issue type**: correctness under concurrency, inherited (webui backend).
- **Fixture level**: compact. One route, a reorder of three statements. One reviewer seat.
- **Selected risk packs**: legacy compatibility (the success path keeps writing the cache and the directory).
- **Must preserve**: the success path above; `routers/tools.py` stays at 987 lines or fewer.

## Impact

- `backend/open_webui/routers/tools.py`: `create_new_tools`.
- `backend/open_webui/test/routers/test_resource_write_transaction.py`: two route cases, and the cleanup comment that says the create route makes the directory even when the insert fails.
- A new capability, `webui-tool-create-cache`.
