## ADDED Requirements

### Requirement: The automatic chat saves tolerate a chat gone mid-save

When the chat page's history save (`saveChatHandler`) or its controls autosave (`saveControls`) is answered 404, the client SHALL keep its last saved chat. It SHALL neither log that answer as an error nor leave an unhandled rejection. It SHALL NOT read the 404 as proof that the chat was deleted. Any other answer to these saves, and every answer to any other chat update, SHALL be handled as before.

#### Scenario: An automatic save answered 404

- **WHEN** the history save or the controls autosave of an open chat is answered 404
- **THEN** no console error is logged for it, no unhandled rejection is raised, and the page keeps the last saved chat

#### Scenario: Any other failure is still reported

- **WHEN** one of these saves is answered 401 or 500, or its request fails
- **THEN** the client logs it and treats it as an error, as before

#### Scenario: Other chat updates are unchanged

- **WHEN** any other chat update, such as a rename or the save after a message action, is answered 404
- **THEN** the client logs it and throws the detail, as before
