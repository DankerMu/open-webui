## MODIFIED Requirements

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
