## MODIFIED Requirements

### Requirement: A message sent under an existing message goes out with a chat id

In a chat that holds messages and has no id, a message whose request would carry a parent message SHALL NOT be sent without a chat id. The page SHALL first save the chat and send the message with the saved chat's id. If the save fails, the page SHALL send nothing and say that the chat could not be created. This applies to a message the page sends: the refusals of the composer under a failed reply, of "Send now" and of the queue in a chat whose first send failed stay as they are. If the user leaves the chat while it is saved, the page SHALL send nothing and show no failure message. A temporary chat is exempt: it has no row by design, for a sent message and for a continuation. For a sent message, a note chat draft names itself and is exempt too. A continuation of a reply ("Continue Response") is covered the same way (#1264): the chat is saved first when the user message its reply answers has a parent, and a failed save leaves the reply as it was. A second continuation while that save is in flight does nothing. In a note chat draft that has no chat, such a continuation sends nothing and says the chat could not be created. A first message, whose request carries no parent, is named by its answer as before.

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

#### Scenario: Continue on a reply under an existing message

- **GIVEN** a new chat whose first send failed, and a message pair generated under the failed reply
- **WHEN** the user continues the pair's reply
- **THEN** the chat is saved first, the continuation's request carries the saved chat's id, and the page is on that chat

#### Scenario: The save fails at a continuation

- **GIVEN** a chat that holds messages and has no id, is not a note chat draft or a temporary chat, and a reply to a message that has a parent
- **WHEN** the user continues that reply and the save fails
- **THEN** no completion request goes out, the page says the chat could not be created, and the reply stays as it was
- **AND** the next continuation tries the save again and goes out with the saved chat's id

#### Scenario: The user leaves while a continuation's chat is saved

- **GIVEN** a continuation whose save is in flight
- **WHEN** the user opens a new chat before the save ends
- **THEN** no completion request goes out for the continuation and no failure message shows

#### Scenario: Continue on a reply to a first message

- **GIVEN** a chat that has no id and a reply to a message that has no parent
- **WHEN** the user continues that reply
- **THEN** the request goes out with no parent and no chat id, as before, and the page saves nothing first

#### Scenario: Continue twice while the chat is saved

- **GIVEN** a continuation whose save is in flight
- **WHEN** the user clicks Continue again before the save ends
- **THEN** the chat is saved once and one continuation request goes out, with the saved chat's id
