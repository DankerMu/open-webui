## ADDED Requirements

### Requirement: Note chat browser checks retain interaction failures and clean up owned resources

The note chat browser checks SHALL allow an obstructing completion notification to clear before activating history normally. The checks SHALL give cleanup its own opportunity to run after a test timeout, retain the original interaction error and report cleanup failures separately. Cleanup SHALL be limited to the case's note and its associated chats.

#### Scenario: A completion notice appears under the pointer

- **WHEN** the user opens note chat and a notification covers the history button
- **THEN** the browser can open history and create a draft without bypassing click checks or disabling notifications
- **AND** N8 checks the user's full access mode in the reopened panel and request with no shared settings write

#### Scenario: A history interaction times out

- **WHEN** an obstruction persists until the interaction or test times out
- **THEN** the failure identifies the original interaction and cleanup still closes the page and removes the owned chats and note when the backend succeeds
- **AND** unrelated notes and chats are preserved

#### Scenario: Teardown also fails

- **WHEN** a cleanup operation reports an error with or without an earlier interaction failure
- **THEN** its error is visible alongside any earlier failure and remaining independent cleanup actions are attempted
- **AND** unexpected console and page errors are still checked
