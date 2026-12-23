# chat-interrupted-reply-load Specification

## Purpose

Which replies a chat shows as generating after it is loaded (`loadChat`, `src/lib/components/chat/Chat.svelte`): a reply saved as not done ends when the chat has no active task, so that a row left by an interrupted send does not show a reply that generates for good.

## Requirements

### Requirement: A loaded chat shows no reply as generating without a task

When a chat is loaded and has no active task, the page SHALL show no reply as generating: every reply that is not done SHALL end, the current one and every other. A reply that waits for the user's answer to a question (a pending ask-user call) SHALL be kept as it is. A reply paused for a tool approval ends like any other; its approval controls stay. When the chat has an active task, replies that are not done SHALL stay as they are. The load SHALL end only the replies it found: a reply of a chat opened on the page meanwhile, or added to the chat during the load, is not ended by it.

#### Scenario: A saved chat whose send never reached the backend

- **GIVEN** a chat saved by a send to several models, whose row holds the send's replies as not done, and no active task
- **WHEN** the chat is loaded
- **THEN** every column of that send has ended, each shows its buttons, and the group's action bar shows

#### Scenario: A chat with an active task

- **GIVEN** the same saved chat, and an active task for it
- **WHEN** the chat is loaded
- **THEN** the columns that are not done stay as generating, and Stop shows

#### Scenario: A reply that waits for the user

- **GIVEN** a chat with no active task and a reply that is not done and has a pending ask-user call
- **WHEN** the chat is loaded
- **THEN** that reply is not ended

#### Scenario: Another chat is opened while a load reads its tasks

- **GIVEN** a load of chat X that waits for its task read, and chat Y, which has an active task and a reply that is not done, opened on the same page meanwhile
- **WHEN** X's task read answers with no task
- **THEN** Y's reply is not ended, and after Y's own load it shows as generating and Stop shows
