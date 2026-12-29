## ADDED Requirements

### Requirement: Queued continuation checks read replies from the active conversation

The manual skill queue browser checks SHALL verify natural completion and replies after navigation only within the active messages container, even when another region contains the same message ID. They SHALL retain strict matching within that container.

#### Scenario: An external region duplicates the message ID

- **WHEN** the active conversation contains the expected reply and another visible region contains a different reply with the same ID
- **THEN** the check accepts the active reply regardless of node order and still checks that the queued message is sent only once in its source chat

#### Scenario: Only the external region matches or the active reply is ambiguous

- **WHEN** only the external reply has the expected text or the active conversation has duplicate matches
- **THEN** the browser check fails
