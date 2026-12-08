## 1. Fixture

- [x] 1.1 Proposal, tasks, spec.

## 2. Risk packs

- Legacy compatibility: selected. With `VISION_API_KEY` set, every listing still contains `describe-image` exactly as today (byte-equal to the current rendering); the no-email path keeps placeholders intact (`system_prompt.py:697-702` contract).
- Documentation / migration notes: selected. `NETWORK-HARDENING.md`, overlay comment, `SKILL.md`, OCU `CHANGELOG.md` entry in the `main` Unreleased section (`:3`, not `next/v1` at `:346`); package DEPLOY-AGENT line (orchestrator).
- Others: not selected (no auth, schema, IO limits; the key handling in `docker_manager.py:1224-1227` is unchanged and documented, not fixed).

## 3. Evidence

`T` = `env -u ALL_PROXY -u HTTP_PROXY -u HTTPS_PROXY -u all_proxy -u http_proxy -u https_proxy OCU_INTERNAL_TOKEN=test-token MCP_API_KEY=test-key uv run --no-project --with pytest --with pyyaml --with-requirements computer-use-server/requirements.txt -- python -m pytest --import-mode=importlib -p no:cacheprovider -p no:randomly`, from the OCU root.

- a. Red first, `docker_manager.VISION_API_KEY` monkeypatched:
  - empty: `build_available_skills_xml(defaults)` and `build_sub_agent_skills_text(defaults)` contain no `describe-image`; `render_system_prompt(chat, email)` and `render_system_prompt(None, None)` contain no `describe-image` and the latter still contains `{file_base_url}`; the cached skills list still contains `describe-image` afterwards (not mutated).
  - set: each renderer output contains the describe-image entry once, and removing that entry once gives exactly the output with the key empty; `render_system_prompt(chat, None)` (placeholders substituted) is covered as well as `(chat, email)` and `(None, None)`; `render_system_prompt(None, None) == SYSTEM_PROMPT_TEMPLATE`; with the key empty, `render_system_prompt(None, None) == SYSTEM_PROMPT_TEMPLATE.replace(block, "", 1)` with `block` the hardcoded literal, and `{file_base_url}` still present.
  - Tests patch the current `sys.modules["docker_manager"]` at test time (import it inside the test), not a module-level reference, because other tests pop and reload it.
  - render cache: `invalidate_render_cache()` between cases (`system_prompt.py:779`) so a cached render does not mask the result.
- b. New `tests/test_describe_image.py` (loads `skills/public/describe-image/scripts/describe.py` by path; the directory name has a hyphen), `VISION_API_KEY` set to a fake value, HTTP call mocked: single image → user message ends `Respond in Chinese.` by default and `Respond in English.` with `-l English`; folder mode with `-l English` → every request body ends `Respond in English.` (the language reaches `process_folder`'s `describe_image` call, `describe.py:241`); the system prompt contains the new rule.
- c. Mutation proof: predicate always true → a's empty cases fail; drop the language suffix → b fails.
- d. `T tests/orchestrator/ tests/test_auth_guard.py tests/test_describe_image.py tests/deploy/test_overlay_structure.py`: same failures as `main` before the change and nothing new (report counts; #723's 4 cases may still be red if that PR has not merged). `test_auth_guard.py:1378-1398` renders `/system-prompt` through the real `skill_manager`.
- e. `tests/deploy/test_overlay_structure.py` (renders the overlay with native compose, `:175-195`; `core_env` at `:290`): assert neither `core_env` nor the rendered `computer-use-server` environment has a `VISION_*` key. A regression guard, green today (not red-first).

## 4. Implement

- [ ] 4.1 Hide describe-image when Vision is unconfigured; language default; docs (#720).
