## ADDED Requirements

### Requirement: test_tools does not depend on the ambient MCP_API_KEY

`tests/test_tools.py` SHALL pass whether or not `MCP_API_KEY` is set in the environment. The tests that use `_image_env` SHALL check the bearer against a key they set themselves; the tests that remove the key to cover the unconfigured path keep removing it.

#### Scenario: CI environment

- **WHEN** `tests/test_tools.py` runs with `MCP_API_KEY=ci-mcp-token`
- **THEN** it has no failures

#### Scenario: Key not set

- **WHEN** `tests/test_tools.py` runs without `MCP_API_KEY` in the environment
- **THEN** it has no failures
