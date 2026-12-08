## ADDED Requirements

### Requirement: Chat deletion removes the chat's sandbox

When the OCU workspace is enabled, every WebUI path that deletes chats SHALL, after the database deletion succeeds, request OCU sandbox deletion for each deleted chat id. The paths are: single delete with its cascaded internal child chats, delete all chats of a user, folder delete with its chats, and user deletion. The request SHALL run in the background with bounded concurrency. It SHALL NOT delay, fail or alter the chat deletion response. A failure SHALL be logged with the chat id and without credentials. Sandbox deletion SHALL be requested only for chats whose own delete call reported success; an unauthorized, missing or failed chat deletion, or a failed child or folder delete within a larger operation, SHALL request none for that chat. When the OCU workspace is disabled, no request SHALL be made.

#### Scenario: Single chat with internal children

- **WHEN** an owner deletes a chat that has internal child chats
- **THEN** sandbox deletion is requested for the chat and each child after the delete succeeds

#### Scenario: Bulk paths

- **WHEN** a user deletes all chats, a folder is deleted with its chats, or an admin deletes a user
- **THEN** sandbox deletion is requested for exactly the chats that were deleted

#### Scenario: OCU unreachable

- **WHEN** OCU returns an error or times out during cleanup
- **THEN** the chat deletion still succeeds and a warning naming the chat id is logged

#### Scenario: Partial failure

- **WHEN** a parent chat is deleted but one internal child's delete fails, or a folder delete commits some folders before a later step fails
- **THEN** sandbox deletion is requested for exactly the chats that were deleted and for none that remain

#### Scenario: Deletion refused

- **WHEN** the chat deletion is unauthorized, the chat is not found, or the database delete fails
- **THEN** no sandbox deletion is requested
