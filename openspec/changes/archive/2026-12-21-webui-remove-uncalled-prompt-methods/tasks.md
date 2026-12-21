# Tasks

## 1. Removal

- [x] 1.1 Save `git grep -n -e update_prompt_by_command -e delete_prompt_by_command` before the change to `.run/queue/1217/grep-before.log`. It should show only the two definitions and archived OpenSpec text.
- [x] 1.2 Delete `update_prompt_by_command` and `delete_prompt_by_command` from `backend/open_webui/models/prompts.py`, and any import left unused by that. Run `ruff check --select F401 backend/open_webui/models/prompts.py` before and after, and add no new finding.
- [x] 1.3 `git grep -n -e update_prompt_by_command -e delete_prompt_by_command -- backend src` returns nothing (`grep-after.log`). `git diff --numstat backend/open_webui/models/prompts.py` shows 0 added lines. The bodies of `get_prompt_by_command`, `update_prompt_by_id` and `delete_prompt_by_id` are byte-identical: there is no `+` line, and every `-` line belongs to a removed method. Save the output as `diff.log`.

## 2. Verification

- [x] 2.1 Run `uv run --no-sync pytest -q -p no:cacheprovider backend/open_webui/test/routers/test_resource_create_grants.py`, which covers prompt create and update by id, and save the output as `tests.log`. Delete by id has no dedicated test; the byte-identity evidence in 1.3 covers it.
- [x] 2.2 `make lint-scoped`, `make fmt-check`, `make anti-drift` and `make coverage-gate PART=backend` pass.
- [x] 2.3 `make smoke` passes against the dev stack, restarted after the change.

## Risk packs

- Compatibility: no caller exists (1.1, 1.3); the live by-command read and by-id writes are unchanged (1.3, 2.1).

Equivalence / Light: no artificial red test; this is deletion of uncalled code.
