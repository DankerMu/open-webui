## ADDED Requirements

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
