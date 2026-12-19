# webui-resource-create-transaction Specification

## Purpose

Creating a calendar, channel, note or prompt stores its row, a channel's memberships and its access grants in one transaction, so a failed grant write leaves nothing behind and the create can be retried (#1200).

## Requirements

### Requirement: A new calendar, channel, note or prompt is stored together with its grants

When a calendar, channel, note or prompt is created, the system SHALL store its row, a channel's memberships and the resource's access grants in one transaction. If any of these writes fails, none of them SHALL remain stored. The create route SHALL answer with the same status and detail as before.

#### Scenario: The grant write fails

- **WHEN** a calendar, channel, note or prompt is created and writing its access grants fails
- **THEN** the route answers an error as before, and no row, membership or grant of the new resource is stored

#### Scenario: A prompt create is retried

- **WHEN** a prompt create failed because its grant write failed, and the same command is created again with valid grants
- **THEN** the second create succeeds and is not refused as a command already taken

#### Scenario: A create succeeds

- **WHEN** a calendar, channel, note or prompt is created with valid grants
- **THEN** its row and exactly those grants are stored and returned as before
