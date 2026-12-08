## ADDED Requirements

### Requirement: Company system prompt from a Markdown file

The deployment SHALL inject the content of `prompts/system-prompt.md` from the deployment directory into the system message of every chat request, ahead of the Computer Use prompt, reading the file on each request so edits apply to the next message without a restart. An empty file SHALL inject nothing. A missing, oversized or non-UTF-8 file SHALL make `up.sh` refuse to start and SHALL make chat requests fail with an error naming the file.

#### Scenario: Edit takes effect

- **WHEN** an operator saves new text into `system-prompt.md` with an editor that replaces the file
- **THEN** the next chat request's system message starts with the new text (after any model-level system prompt), without restarting any container

#### Scenario: Works without OCU

- **WHEN** computer-use-server is unavailable or the chat is temporary
- **THEN** the company prompt is still injected

#### Scenario: Empty file

- **WHEN** the file is empty or only whitespace
- **THEN** the system message is unchanged by this filter

#### Scenario: Broken file

- **WHEN** the file is missing, larger than 64 KiB, or not valid UTF-8
- **THEN** `up.sh` exits non-zero before any compose command, and a chat request fails with an error naming the file

#### Scenario: Order with the Computer Use prompt

- **WHEN** both filters run for a saved chat
- **THEN** the company prompt precedes the Computer Use prompt in the same system message, whichever filter runs first
