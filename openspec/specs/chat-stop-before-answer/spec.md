# chat-stop-before-answer Specification

## Purpose

A Stop the user presses before a message's completion request answers ends that turn and is never lost (#1229).

## Requirements

### Requirement: Stop pressed before the completion request answers ends the turn

When the user presses Stop while a message's completion request is still in flight, the system SHALL end that turn. It SHALL mark the reply done at once, SHALL keep it done after the answer arrives, and SHALL request a stop of the chat's tasks once the chat id is known. The stop SHALL go through the stop-by-chat-id endpoint, which non-admin users may call for their own chats.

#### Scenario: Stop before the answer in a new saved chat

- **WHEN** the user sends the first message of a new chat and presses Stop before the completion request answers
- **THEN** the Stop button is hidden at once, stays hidden after the answer arrives, and a stop by chat id is requested for the chat the answer adopts

#### Scenario: Stop before the answer in a temporary chat

- **WHEN** the user sends a message in a temporary chat and presses Stop before the completion request answers
- **THEN** the Stop button is hidden at once, stays hidden after the answer arrives, and a stop by chat id is requested for the temporary chat once the answer arrives

#### Scenario: A message queued behind an early-stopped first message

- **WHEN** the user sends the first message of a new chat, queues a second message, and presses Stop before the first completion request answers
- **THEN** only one chat is created, and the second message is sent into the chat the answer adopts, not into a new chat

#### Scenario: A message sent after an early Stop

- **WHEN** the user presses Stop before the first message's answer arrives and then sends another message before that answer arrives
- **THEN** only one chat is created, and the new message is sent into the chat the answer adopts

#### Scenario: Leaving after an early Stop

- **WHEN** the user presses Stop before the answer and then opens a new chat before the answer arrives
- **THEN** a stop by chat id is still requested for the chat the answer names

#### Scenario: Stop after the answer is unchanged

- **WHEN** the user presses Stop after the completion request has answered
- **THEN** the turn stops as it does today: a stop by chat id is requested and the reply is marked done

#### Scenario: Stop during the new chat's setup wait

- **WHEN** the user presses Stop while a first message still waits for the new chat's setup
- **THEN** the reply is marked done at once, the message is still sent when the wait ends, and a stop by chat id is requested once its answer names the chat

### Requirement: Edit then Send waits while a send of the chat is unanswered

Pressing Send on an edited user message SHALL NOT send anything while a send of the chat was stopped before its answer and that answer has not arrived. In a new chat, the same SHALL hold while the first send's completion request has not answered. The edited text SHALL stay in the editor. Once the answer arrives, Send SHALL send the edit as before, and the earlier stop SHALL NOT cancel it. A click on a follow-up prompt SHALL wait in the same way.

#### Scenario: Existing chat, Edit then Send after an early Stop

- **WHEN** in a chat that has its id, a send is stopped before its completion request answers, and before that answer the user edits an earlier user message and presses Send
- **THEN** no completion request goes out, no user message is added, and the editor keeps the edited text

#### Scenario: The answer arrives

- **WHEN** the stopped send's answer has arrived, and the user then presses Send on the edit
- **THEN** the edit is sent with the chat id, and no stop by chat id follows it

#### Scenario: New chat, Edit then Send before the first answer

- **WHEN** in a new chat whose first completion request has not answered, the user edits the first message and presses Send
- **THEN** no second first send goes out, and the editor keeps the edited text

#### Scenario: Follow-up prompt after an early Stop

- **WHEN** in a chat that has its id, a send is stopped before its completion request answers, and before that answer the user clicks a follow-up prompt of an earlier reply
- **THEN** no completion request goes out, and after the answer the same click sends one completion with the chat id

### Requirement: The hold after an early Stop belongs to the chat

After a Stop pressed before a send's answer in a chat that has an id, that chat SHALL stay held until the answer, whatever the page shows of the chat: after the stopped message or its reply is deleted, and after the user leaves the chat and returns to it. While it is held, the composer queues, and Regenerate, Continue, Edit then Send and a follow-up click wait, as they do right after the Stop. When the answer comes, a message queued during the hold SHALL be sent once, in that chat, also when the stopped send failed. The one exception: while the page shows a failed reply as its current reply, the end of the stopped send SHALL NOT move the queue on, because the composer refuses to send under a failed reply. Two cases are accepted. When the stopped send was itself sent from the queue, the queue MAY be moved on under its failed reply. When the stopped send is answered in the instance that sent it and its reply is still in that page's history, that instance moves the queue on as before, whatever the current reply is. Another chat SHALL NOT be held. A stopped send that was dropped before its request went out, because the user switched chats, SHALL NOT send or lose a message queued in its chat. One window is accepted: when the answer arrives while a chat switch is saving the chat's controls, the queued message MAY be sent in its chat at that moment, or dropped when a setup step is also in flight.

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

#### Scenario: The stopped send fails and the page does not show the failed reply

- **WHEN** a message was queued during the hold after the user left the chat and returned, or after a delete, and the stopped send then fails without the page showing the failed reply as its current reply
- **THEN** the queued message is sent once in that chat, and no stop by chat id follows it

#### Scenario: The stopped send fails and the page shows the failed reply

- **WHEN** a message was queued during the hold and the stopped send, sent from the composer, fails in the chat the page shows, so that the failed reply is the current reply
- **THEN** the end of the stopped send does not move the queue on: the queued message stays in the queue and no completion request goes out for it

### Requirement: The edit-before-answer check observes its own chat creation

The browser check for editing a pending first send SHALL wait for its chat creation result before counting created rows, without releasing the first answer early or allowing another request.

#### Scenario: Chat creation is slower than the edit

- **WHEN** the user edits and confirms before the first answer and creation takes longer than the previous one-second observation window
- **THEN** the edit remains visible and exactly one request and one chat are observed before release
- **AND** the resulting URL identifies that chat after release

#### Scenario: Creation or ordering is wrong

- **WHEN** the row is absent, there is a duplicate row, or a second send leaves before the first answer
- **THEN** the browser check fails within its existing timeout
