## ADDED Requirements

### Requirement: The scoped knip step rejects in-scope dead exports

`make anti-drift` SHALL exit non-zero when knip reports an unused export, type, unresolved import or duplicate export in a file the fork added. It SHALL do the same in an upstream file the fork modified, when the finding is on a line the fork added or changed, or has no line number. It SHALL name each one as `<file>  unused <kind>: <name>`. Other findings in modified upstream files SHALL be printed as advisory without failing. Findings outside the change scope, and knip's unused-file and dependency findings, SHALL NOT fail the gate.

#### Scenario: Unused export in scope

- **WHEN** a scoped file that another file imports also exports a function that no file imports
- **THEN** `make anti-drift` exits non-zero and prints the file and the function name

#### Scenario: Pre-existing finding in a modified upstream file

- **WHEN** an upstream file the fork modified has an unused export on a line the fork did not add or change
- **THEN** `make anti-drift` prints it as advisory and does not fail because of it

#### Scenario: Fork-added export in a modified upstream file

- **WHEN** the fork adds an unused export line to an upstream file
- **THEN** `make anti-drift` exits non-zero and names it

#### Scenario: Clean scope

- **WHEN** no scoped file has an unused export and knip reports only out-of-scope findings
- **THEN** `make anti-drift` exits 0

### Requirement: An unreadable knip report fails the gate

The knip step SHALL fail with the reason `knip report unreadable` when knip cannot run, prints nothing, prints text that is not JSON, or prints JSON without an `issues` list.

#### Scenario: knip output is not a report

- **WHEN** knip is not installed, or prints an empty string, non-JSON text, or JSON without an `issues` list
- **THEN** `make anti-drift` exits non-zero and prints `knip report unreadable`

### Requirement: The knip step can run alone, by explicit argument only

`scripts/anti-drift.sh --only knip` SHALL run only the knip step and say that jscpd and vulture were skipped. Any other argument SHALL exit 2 naming it. Without arguments all steps SHALL run.

#### Scenario: Unknown argument

- **WHEN** `scripts/anti-drift.sh` is called with `--only jscpd` or an unknown flag
- **THEN** it exits 2 and names the argument

### Requirement: The guardrail self-test covers the knip step

`make test-guardrails` SHALL include a case in which the clean tree is accepted, and in which an in-scope dead export and an unreadable knip report are each rejected and named.

#### Scenario: Guardrail on a phantom gate

- **WHEN** the knip step silently passes everything
- **THEN** `make test-guardrails` reports the case as failed
