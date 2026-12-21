# Proposal

## Why

(#1217): `Prompts.update_prompt_by_command` (`backend/open_webui/models/prompts.py:414`) and `Prompts.delete_prompt_by_command` (`:648`) have no caller anywhere. `git grep -n -e update_prompt_by_command -e delete_prompt_by_command -- backend src` finds only the definitions. They were already uncalled at the fork base `2a960a5`.

`update_prompt_by_command` also keeps the non-atomic grants write that (#1211) removed from `update_prompt_by_id`, so copying or wiring it up would bring that defect back.

## What Changes

- Delete both methods, and any import that only they used.
- Do not wire them up: no route or client addresses a prompt by command for update or delete.
- `get_prompt_by_command` (`:191`) is live (`routers/prompts.py:177`, `:285`, `:358`) and stays unchanged.

## Capabilities

No new or modified capabilities: dead-code removal, `skip_specs: true`. Compact fixture.

## Impact

- Issue type: refactor (dead code)
- Fixture level: compact (one reviewer seat)
- Blast radius: one model module (725 lines), which shrinks. No runtime path calls the code removed.
- Risk packs: compatibility.
- Must preserve: `get_prompt_by_command`, and the by-id update and delete paths with their tests.
