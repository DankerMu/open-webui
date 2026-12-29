# chat-load-identity Specification

## Purpose

Keep the visible messages, controls and navigation bound to the chat that owns a load.

## Requirements

### Requirement: A load can update only its own chat

After each asynchronous wait, a load for a chat the page has left SHALL stop before applying any result, starting another read or redirecting. Its navigation SHALL stop before any further page update, read marker, queue processing or input restoration. A concurrent reload for the same chat SHALL remain eligible and preserve newer task state.

#### Scenario: An old task read finishes after the new chat is generating

- **WHEN** X's task read finishes after Y loads with an active task
- **THEN** the page keeps Y's URL, title, messages and Stop control

#### Scenario: A row, tags or error arrives late

- **WHEN** X's row or tags arrive or its read fails after the page has moved to Y
- **THEN** the page keeps Y's state and does not redirect or continue X's navigation

#### Scenario: The old read finishes before the new task read

- **WHEN** X finishes while Y still awaits its task read
- **THEN** X neither marks Y read nor ends its replies and Y can finish normally

#### Scenario: The same chat is reloaded by an event

- **WHEN** a navigation and event reload for Y overlap
- **THEN** the page can finish loading Y without discarding the event reload or overwriting newer task IDs

#### Scenario: The current chat cannot load

- **WHEN** the current chat read fails
- **THEN** the normal page returns home and an embedded page clears its spinner in place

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

### Requirement: Browser edits are scoped to the active conversation

Chat ownership checks SHALL locate the message, editor and save action in the active conversation even while a read-only sidebar preview displays another message with the same ID. The checks SHALL reject ambiguous matches within the active conversation.

#### Scenario: A preview duplicates the edited message ID

- **WHEN** an event for X completes after navigation to Y and the sidebar preview and Y both display a user message with the same ID
- **THEN** the browser check edits only the user message in Y, verifies its outgoing save and stored history contain Y's edit and reply, and finds no content from X
- **AND** the check does not require hiding the preview or assuming which message comes first

### Requirement: Late read rejection checks target the navigation that owns the read

The browser check for a rejected late chat read SHALL hold and reject the main navigation read for X, even when sidebar previews can fetch the same URL. It SHALL keep the checks of Y before and after release and account for each expected diagnostic exactly once.

#### Scenario: Sidebar preview timing competes with navigation

- **WHEN** the browser can open a preview before activation and the user navigates to X then Y
- **THEN** X's main read receives the held rejection only after Y has passed its first checks
- **AND** Y retains its content, controls, address, read marker count and task request count, with no unexpected errors

#### Scenario: An expected diagnostic is missing or repeated

- **WHEN** a rejected read has a missing or duplicate HTTP, chat API or component diagnostic
- **THEN** the check fails with the affected category and count without disclosing chat content or credentials
- **AND** unmatched errors remain detectable

### Requirement: Queued continuation checks read replies from the active conversation

The manual skill queue browser checks SHALL verify natural completion and replies after navigation only within the active messages container, even when another region contains the same message ID. They SHALL retain strict matching within that container.

#### Scenario: An external region duplicates the message ID

- **WHEN** the active conversation contains the expected reply and another visible region contains a different reply with the same ID
- **THEN** the check accepts the active reply regardless of node order and still checks that the queued message is sent only once in its source chat

#### Scenario: Only the external region matches or the active reply is ambiguous

- **WHEN** only the external reply has the expected text or the active conversation has duplicate matches
- **THEN** the browser check fails
