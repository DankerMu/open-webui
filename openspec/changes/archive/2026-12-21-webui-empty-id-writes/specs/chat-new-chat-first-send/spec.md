## ADDED Requirements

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
