## ADDED Requirements

### Requirement: A reopened slash menu checks the current personal choice

The personal switch browser check SHALL verify the current menu request and rendered result after returning to a new chat in the same document. The check SHALL account for an earlier slash draft without typing a second slash or relying on a prior response.

#### Scenario: The earlier slash draft was saved

- **WHEN** the reader returns with a saved slash after enabling the package
- **THEN** the check observes a single slash, the current enabled response and the visible package without reloading the document

#### Scenario: The earlier slash draft was not saved

- **WHEN** the reader returns without a saved slash
- **THEN** opening the menu checks the new response and the package appears only in the enabled round
