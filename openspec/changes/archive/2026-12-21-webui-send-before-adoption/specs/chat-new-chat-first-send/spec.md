## ADDED Requirements

### Requirement: A second message waits for the new chat's first send to name the chat

While a new chat's first completion request is in flight, before its answer names the chat, a second message SHALL NOT be sent without a chat id. A first send that fails names no chat and is not covered here. That holds for "send now" on a queued message and for a send with the message queue turned off. The message SHALL stay queued and follow the first send into the chat its answer names.

#### Scenario: Send now before the first answer

- **WHEN** in a new chat whose first completion request has not answered, the user queues a second message and presses "send now" on it
- **THEN** no completion request for the second message goes out until the first answer names the chat, and when it goes out it carries that chat id

#### Scenario: Message queue turned off

- **WHEN** the message queue is turned off and, in a new chat whose first completion request has not answered, the user sends a second message
- **THEN** the second message is queued instead of sent, and it goes out after the first answer with the chat id that answer names

#### Scenario: After the chat is named

- **WHEN** the first answer has named the chat, its reply is still generating, nothing queued before the answer is waiting, and the user presses "send now" or sends with the message queue turned off
- **THEN** the current generation is stopped and the message is sent at once with the chat id, as before
