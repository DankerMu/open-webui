## ADDED Requirements

### Requirement: A queued message does not go out on its own in a chat whose first send failed

In a chat that has no id and whose last reply failed, because its first send failed, a queued message SHALL NOT be sent when its upload ends, when the user presses Escape in the composer, or when any other step moves the queue on. It SHALL stay queued and visible. When the user regenerates the failed reply and its answer names the chat, the queued message SHALL follow into that chat and go out with its id and its files. A new chat without messages is not covered: there a message queued behind its upload SHALL go out as the chat's first send when the upload ends. A note chat draft and a temporary chat, which get their id in the send, are not covered.

#### Scenario: The upload ends after the first send failed

- **WHEN** a new chat's first send is in flight, the user sends a second message with a file that is still uploading, the first send then fails, and the upload ends
- **THEN** no request goes out, and the second message is still queued

#### Scenario: Regenerate takes the queue along

- **WHEN** the user then regenerates the failed reply and its answer names the chat
- **THEN** the queued message goes out once, with that chat's id and its file, after the regenerated reply ends

#### Scenario: Escape after the first send failed

- **WHEN** a new chat's first send failed with a message queued behind it, and the user presses Escape in the composer
- **THEN** no request goes out, and the message is still queued

#### Scenario: A first message queued behind its upload

- **WHEN** in a new chat without messages the user sends a message with a file that is still uploading, and the upload ends
- **THEN** the message goes out as the chat's first send

#### Scenario: That first message fails with another one queued

- **WHEN** a second message was queued while that first send was in flight, and the first send then fails
- **THEN** no request goes out for the second message, and it is still queued
