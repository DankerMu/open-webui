# chat-row-write-order Specification

## Purpose

The order of the saves of one chat's stored JSON (`Chats`, `backend/open_webui/models/chats.py`; the rule is in `backend/open_webui/models/chat_row_write.py`): two saves of one chat do not overlap between a read and a commit, so that neither removes the other's change on a database without a row lock.

## Requirements

### Requirement: Writes to one chat keep each other's changes

The backend SHALL apply the saves of a chat's messages, params and title made through the chat store (`Chats`: `update_chat_by_id`, `update_chat_title_by_id`, `upsert_message_to_chat_by_id_and_message_id`, `delete_message_from_chat_by_id_and_message_id`, `add_message_status_to_chat_by_id_and_message_id`, `add_message_files_by_id_and_message_id`) one at a time per chat within one backend process, on every database: a save that starts while another save of the same chat is between its read and its commit SHALL wait for that commit and then read the row again. Saves of different chats SHALL NOT wait for each other. A save that fails SHALL NOT keep later saves of its chat waiting. Not covered: the repair a read of a chat may write back, and the sub-agent and timer writes into a parent chat.

#### Scenario: The page saves the chat's params while the backend saves the reply

- **GIVEN** a chat whose reply is stored without text, and a params update that has read the row and has not committed
- **WHEN** the backend saves the reply's text and the params update then commits
- **THEN** the stored chat holds the reply's text and the params

#### Scenario: Writes of two chats

- **GIVEN** a write of chat A that has read its row and has not committed
- **WHEN** a write of chat B starts
- **THEN** B's write finishes without waiting for A's
