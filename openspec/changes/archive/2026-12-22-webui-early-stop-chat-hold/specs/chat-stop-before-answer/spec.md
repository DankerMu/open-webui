## ADDED Requirements

### Requirement: The hold after an early Stop belongs to the chat

After a Stop pressed before a send's answer in a chat that has an id, that chat SHALL stay held until the answer, whatever the page shows of the chat: after the stopped message or its reply is deleted, and after the user leaves the chat and returns to it. While it is held, the composer queues, and Regenerate, Continue, Edit then Send and a follow-up click wait, as they do right after the Stop. When the answer comes, a message queued during the hold SHALL be sent once, in that chat, unless the stopped send failed: then the hold ends and the queue stays where it is. Another chat SHALL NOT be held. A stopped send that was dropped before its request went out, because the user switched chats, SHALL NOT send or lose a message queued in its chat. One window is accepted: when the answer arrives while a chat switch is saving the chat's controls, the queued message MAY be sent in its chat at that moment, or dropped when a setup step is also in flight.

#### Scenario: The stopped message is deleted

- **WHEN** the user stops a send before its answer in a saved chat, deletes that message, and then uses Regenerate, Continue or Edit then Send
- **THEN** nothing is sent before the stopped send's answer, and afterwards the same action sends once and is not stopped

#### Scenario: The user leaves the chat and returns

- **WHEN** the user stops a send before its answer in a saved chat, opens another page, returns to the chat, and then uses Edit then Send
- **THEN** nothing is sent before the stopped send's answer, and afterwards the action sends once and is not stopped

#### Scenario: A message queued during the hold

- **WHEN** the user sends a message from the composer during that hold, after a delete or after returning to the chat
- **THEN** the message is queued, and after the stopped send's answer it is sent once in that chat and is not stopped

#### Scenario: Another chat

- **WHEN** one chat is held and the user sends in another chat
- **THEN** the message goes out at once

#### Scenario: Switching chats while a stopped send waits for setup

- **WHEN** a send that still waits for the setup is stopped, a message is queued behind it, and the user switches to another chat
- **THEN** the queued message is not sent during the switch, stays queued for its chat, and is sent there once when the user returns
