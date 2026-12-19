## ADDED Requirements

### Requirement: A message sent while a new chat is opening is kept

When the user sends the first message of a new chat before the page has finished preparing that new chat, the page SHALL keep showing the message and SHALL adopt the chat the server created for it. Preparing the new chat SHALL NOT clear a message that was already sent.

#### Scenario: The first message is sent while the new chat is still loading its defaults

- **WHEN** the user sends the first message of a new chat while the page is still waiting for the requests that prepare the composer's defaults
- **THEN** the message stays on the page, and the page moves to the chat the server created for it

#### Scenario: Opening a new chat still starts empty

- **WHEN** the user opens a new chat from an existing chat
- **THEN** the new chat shows no messages and no files, as before
