## ADDED Requirements

### Requirement: Browser edits are scoped to the active conversation

Chat ownership checks SHALL locate the message, editor and save action in the active conversation even while a read-only sidebar preview displays another message with the same ID. The checks SHALL reject ambiguous matches within the active conversation.

#### Scenario: A preview duplicates the edited message ID

- **WHEN** an event for X completes after navigation to Y and the sidebar preview and Y both display a user message with the same ID
- **THEN** the browser check edits only the user message in Y, verifies its outgoing save and stored history contain Y's edit and reply, and finds no content from X
- **AND** the check does not require hiding the preview or assuming which message comes first
