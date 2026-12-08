# Tasks

## 1. Test (OCU `tests/test_upload_claim.py`)

- [ ] 1.1 Relax the assertion at `:468` as `proposal.md` says. Add the deterministic forced-busy test. The new comparison must be strict enough to reject a body that differs outside `discovery`.

  **Required evidence** (issue #943):
  - **Risk packs:** test evidence only. Must preserve: no change under `computer-use-server/`, which `git diff --stat` shows.
  - **Patch target:**
    - Patch `sync_chat_resources` on the `mcp_resources` module in `sys.modules` after `upload_server` started: `import mcp_resources` inside the test body, as `:557` does for `uploads`. `app.py:700` re-imports the name on every request.
    - Raise the reloaded `uploads.DiscoveryError`.
    - Install the patch after `_receipted_pair`, so the setup uploads are not affected.
  - **Red and green:**
    - **The forced-busy test**, named with `forced_busy`. Its red output against the strict whole-body assertion shows the `discovery` difference.
    - **The comparison helper is parametrized**:
      - accept: no note on either response; busy at index 0 only; busy at index 1 only;
      - reject: a non-busy reason; busy on both responses; a changed `size`.

      The forced-busy body is fed through the helper in both positions.

    - **The flaky test passes 30 consecutive runs**, with 2 tests selected each run, stopping non-zero at the first failure:
      `for i in $(seq 30); do uv run --no-project --with pytest --with-requirements computer-use-server/requirements.txt -- python -m pytest tests/test_upload_claim.py -q --import-mode=importlib -k "concurrent_reimports_of_deleted_copy or forced_busy" || { echo "FAIL run $i"; exit 1; }; done; echo "30/30"`
    - The whole file passes once.

  - **Non-goals:** changing discovery admission in `mcp_resources.py`.

Suggested fixture level: compact - a test-only flake fix.
Minimal mergeable slice: atomic.
