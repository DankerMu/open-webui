## ADDED Requirements

### Requirement: Chat metadata events preserve the active chat's history

The page SHALL apply chat-local results of title and tag events only to the owning chat. A metadata event SHALL NOT write a captured message into history. After a switch, a late success or failure SHALL leave the new chat's row, messages and navigation intact. Existing list, tag, embedded title and message edit behavior SHALL continue for the current chat.

#### Scenario: Title refresh returns after switching chats

- **WHEN** a title event for X waits for the list and completes after Y has loaded
- **THEN** Y retains its URL, title and messages, including a message with the same ID as X's
- **AND** a subsequent full save of Y contains no X content or extra X message

#### Scenario: Tags refresh after switching chats

- **WHEN** a tag event reads X and the response is consumed after Y has loaded
- **THEN** Y retains its own row, URL, title and messages
- **AND** a subsequent full save of Y contains no X message even when the message IDs differ

#### Scenario: A delayed refresh fails

- **WHEN** the title list or tag event read fails after Y has replaced X
- **THEN** the failure does not change Y or trigger an unhandled rejection

#### Scenario: Events for the current chat

- **WHEN** the current chat receives title, tag and ordinary message edits
- **THEN** its title and row update, the chat list and global tags refresh, and message edits appear
- **AND** an embedded title update is visible in the note's chat history
