## ADDED Requirements

### Requirement: Retrying a failed skill detail check uses a fresh read without resaving

The skill editor browser check SHALL verify that after public write is withdrawn, a collaborator retaining group write can retry a failed detail check without sending another update. A retry SHALL use a normal unobstructed click and verify its own detail read.

#### Scenario: A retry also fails

- **WHEN** the save receipt is empty, the initial detail check fails and a manual retry also returns an invalid result
- **THEN** retry remains available, saving and publishing remain unavailable and no update is sent

#### Scenario: A subsequent retry returns valid group write access

- **WHEN** the previous error notification has cleared and the user retries again
- **THEN** exactly one fresh detail request for the target skill confirms write access without a save
- **AND** the original draft is editable, publishing is off and saving is enabled

#### Scenario: A click does not start a read

- **WHEN** an attempted retry produces no detail request
- **THEN** the check distinguishes the missing request from a failed read or failure to restore the editor after a valid response
