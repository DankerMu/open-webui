## 1. Fixture

- [x] 1.1 Proposal, tasks, spec.

## 2. Risk packs

- Concurrency / shared state: process environment read by the guard at call time; evidence a.

## 3. Evidence

`B` = `env -u ALL_PROXY -u HTTP_PROXY -u HTTPS_PROXY -u all_proxy -u http_proxy -u https_proxy OCU_INTERNAL_TOKEN=test-token uv run --no-project --with pytest --with pyyaml --with-requirements computer-use-server/requirements.txt -- python -m pytest tests/test_tools.py -q --import-mode=importlib -p no:cacheprovider -p no:randomly`, from the OCU root.

- a. Red first: `MCP_API_KEY=test-key B` → 27 failed today; after: 0 failed. `MCP_API_KEY=ci-mcp-token B` → 0 failed after (the CI value).
- b. `B` without `MCP_API_KEY` → 138 passed before and after.

## 4. Implement

- [ ] 4.1 `_image_env` pins `MCP_API_KEY` (#731).
