# chat-new-chat-first-send Specification

## Purpose

A new chat's first message stays on the page and its chat is adopted even when it is sent while the page is still preparing the new chat (#1204), and its first reply shows its streamed progress even when its live updates reach the page before the server's chat id does (#1132).

## Requirements

### Requirement: A new chat's first reply shows its streamed progress

When the first message of a new chat is sent, the page SHALL show the reply's streamed progress, such as reasoning, tool rows and the running image card. This SHALL hold even when the reply's live updates reach the page before the page knows the new chat's id. Updates of other chats SHALL still not be shown.

#### Scenario: Live updates arrive before the chat id

- **WHEN** the live updates of a new chat's first reply reach the page before the answer that carries the new chat's id
- **THEN** once the id is known, the page shows those updates in their order, including the running image card while the image is still being created

#### Scenario: Updates of another chat during a first send

- **WHEN** live updates of another chat arrive while a new chat's first send waits for its id
- **THEN** they are not shown in the new chat

#### Scenario: Updates that arrive during the replay

- **WHEN** new live updates of the chat arrive while the held updates are being shown
- **THEN** they are shown after all held updates, so the reply's text keeps its order

#### Scenario: The reply finished before the chat id was known

- **WHEN** a new chat's first reply finishes before the page knows the chat's id
- **THEN** once the id is known, the reply is shown as finished

### Requirement: A message sent while a new chat is opening is kept

When the user sends the first message of a new chat before the page has finished preparing that new chat, the page SHALL keep showing the message and SHALL adopt the chat the server created for it. Preparing the new chat SHALL NOT clear a message that was already sent.

#### Scenario: The first message is sent while the new chat is still loading its defaults

- **WHEN** the user sends the first message of a new chat while the page is still waiting for the requests that prepare the composer's defaults
- **THEN** the message stays on the page, and the page moves to the chat the server created for it

#### Scenario: Opening a new chat still starts empty

- **WHEN** the user opens a new chat from an existing chat
- **THEN** the new chat shows no messages and no files, as before
