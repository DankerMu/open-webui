## ADDED Requirements

### Requirement: A note chat's new draft starts without the previous draft's messages

When the user starts a new chat in a note's chat panel, messages of the previous draft that were not yet sent SHALL NOT be sent, and SHALL NOT appear in the new draft's queue. This covers a first message that is still waiting for the setup and every message queued behind it or behind its own upload, with the message queue on or off. The new draft SHALL then send its own messages as a draft with no such history does. A message queued in a saved note chat SHALL stay with that chat.

#### Scenario: New Chat while a draft's first message waits

- **WHEN** in a note chat draft the first message is still waiting for the setup, a second message is queued behind it, and the user starts a new chat in the panel
- **THEN** the new draft shows neither message and its queue is empty

#### Scenario: Sending in the new draft

- **WHEN** the user then sends a message in the new draft and its answer finishes
- **THEN** that message is sent once in a chat created for the new draft, and neither message of the previous draft is sent

#### Scenario: Message queue turned off

- **WHEN** the same happens with the message queue turned off
- **THEN** the outcome is the same

#### Scenario: A message queued behind its upload

- **WHEN** in a note chat draft the first message is still waiting for the setup, a second message is queued while its file uploads, the user starts a new chat in the panel, and the upload then finishes
- **THEN** the new draft's queue is empty, and the message is not sent

#### Scenario: A message queued in a saved note chat

- **WHEN** in a saved note chat a message is queued behind a send that was stopped before its answer, and the user starts a new chat in the panel
- **THEN** the message is not sent from the new draft, stays queued for the saved chat, and is sent there when the user returns to it
