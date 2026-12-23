# chat-new-chat-first-send Specification

## Purpose

A new chat's first message stays on the page and its chat is adopted even when it is sent while the page is still preparing the new chat (#1204), and its first reply shows its streamed progress even when its live updates reach the page before the server's chat id does (#1132).

## Requirements

### Requirement: A new chat's first reply shows its streamed progress

When the first message of a new chat is sent, the page SHALL show the reply's streamed progress, such as reasoning, tool rows and the running image card. This SHALL hold even when the reply's live updates reach the page before the page knows the new chat's id. Updates of other chats SHALL still not be shown.

#### Scenario: Live updates arrive before the chat id

- **WHEN** the live updates of a new chat's first reply reach the page before the answer that carries the new chat's id
- **THEN** once the id is known, the page shows those updates in their order, including the running image card while the image is still being created

#### Scenario: Updates of another chat during a first send

- **WHEN** live updates of another chat arrive while a new chat's first send waits for its id
- **THEN** they are not shown in the new chat

#### Scenario: Updates that arrive during the replay

- **WHEN** new live updates of the chat arrive while the held updates are being shown
- **THEN** they are shown after all held updates, so the reply's text keeps its order

#### Scenario: The reply finished before the chat id was known

- **WHEN** a new chat's first reply finishes before the page knows the chat's id
- **THEN** once the id is known, the reply is shown as finished

### Requirement: A message sent while a new chat is opening is kept

When the user sends the first message of a new chat before the page has finished preparing that new chat, the page SHALL keep showing the message and SHALL adopt the chat the server created for it. Preparing the new chat SHALL NOT clear a message that was already sent.

#### Scenario: The first message is sent while the new chat is still loading its defaults

- **WHEN** the user sends the first message of a new chat while the page is still waiting for the requests that prepare the composer's defaults
- **THEN** the message stays on the page, and the page moves to the chat the server created for it

#### Scenario: Opening a new chat still starts empty

- **WHEN** the user opens a new chat from an existing chat
- **THEN** the new chat shows no messages and no files, as before

### Requirement: A first message carries the new chat's full default selection

When the user sends the first message of a new chat while the page is still setting up the composer's selection (the draft, the URL parameters and the selected model's default tools, Skills, filters and features), the system SHALL show the message at once and SHALL send its request only after that setup has finished, so that the request carries the complete selection. If the setup does not finish within a bounded wait, the system SHALL send the request with the selection it has.

#### Scenario: Sent while a draft is being restored

- **WHEN** the user starts a new chat in a tab whose saved draft holds another tool selection, and sends the first message as soon as the composer takes it
- **THEN** the message appears at once, and its request carries the selected model's default tools, Skills and filters, not the draft's selection

#### Scenario: Sent while the function and Skill lists are loading

- **WHEN** the user sends the first message right after a fresh load, while the function and Skill lists are still loading
- **THEN** the message appears at once, and its request carries the selected model's default tools, Skills and filters

#### Scenario: Setup never finishes

- **WHEN** a request the setup waits on never answers
- **THEN** the message is still sent after the bounded wait, with the selection the page has

#### Scenario: A second message during the wait

- **WHEN** the user sends a second message while the first message's request is still waiting for the setup
- **THEN** the second message is sent after the first, in the same new chat

#### Scenario: Leaving during the wait

- **WHEN** the user opens another chat while the first message's request, and a message queued behind it, are still waiting for the setup
- **THEN** neither message is sent, and nothing is added to the chat now open

#### Scenario: Toggling a temporary chat during the wait

- **WHEN** the user turns the temporary chat on or off while a first message's request is still waiting for the setup
- **THEN** the message is not sent, its reply is no longer shown as in progress, and the user can send again

#### Scenario: A default tool needs sign-in

- **WHEN** the model's default tools include one that needs an OAuth sign-in while a first message waits
- **THEN** the message is sent first, and the sign-in redirect is left to a later setup

#### Scenario: A new chat opened in place after a waiting first message

- **WHEN** a first message is still waiting for the setup, the user opens a new chat in place, and the model's default tools include one that needs an OAuth sign-in
- **THEN** the waiting message is not sent, and the new chat's setup starts the sign-in redirect as it would without the dropped message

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

### Requirement: Reply actions write no chat row before the chat has an id

While a new chat has no id, because its first answer has not named it or its first send failed, actions on its replies SHALL NOT request a chat-row read or write without an id. This covers: deleting a message, switching branches from the Overview, merging responses, running a response action, and rating a reply. The action's effect SHALL stay on the page. Once the chat has an id, the same actions SHALL write to that chat as before.

#### Scenario: Reply actions after an early Stop in a new chat

- **WHEN** in a new chat whose first send was stopped before its answer, the user saves a reply as a copy, deletes a sibling, clicks an Overview node, rates a reply or runs a response action
- **THEN** no request goes to `/api/v1/chats/` or `/api/v1/chats//…`, and no unhandled error or error toast appears

#### Scenario: Reply actions after a failed first send

- **WHEN** a new chat's first completion request fails and the user deletes a reply, clicks an Overview node, rates a reply or runs a response action
- **THEN** no request goes to `/api/v1/chats/` or `/api/v1/chats//…`

#### Scenario: After the chat has an id

- **WHEN** the chat has its id and the user runs the same actions
- **THEN** each one writes to `/api/v1/chats/{id}` as before

### Requirement: A note chat's new draft starts without the previous draft's messages

When the user starts a new chat in a note's chat panel, messages of the previous draft that were not yet sent SHALL NOT be sent, and SHALL NOT appear in the new draft's queue. This covers a first message that is still waiting for the setup and every message queued behind it or behind its own upload, with the message queue on or off. The new draft SHALL then send its own messages as a draft with no such history does. A message queued in a saved note chat SHALL stay with that chat.

#### Scenario: New Chat while a draft's first message waits

- **WHEN** in a note chat draft the first message is still waiting for the setup, a second message is queued behind it, and the user starts a new chat in the panel
- **THEN** the new draft shows neither message and its queue is empty

#### Scenario: Sending in the new draft

- **WHEN** the user then sends a message in the new draft and its answer finishes
- **THEN** that message is sent once in a chat created for the new draft, and neither message of the previous draft is sent

#### Scenario: Message queue turned off

- **WHEN** the same happens with the message queue turned off
- **THEN** the outcome is the same

#### Scenario: A message queued behind its upload

- **WHEN** in a note chat draft the first message is still waiting for the setup, a second message is queued while its file uploads, the user starts a new chat in the panel, and the upload then finishes
- **THEN** the new draft's queue is empty, and the message is not sent

#### Scenario: A message queued in a saved note chat

- **WHEN** in a saved note chat a message is queued behind a send that was stopped before its answer, and the user starts a new chat in the panel
- **THEN** the message is not sent from the new draft, stays queued for the saved chat, and is sent there when the user returns to it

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

In a chat that has no id and holds a failed reply, because its first send failed, "Send now" on a queued message SHALL NOT send a request. It SHALL show the error the composer shows after a failed reply, and the message SHALL stay queued. When the user regenerates the failed reply and its answer names the chat, the queued message SHALL follow into that chat and go out with its id. A note chat draft and a temporary chat, which get their id in the send, are not covered.

#### Scenario: Send now after a failed first send

- **WHEN** a new chat's first send fails, by a rejected request or by an error answer, a message is queued behind it, and the user presses "Send now" on it
- **THEN** no request goes out, the error is shown, and the message is still queued

#### Scenario: Regenerate after the refusal

- **WHEN** the user then regenerates the failed reply and its answer names the chat
- **THEN** the queued message goes out once, with that chat's id, after the regenerated reply ends

### Requirement: A queued message does not go out on its own in a chat whose first send failed

In a chat that has no id and holds a failed reply, because its first send failed, a queued message SHALL NOT be sent when its upload ends, when the user presses Escape in the composer, or when any other step moves the queue on. It SHALL stay queued and visible. When the user regenerates the failed reply and its answer names the chat, the queued message SHALL follow into that chat and go out with its id and its files. A new chat without messages is not covered: there a message queued behind its upload SHALL go out as the chat's first send when the upload ends. A note chat draft and a temporary chat, which get their id in the send, are not covered. When a save names a chat that had no id (the workspace is opened, or a message pair is generated in an empty new chat), its queued messages SHALL move to that id and stay visible.

#### Scenario: The upload ends after the first send failed

- **WHEN** a new chat's first send is in flight, the user sends a second message with a file that is still uploading, the first send then fails, and the upload ends
- **THEN** no request goes out, and the second message is still queued

#### Scenario: Regenerate takes the queue along

- **WHEN** the user then regenerates the failed reply and its answer names the chat
- **THEN** the queued message goes out once, with that chat's id and its file, after the regenerated reply ends

#### Scenario: Escape after the first send failed

- **WHEN** a new chat's first send failed with a message queued behind it, and the user presses Escape in the composer
- **THEN** no request goes out, and the message is still queued

#### Scenario: A save names the chat while a message is queued

- **WHEN** in a new chat without an id a message is queued behind its upload, and a save then names the chat
- **THEN** the message is still queued in that chat, and it goes out with the chat's id when the upload ends

#### Scenario: Send now with several models after an error answer

- **WHEN** a message is queued while a new chat's first send to several models is in flight, that send is answered with an error or rejected, and the user presses "Send now" on the message
- **THEN** no request goes out, the error is shown, and the message is still queued

#### Scenario: A first message queued behind its upload

- **WHEN** in a new chat without messages the user sends a message with a file that is still uploading, and the upload ends
- **THEN** the message goes out as the chat's first send

#### Scenario: That first message fails with another one queued

- **WHEN** a second message was queued while that first send was in flight, and the first send then fails
- **THEN** no request goes out for the second message, and it is still queued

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
