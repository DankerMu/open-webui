## ADDED Requirements

### Requirement: OpenSpec change prose is outside the size total

The PR diff-size guard SHALL NOT count lines changed under `openspec/changes/`, including its archive. Lines changed under `openspec/specs/` SHALL still count. The threshold and every other exclusion SHALL stay as they are.

#### Scenario: Fixture or archive in an otherwise small PR

- **WHEN** an unexempted PR changes 400 countable lines elsewhere and any number of lines under `openspec/changes/`
- **THEN** the guard reports 400 and passes

#### Scenario: Living spec change

- **WHEN** an unexempted PR changes 401 lines under `openspec/specs/`
- **THEN** the guard reports 401 and fails
