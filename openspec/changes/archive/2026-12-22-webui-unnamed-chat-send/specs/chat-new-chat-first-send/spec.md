## ADDED Requirements

### Requirement: A message sent under an existing message goes out with a chat id

In a chat that holds messages and has no id, a message whose request would carry a parent message SHALL NOT be sent without a chat id. The page SHALL first save the chat and send the message with the saved chat's id. If the save fails, the page SHALL send nothing and say that the chat could not be created. This applies to a message the page sends: the refusals of the composer under a failed reply, of "Send now" and of the queue in a chat whose first send failed stay as they are. If the user leaves the chat while it is saved, the page SHALL send nothing and show no failure message. A note chat draft and a temporary chat name themselves and are exempt. "Continue Response" is not a sent message in this sense and is not covered (#1264). A first message, whose request carries no parent, is named by its answer as before.

#### Scenario: A message pair under a failed first reply

- **GIVEN** a new chat whose first send failed, and a message pair generated under the failed reply
- **WHEN** the user sends a message from the composer
- **THEN** the chat is saved first, the request carries the saved chat's id, and the page is on that chat

#### Scenario: A temporary chat turned off while its first message waits

- **GIVEN** a temporary chat whose first message was abandoned because the temporary toggle was turned off during the setup wait
- **WHEN** the user sends a message from the composer
- **THEN** the chat is saved first, the request carries the saved chat's id, and the page is on that chat

#### Scenario: A message pair whose save failed

- **GIVEN** an empty new chat with a generated message pair whose save failed
- **WHEN** the user sends a message from the composer
- **THEN** the chat is saved first, the request carries the saved chat's id, and the page is on that chat

#### Scenario: Several models, stopped before an error answer

- **GIVEN** a new chat whose first send to several models was stopped before its answer, and the answer was an error
- **WHEN** the user sends a message from the composer
- **THEN** the chat is saved first, the request carries the saved chat's id, and the page is on that chat

#### Scenario: The user leaves while the chat is saved

- **GIVEN** a chat that holds messages and has no id, and a message whose save is in flight
- **WHEN** the user opens a new chat before the save ends
- **THEN** no completion request goes out for that message and no failure message shows
- **AND** the first message of the new chat goes out as a first send

#### Scenario: The save fails

- **GIVEN** a chat that holds messages and has no id, and is not a note chat draft or a temporary chat
- **WHEN** the user sends a message and the save fails
- **THEN** no completion request goes out, the page says the chat could not be created, and the reply ends
- **AND** the next message tries the save again and goes out with the saved chat's id
