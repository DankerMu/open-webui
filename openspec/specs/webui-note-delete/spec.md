# webui-note-delete Specification

## Purpose

A note delete either removes the note with its pins and sharing, or fails visibly and changes nothing (#1220).

## Requirements

### Requirement: A failed note delete is reported and changes nothing

When a note cannot be deleted, the system SHALL answer the delete request with an error, SHALL NOT announce the note as deleted, and SHALL leave the note, its pins and its access grants as they were. A successful delete SHALL remove the note together with its pins and access grants.

#### Scenario: The delete fails

- **WHEN** the owner deletes a shared, pinned note and the note cannot be removed
- **THEN** the request answers an error, no note-deleted event is sent, and the note keeps its sharing and its pin

#### Scenario: The delete succeeds

- **WHEN** the owner deletes a shared, pinned note
- **THEN** the request succeeds, a note-deleted event is sent, and the note, its pins and its sharing are gone
