## ADDED Requirements

### Requirement: The manual selection check cleans up its employee even when provider setup fails

The manual selection and agent binding browser check SHALL own its temporary employee from creation through teardown. It SHALL attempt employee cleanup once and restore the provider independently when setup returned the previous configuration. It SHALL keep setup errors observable and keep configuration, credentials and email addresses out of diagnostics.

#### Scenario: Reading the initial configuration fails

- **WHEN** the provider read fails after the employee was created
- **THEN** the original failure is reported, the employee is gone before stack teardown and no provider write is attempted

#### Scenario: A committed provider write loses its response

- **WHEN** the provider update takes effect but its response is lost
- **THEN** the setup helper alone restores the previous configuration and the check reports the failure and removes the employee before stack teardown

#### Scenario: Independent teardown on a reused stack

- **WHEN** setup succeeds and the check finishes or one cleanup action reports an error
- **THEN** both cleanup actions are attempted independently without double deletion, and a cleanup failure remains visible
- **AND** on success the next run on that stack can exercise manual selection, draft restoration and model receipt again without an employee left by the previous run
