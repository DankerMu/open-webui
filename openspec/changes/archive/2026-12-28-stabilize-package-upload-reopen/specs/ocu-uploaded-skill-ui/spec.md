## ADDED Requirements

### Requirement: Reopening upload after a successful employee upload

The employee browser check SHALL reopen upload with an ordinary click after observing the successful receipt, even when the notification covers the upload control. A failed interaction SHALL leave the original failure identifiable and clean up only data created by the case.

#### Scenario: The upload receipt covers the next action

- **WHEN** a successful first upload displays a receipt over the upload action
- **THEN** the employee can reopen upload after dismissal and the existing rejection and replacement checks still run

#### Scenario: The second click fails

- **WHEN** the employee cannot reopen upload
- **THEN** the failure identifies the interaction and the case removes its own resources without changing an unrelated package or the next case's initial count
