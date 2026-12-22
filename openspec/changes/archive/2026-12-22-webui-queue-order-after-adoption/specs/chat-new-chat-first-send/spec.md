## ADDED Requirements

### Requirement: Messages queued before a new chat is named go out before a later message

With the message queue turned off, a message the user sends while the chat generates and messages are still queued for it SHALL NOT go out on its own. It SHALL join the queue, the generating reply SHALL be stopped, and the queued messages SHALL go out together, in the order the user sent them, with the chat's id. This SHALL hold when the message is sent before the first send has ended, and when the backend's cancel event arrives before the stop request answers. The page SHALL keep every message of the chat. A chat without an id that is not waiting for its first answer (a note chat draft whose chat creation failed) is not covered: there the message goes out as before.

#### Scenario: A message sent after the chat is named

- **WHEN** the message queue is off, a second message was queued before the first answer named the chat, and the user sends a third message while the first reply generates
- **THEN** the reply is stopped and one request carries the second and the third message, in that order, with the chat's id; no request carries the third message alone

#### Scenario: Sent before the first send has ended

- **WHEN** the same third message is sent after the answer named the chat and before the first send has ended
- **THEN** no request goes out until the first send has ended, and then one request carries the second and the third message

#### Scenario: The cancel event arrives first

- **WHEN** the backend's cancel event for the stopped reply arrives before the stop request answers
- **THEN** one request carries the second and the third message, and the page shows that message and its reply

### Requirement: "Send now" sends nothing in a chat whose first send failed

In a chat that has messages and no id, because its first send failed, "Send now" on a queued message SHALL NOT send a request. It SHALL show the error the composer shows after a failed reply, and the message SHALL stay queued. When the user regenerates the failed reply and its answer names the chat, the queued message SHALL follow into that chat and go out with its id. A note chat draft and a temporary chat, which get their id in the send, are not covered.

#### Scenario: Send now after a failed first send

- **WHEN** a new chat's first send fails, by a rejected request or by an error answer, a message is queued behind it, and the user presses "Send now" on it
- **THEN** no request goes out, the error is shown, and the message is still queued

#### Scenario: Regenerate after the refusal

- **WHEN** the user then regenerates the failed reply and its answer names the chat
- **THEN** the queued message goes out once, with that chat's id, after the regenerated reply ends
