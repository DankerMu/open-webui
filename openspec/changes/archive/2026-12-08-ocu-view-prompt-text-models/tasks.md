## 1. Fixture

- [x] 1.1 Proposal, tasks, spec.

## 2. Risk packs

- Documentation / migration notes: selected. CHANGELOG `main` Unreleased › Fixed entry; `docs/KNOWN-BUGS.md` item 5.
- Others: not selected (prompt text only; the tool is unchanged).

## 3. Evidence

`T` = `env -u ALL_PROXY -u HTTP_PROXY -u HTTPS_PROXY -u all_proxy -u http_proxy -u https_proxy OCU_INTERNAL_TOKEN=test-token MCP_API_KEY=test-key uv run --no-project --with pytest --with pyyaml --with-requirements computer-use-server/requirements.txt -- python -m pytest --import-mode=importlib -p no:cacheprovider -p no:randomly`, from the OCU root.

- a. Red first: the rendered prompt (`SYSTEM_PROMPT_TEMPLATE` and `build_system_prompt(skills_xml=…)`) contains the new sentence exactly once, does not contain `AI description`, and line 216 does not contain `describe-image` (compatible with #720's no-listing assertion); the first and last sentences of the line are unchanged.
- b. `tests/test_tools.py` refusal cases additionally assert the error names `bash_tool` (green before and after: a guard, not red-first).
- c. Mutation proof: restore the old sentence → a fails.
- d. `T tests/orchestrator/test_prompt_generated_images.py tests/test_tools.py <new test>`: 0 failed.

## 4. Implement

- [ ] 4.1 View sentence matches the tool behavior (#727).
