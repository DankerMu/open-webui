# harness-lint-scoped-tool-failure Specification

## Purpose

The scoped lint gate never counts a file as checked when its linter, eslint or ruff, did not run to completion on the file or its baseline, and no exemption waives that (#1227).

## Requirements

### Requirement: The scoped lint gate fails a file whose linter did not run to completion

When eslint or ruff exits with a status that does not mean "checked" for a file in the change scope or for that file's baseline version, the scoped lint gate SHALL fail that file. It SHALL fail the file in the same way when the linter's output contradicts its exit status, for example exit 1 with no finding line. The failure message SHALL name the tool, the file or its baseline, and the exit status. The gate SHALL NOT count such a run as zero violations. The failure SHALL NOT be waived by an eslint crash exemption, and SHALL NOT be reported as a stale exemption.

#### Scenario: eslint cannot be started

- **WHEN** `npx --no-install eslint` prints an npm error without the eslint crash banner and exits 1 for a scoped file
- **THEN** the gate fails, names that eslint did not run to completion on the file, and does not say that all files conform

#### Scenario: A crash-exempt file whose linter did not run

- **WHEN** eslint does not run to completion on a file listed in the eslint crash exemptions
- **THEN** the gate fails that file with the tool-failure message, and neither waives its check nor reports its exemption as stale

#### Scenario: ruff fails

- **WHEN** `uv run ruff check` exits with a status other than 0 or 1 for a scoped Python file
- **THEN** the gate fails and names that ruff did not run to completion on the file

#### Scenario: Linters that ran keep today's verdicts

- **WHEN** eslint and ruff run to completion, with or without findings, or eslint crashes with its crash banner
- **THEN** the gate's verdicts and messages are unchanged
