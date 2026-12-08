# ocu-upload-busy-test Specification

## Purpose

Keeps OCU's concurrent re-import upload test deterministic: it accepts the documented busy discovery note on at most one response, and a forced-busy test covers that branch without relying on a race.

## Requirements

### Requirement: The concurrent re-import test accepts only the documented busy note

OCU's concurrent re-import test SHALL accept a 200 response that carries `discovery: {"status": "failed", "reason": "busy"}` on at most one of its two responses. It SHALL still fail on:

- any other `discovery` value;
- `busy` on both responses;
- any body difference outside `discovery`.

The busy branch SHALL also be exercised deterministically, not by repeated runs.

#### Scenario: One response is busy

- **WHEN** one of the two concurrent re-imports returns the busy note and the other returns none
- **THEN** the test passes, and the file set and restore checks still hold

#### Scenario: Another discovery failure

- **WHEN** a response carries `discovery` with a reason other than `busy`
- **THEN** the assertion fails

#### Scenario: Forced busy

- **WHEN** `sync_chat_resources` raises `DiscoveryError("busy")` for one re-import
- **THEN** that response is 200 with exactly the busy note, the file is stored once, and the restore state holds
