# Proposal

Issue: #943. The code lives in the OCU repo, at `main` `c061fb0`.

## Why

`tests/test_upload_claim.py::test_concurrent_reimports_of_deleted_copy_store_one_file` compares two concurrent re-import responses with whole-body equality. When the two requests overlap in `sync_chat_resources`, the second one gets the documented non-blocking discovery admission note:

```
discovery: {"status": "failed", "reason": "busy"}
```

That note is on a successful 200, as `mcp_resources.py:149-150` and `app.py:696-714` intend. The test then fails. It fails intermittently in the CI job that runs this file, roughly 1 run in 5. The server is right and the test is too strict.

## What Changes

- **The assertion accepts the busy note.** For each of the two responses, an optional `discovery` key is removed and the rest must equal `_success("brief.docx", AGAIN)`. The removed value must be exactly `{"status": "failed", "reason": "busy"}`, and at most one of the two responses may carry it.
- **A new deterministic test covers the busy branch.** It forces `sync_chat_resources` to raise `DiscoveryError("busy")` for exactly one re-import, using pytest `monkeypatch` on the module the app uses. It then asserts:
  - that response's `discovery` note;
  - a 200 status;
  - the stored file and the restore state.
- No production code changes.

## Capabilities

- New: `ocu-upload-busy-test`.

## Impact

OCU `tests/test_upload_claim.py` only.

## Fixture level

Compact. The change is test-only, with no product impact.
