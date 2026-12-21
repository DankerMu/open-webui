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
