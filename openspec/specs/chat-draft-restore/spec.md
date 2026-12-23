# chat-draft-restore Specification

## Purpose

Restoring a saved composer draft changes the page only: it writes neither the user's settings nor a chat's saved parameters, and it does not change the tool permission mode of a saved chat (#1259).

## Requirements

### Requirement: Restoring a saved draft changes nothing that is saved

When a chat page finds a saved draft and restores it, the page SHALL NOT write the user's settings or a chat's saved parameters. In a new chat on a chat page the draft's tool permission mode SHALL become the page's mode: the first message is sent with it and the chat is created with it. In a saved chat, and in a note's chat panel, the draft's mode SHALL NOT apply: the page SHALL show and send the mode saved for the chat, or the user's setting when the chat has none. A choice in the Tool Permissions menu SHALL still be saved for the user and for the chat.

#### Scenario: A new chat opened with a saved draft

- **WHEN** the user opens a new chat in a tab that holds a saved draft whose tool permission mode differs from the user's setting
- **THEN** the composer shows the draft's text, nothing is written, the first message is sent with the draft's mode, and the chat is created with that mode

#### Scenario: A saved chat with its own mode opened with a saved draft

- **WHEN** the user opens a saved chat that has a saved tool permission mode, in a tab that holds a draft for it with another mode
- **THEN** neither the user's settings nor the chat's saved parameters are written, and the next message is sent with the chat's saved mode

#### Scenario: A saved chat without a mode opened with a saved draft

- **WHEN** the user opens a saved chat that has no saved tool permission mode, in a tab that holds a draft for it whose mode differs from the user's setting
- **THEN** nothing is written, the chat still has no saved mode, and the next message is sent with the mode of the user's setting

#### Scenario: A note chat panel opened with a saved draft

- **WHEN** the user opens a note's chat panel that has no chat yet, in a tab whose saved new-chat draft holds another tool permission mode than the user's setting
- **THEN** nothing is written, the panel shows the mode of the user's setting, and the first message is sent with that mode

#### Scenario: A mode chosen in the menu

- **WHEN** the user chooses a tool permission mode in the menu of a saved chat
- **THEN** the choice is saved for the user and for the chat, and the next message is sent with it
