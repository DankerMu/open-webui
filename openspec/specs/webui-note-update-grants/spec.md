# webui-note-update-grants Specification

## Purpose

A note update keeps the note's sharing unless the request sends new sharing (#1213).

## Requirements

### Requirement: A note update keeps the note's sharing unless it sends new sharing

When a note is updated through its update endpoint without access grants in the request, the system SHALL leave the note's access grants unchanged. When the request carries access grants, the system SHALL store them after the usual permission filtering.

#### Scenario: An update without access grants

- **WHEN** a client updates a shared note's title without sending access grants
- **THEN** the note keeps its title change and all of its previous access grants

#### Scenario: An update with access grants

- **WHEN** a client updates a note and sends access grants it is allowed to set
- **THEN** the note's access grants are replaced by the sent ones
