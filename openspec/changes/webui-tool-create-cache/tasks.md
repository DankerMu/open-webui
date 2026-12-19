## 1. A created tool is cached only after its insert succeeds (#1201)

Facts found before the work (2026-12-19), which the tasks below rest on.

- **The route.** `create_new_tools` (`backend/open_webui/routers/tools.py:350-431`): id check `:380`; module load `:392`; cache write `:396-397`; specs from the cache `:399`; insert `:400`; directory `:402-403`; `if tools:` `:405`; `None` answers 400 `DEFAULT('Error creating tools')` (`:414-418`); any other exception 400 `DEFAULT(e, 'Error creating tool')` (`:421-426`); an id already stored 400 `ID_TAKEN` (`:428-431`).
- **The update route** writes the cache only when the update returned a row (`:556-557`) and takes specs from `tool_module` (`:538`).
- **The insert.** `Tools.insert_new_tool` returns `None` on any failure after PR #1195, including a duplicate id and a failed grant write: `Tool.id` is the primary key (`models/tools.py:24`); the pending row is flushed by `set_access_grants` (`access_grants.py:473`), and the `except` rolls back and returns `None` (`models/tools.py:137-140`). `Tools` is a singleton instance (`models/tools.py:337`).
- **The test module.** `backend/open_webui/test/routers/test_resource_write_transaction.py`:
  - `_tools_cache()` (`:77-78`) reads `app.state.TOOLS`;
  - the `rows` fixture removes each tool's cache entry, `sys.modules` entry and cache directory (`:102-107`); its comment at `:105` says the create route makes the directory even when the insert fails;
  - `_create` (`:240-256`) posts a create and puts the id into the cleanup first; `_body` (`:140-147`) always sends `_tool_source('after')`;
  - the failing grant `BAD` makes `insert_new_tool` return `None`;
  - `test_a_failed_tool_update_leaves_the_tools_cache_as_it_was` (`:199-206`) is the update twin.
- **Size.** `routers/tools.py` has 987 lines and may not grow.

- [x] 1.1 **Tests first, shown red.** In `test_resource_write_transaction.py`:
  - **Tool ids.** Both cases use an id `f'resource_write_{uuid.uuid4().hex}'`, as at `:262-263`: a tool id must be an identifier, and the route rejects a hyphenated id at `routers/tools.py:372-376` before it loads the module.
  - **A failed create leaves no cache.** A tool create with grants `[*PUBLIC, BAD]` answers 400 `DEFAULT('Error creating tools')`. Afterwards `_tools_cache()` has no entry for the id and `CACHE_DIR/tools/<id>` does not exist. Red before the change.
  - **A losing create keeps the winner's module.** Red before the change.
    1. Store a tool through `_create` with `PUBLIC` grants. Assert the success path: `_tools_cache()[id].mark == 'after'` and `(CACHE_DIR / 'tools' / id).is_dir()`. Note the cached object.
    2. Simulate the race: `monkeypatch.setattr(Tools, 'get_tool_by_id', fake)` with `async def fake(id, db=None): return None`, so the second create passes the id check. Nothing else in a create with `content` calls it (`utils/plugin.py:211`).
    3. Post the second create with a different source: `_raw(admin, CREATE[TOOL][0], {**_body(TOOL, id, PUBLIC), 'content': _tool_source('loser')})`. Its insert fails on the duplicate id.
    4. Assert `response.json() == {'detail': CREATE[TOOL][1]}` (the `None` branch, not `ID_TAKEN` or the generic `except`); the cached module is the same object as in step 1 and its `mark` is `'after'`; and `_stored(TOOL, id) == (TOOL.after, [('*', 'read')])`, so the rolled-back grant `DELETE` left the winner's grants in place.
  - Update the comment at `:105`: after this change the create route makes the directory only on success; the cleanup still removes it for the success cases.
  - The red run goes to `.run/queue/1201/red.log`.
- [x] 1.2 **The route.** Move the cache write and the directory creation into the `if tools:` branch, before `publish_event`; take specs from `tool_module`. `routers/tools.py` ends at 987 lines or fewer.

Verify with:

- `uv run --no-sync pytest -q backend/open_webui/test/routers/test_resource_write_transaction.py`;
- `make lint-scoped`, `make coverage-gate PART=backend`, `make fmt-check`, `make anti-drift`;
- `make smoke` (it creates no tools, so it is no evidence for this route).

Must preserve: see `proposal.md`. Estimated diff: about 50 lines.

Minimal mergeable slice: atomic.
