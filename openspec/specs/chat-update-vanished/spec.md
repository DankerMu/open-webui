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
