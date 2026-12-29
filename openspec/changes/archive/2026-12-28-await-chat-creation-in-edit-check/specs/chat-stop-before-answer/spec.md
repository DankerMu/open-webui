## ADDED Requirements

### Requirement: The edit-before-answer check observes its own chat creation

The browser check for editing a pending first send SHALL wait for its chat creation result before counting created rows, without releasing the first answer early or allowing another request.

#### Scenario: Chat creation is slower than the edit

- **WHEN** the user edits and confirms before the first answer and creation takes longer than the previous one-second observation window
- **THEN** the edit remains visible and exactly one request and one chat are observed before release
- **AND** the resulting URL identifies that chat after release

#### Scenario: Creation or ordering is wrong

- **WHEN** the row is absent, there is a duplicate row, or a second send leaves before the first answer
- **THEN** the browser check fails within its existing timeout
