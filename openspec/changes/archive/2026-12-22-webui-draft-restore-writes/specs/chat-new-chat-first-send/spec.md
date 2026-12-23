## MODIFIED Requirements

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
