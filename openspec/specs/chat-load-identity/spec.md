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
