## 1. A failed knowledge create says so (#1202)

Facts found before the work (2026-12-19), which the tasks below rest on.

- **The three sites.** `routers/knowledge.py`:
  - `create_new_knowledge` (route `:300`): `None` answers 400 `FILE_EXISTS` at `:344-348` (multi-line `HTTPException`).
  - `create_external_knowledge` (route `:876`, admin only): needs a stored connection (`_get_external_connection_by_id`, `:658`, reads Config `EXTERNAL_KNOWLEDGE_CONNECTIONS_CONFIG_KEY` through `_get_external_connections`, `:611`); `None` answers 400 `FILE_EXISTS` at `:907-908` (one line).
  - `create_external_knowledge_source` (route `:926`, admin only): builds the connection from the form (`_get_external_connection_from_form`, `:619`), runs `_get_external_source_test_result` (`:790`) against the provider, appends the connection (`:957-959`), inserts, and on `None` removes the connection again (`:971-972`) and answers 400 `FILE_EXISTS` (`:973`).
  - Each route passes an admin's user-type grants through unfiltered, so the grant `BAD` (principal `\ud800`) makes the real `insert_new_knowledge` return `None` after (#1193).
- **The constant.** `ERROR_MESSAGES.FILE_EXISTS` (`constants.py:52`) is used only at the three sites and in `test_resource_write_transaction.py:63`.
- **The test module.** `CREATE[KNOWLEDGE]` (`:63`) carries the knowledge create's failure detail; `test_a_failed_grant_write_on_create_answers_400_and_stores_nothing` asserts it.
- **Line widths.** `routers/knowledge.py` 2388 lines, over the ratchet. `detail=ERROR_MESSAGES.CREATE_KNOWLEDGE_ERROR)` keeps `:908` and `:973` at 114 columns; the new constant line is 110.

- [x] 1.1 **Tests first, shown red.** In `test_resource_write_transaction.py`:
  - `CREATE[KNOWLEDGE]` expects `ERROR_MESSAGES.CREATE_KNOWLEDGE_ERROR`, so the existing create case asserts the new detail.
  - **How the red run is made.** Add the new `CREATE_KNOWLEDGE_ERROR` member to `constants.py` first (keep `FILE_EXISTS` for now) and leave the routes unchanged. The three cases then fail on the detail (`FILE_EXISTS` answered), not on a missing name.
  - **External knowledge create.** As `_admin(rows)`, sent with `_raw` (the route needs an admin, and `BAD` needs the ASCII encoding). Patch `knowledge_router._get_external_connection_by_id` with an async fake returning `{'id': <uuid>, 'provider': 'qdrant'}` (the dict supplies only `provider`, `:888`; milvus or pgvector would answer 400 at `:597` for a missing `vector_field`). Body: `{'name': <unique>, 'connection_id': <same id>, 'source': {'name': 'c', 'config': {'content_field': 'payload.text'}}, 'access_grants': [*PUBLIC, BAD]}`. Assert 400 with `CREATE_KNOWLEDGE_ERROR` and no knowledge row with that name. The route writes nothing before the insert (meta `:921` and embed `:922` come after it).
  - **External source create.** Same caller and sending. Body: `name`, `connection: {'name': 'c', 'provider': 'qdrant', 'endpoint': 'http://unused'}` (`:545-557`), the same `source`, `access_grants: [*PUBLIC, BAD]`, and the required `test_query` (`:504`). Patch:
    - `_get_external_source_test_result` with an async fake that takes the six positional arguments (`:790-797`) and returns `{'documents': ['d']}`;
    - `_get_external_connections` with an async fake returning `list(store)`, where `store` starts as `[sentinel]`;
    - `_set_external_connections` with an async fake that records each call and does `store[:] = list(connections)`.

    Assert 400 with `CREATE_KNOWLEDGE_ERROR`, no knowledge row with that name, `store == [sentinel]`, and two setter calls: the first with the new connection, the second without it.

  - The issue asks to assert that `FILE_EXISTS` is not returned. The member is deleted in 1.2, so the exact equality with the new detail covers that.
  - Update the comment above `CREATE` (`:61`) to `# Each create route's url and the detail of its 400 when the insert returns None.`
  - Any row a case finds goes into the cleanup before the assertions. No case writes the real external connections config.
  - The red run goes to `.run/queue/1202/red.log`.

- [x] 1.2 **The change.** Use `CREATE_KNOWLEDGE_ERROR` at the three sites and delete `FILE_EXISTS` from `constants.py`. `routers/knowledge.py` ends at 2388 lines or fewer.

Verify with:

- `uv run --no-sync pytest -q backend/open_webui/test/routers/test_resource_write_transaction.py`;
- `grep -rn FILE_EXISTS src backend/open_webui` prints nothing;
- `make lint-scoped`, `make coverage-gate PART=backend`, `make fmt-check`, `make anti-drift`;
- `make smoke` (it does not reach these failure paths).

Must preserve: see `proposal.md`. Estimated diff: about 80 lines.

Minimal mergeable slice: atomic.
