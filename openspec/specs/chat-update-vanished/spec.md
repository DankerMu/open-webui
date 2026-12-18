# chat-update-vanished Specification

## Purpose

The chat update route answers 404, not 500, when the owner's chat is deleted between the ownership check and the update step (#1157).

## Requirements

### Requirement: A chat gone when its update writes answers 404

When the owner's update of a chat passes the ownership check and the chat update step then finds no row, the chat update route SHALL answer 404 with a JSON error. For that request it SHALL NOT run the variables step, reconcile messages or publish a chat-updated event.

#### Scenario: Autosave races a delete

- **WHEN** the owner's chat passes the ownership check and is deleted before the update step writes it
- **THEN** the route answers 404 with `detail` set to the not-found message, not 500
- **AND** no messages are reconciled and no chat-updated event is published

#### Scenario: A normal update is unchanged

- **WHEN** the owner updates a chat that exists throughout
- **THEN** the route answers 200 with the updated chat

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
