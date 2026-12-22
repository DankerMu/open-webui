## ADDED Requirements

### Requirement: A note chat's first message is abandoned when the user leaves while its chat is created

The first message of a note chat draft creates the draft's chat before it is sent. When the user leaves the draft before that creation ends, by starting a new chat, by opening a saved note chat, by closing the panel, or by leaving the note page, the message SHALL NOT be sent. After a new chat or a saved chat the panel SHALL stay on what the user chose: a new draft stays a draft with no chat, and a saved chat stays the panel's chat. After a close the panel MAY open again; it SHALL then show a draft without the abandoned message. A message the user sends next SHALL go to the chat the panel shows. No error SHALL be raised in the page. The chat that was created for the abandoned message MAY stay in the note's chat list, empty.

#### Scenario: New Chat while the draft's chat is created

- **WHEN** in a note chat draft the first message is creating its chat, the user starts a new chat in the panel, and the creation then ends
- **THEN** the message is not sent, no page error is raised, and the history list marks no chat as the current one

#### Scenario: Sending in the new draft afterwards

- **WHEN** the user then sends a message in the new draft
- **THEN** a chat is created for the new draft and the message is sent in it, not in the chat created for the abandoned message

#### Scenario: A saved note chat opened while the draft's chat is created

- **WHEN** in a note chat draft the first message is creating its chat, the user opens a saved note chat from the history list, and the creation then ends
- **THEN** the message is not sent, no page error is raised, and a message the user sends next is sent in the saved chat

#### Scenario: The panel closed while the draft's chat is created

- **WHEN** in a note chat draft the first message is creating its chat, the user closes the chat panel, and the creation then ends
- **THEN** the message is not sent, and a message the user sends next in the panel is sent in a chat created for it
