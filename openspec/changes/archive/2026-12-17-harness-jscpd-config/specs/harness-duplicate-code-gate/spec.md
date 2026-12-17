## ADDED Requirements

### Requirement: The duplicate-code gate's configuration lives in one place

The duplicate-code gate SHALL take its threshold from `constraints.yaml` and its other settings from the flags of the jscpd command in `scripts/anti-drift.sh`. No configuration file that jscpd does not read SHALL be named as the gate's configuration, and test files SHALL count toward the gate like any other scoped file.

#### Scenario: Identical test files in the gate's scope

- **WHEN** two identical test files of at least 50 tokens are added to the duplicate-code gate's scope
- **THEN** the clone count the gate's jscpd step reports is one higher than without them
