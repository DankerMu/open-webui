# webui-resource-update-transaction Specification

## Purpose

An update of a calendar, channel, note or prompt stores its row changes and its new access grants together, so a failed update never leaves the old content under the new grants (#1211). The create side is `webui-resource-create-transaction`.

## Requirements

### Requirement: An update of a calendar, channel, note or prompt writes its row and grants together

When a calendar, channel, note or prompt is updated with new access grants, the system SHALL store the row's changes and the new grants in one transaction, whatever the database session-sharing setting. If storing either fails, the system SHALL leave both the row and its grants as they were.

#### Scenario: The row cannot be stored

- **WHEN** an update changes a resource's grants and its row cannot be stored
- **THEN** the resource keeps its previous content and its previous grants

#### Scenario: A valid update

- **WHEN** an update changes a resource's name and its grants, and both can be stored
- **THEN** the stored row has the new name and the resource has the new grants

#### Scenario: A prompt's version history records the grants it was saved with

- **WHEN** a prompt is updated with new grants
- **THEN** the version recorded for that update lists the new grants
