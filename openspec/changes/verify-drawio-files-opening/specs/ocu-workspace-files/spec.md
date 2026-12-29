## ADDED Requirements

### Requirement: Browser checks respect the current workspace's automatic opening and file restoration

Workspace Files browser helpers SHALL synchronize with the target chat before deciding whether to open its panel. They SHALL leave an automatically opened panel open and use at most one ordinary activation of the workspace entry when opening is necessary.

#### Scenario: The initial workspace listing races the opening decision

- **WHEN** the target workspace becomes nonempty during navigation
- **THEN** the check obtains its visible Files panel without toggling an already open panel closed
- **AND** a closed workspace that needs manual opening remains reachable

#### Scenario: The previous Drawio selection is restored on the same stack

- **WHEN** the file loads during restoration or on first selection
- **THEN** the check observes the current navigation's successful granted file response for the expected chat, file and revision
- **AND** it still verifies the opaque sandbox, canonical download and absence of viewer requests

#### Scenario: No matching granted file response arrives

- **WHEN** the expected read is missing or only another file or revision succeeds
- **THEN** the browser check fails within the existing time limit
