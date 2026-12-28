# ocu-skill-registry-api Specification

## Purpose

Serve the external skill registry contract that OCU's skill manager already calls, so that OCU mounts exactly each user's enabled uploaded skills without any OCU server change.

## Requirements

### Requirement: Internal key authentication

The two registry endpoints SHALL accept a request only when its `X-Internal-Api-Key` header equals the configured `OCU_INTERNAL_TOKEN`, compared in constant time. They SHALL return 401 with an empty body in each of these cases: no header, a wrong value, or an empty or unset configured token. A browser session cookie or bearer token SHALL NOT grant access. When `ENABLE_OCU_WORKSPACE` is not `true`, both endpoints SHALL return 404.

#### Scenario: Cookie without key refused

- **WHEN** a request carries a valid administrator session cookie and no `X-Internal-Api-Key`
- **THEN** the response is 401

#### Scenario: Workspace disabled

- **WHEN** `ENABLE_OCU_WORKSPACE` is `false` and a request with the correct key calls either internal endpoint
- **THEN** each response is 404

#### Scenario: Empty configured token refuses everything

- **WHEN** `OCU_INTERNAL_TOKEN` is empty and a request sends `X-Internal-Api-Key:` with an empty value
- **THEN** the response is 401

### Requirement: Per-user enabled list in OCU format

With valid internal authentication, `GET /api/v1/ocu/skills/api/internal/user-config/{email}` SHALL return 200 with `{"email": <email>, "enabled_skills": [...]}`. It SHALL use the same read and effective enablement rules as that user's `GET /api/v1/ocu/skills/` under `ocu-uploaded-skill-preferences`. Every item with `enabled: true` SHALL yield exactly one object with fields `name`, `description`, `category: "user"`, `generation` and `zip_sha256`. The decision to include the package and its name, description, generation and digest SHALL come from one consistent snapshot of the live package, grants and personal eligibility. The generation is a random UUID encoded as 32 lowercase hexadecimal characters and the SHA-256 digest is 64 lowercase hexadecimal characters. No other items, labels, grant details or personal flags SHALL be sent. The query SHALL NOT load ZIP bytes. An email matching no user SHALL yield an empty list.

#### Scenario: Enabled set

- **WHEN** U has added readable employee-owned packages `a` and `b`, disabled `b` and never added the readable employee-owned package `c`, all owned by another employee
- **THEN** a fresh user-config lists only `a` with its current generation, SHA-256 and category `user`

#### Scenario: Default eligibility and switch

- **WHEN** U owns a private package, can read a published administrator-owned package and has a directed grant for another private administrator package
- **THEN** before any additions or disables, the first two appear and the directed package does not
- **AND** disabling U's own package removes it from the next response

#### Scenario: Administrator matches own list

- **WHEN** administrator M is outside the only group granted an employee's package `a` and M has no personal disable or addition
- **THEN** with administrator bypass on, the personal list shows `a` with `enabled: false`, and user-config omits it until M adds it
- **AND** with bypass off both the personal list and user-config omit it even after M added it

#### Scenario: A reader loses access

- **WHEN** U's only grant to a previously added package is revoked
- **THEN** the next successful registry read omits it and a fresh successful read after regrant includes it again unless personally disabled
- **AND** the old sandbox or offline cache can retain that generation, but cannot obtain a later private recreation through the old entry

#### Scenario: A registry read overlaps private recreation

- **WHEN** B's configuration is read while A deletes a package B had added and recreates it privately
- **THEN** B's response may include the old authorized generation or omit the entry, but cannot combine the old grant with the new generation, description or digest

#### Scenario: Unknown email

- **WHEN** the email matches no user
- **THEN** the response is 200 with `enabled_skills: []`

### Requirement: ZIP download

`GET /api/v1/ocu/skills/api/internal/skills/{name}/download?generation={generation}&zip_sha256={zip_sha256}` SHALL require the pair advertised in user-config. With the workspace enabled the server SHALL check the internal key before validating either parameter or disclosing package existence. A valid internal request SHALL return 404 for an absent package, including a reservation without a live row. For a live package, any missing, duplicate, malformed or stale parameter SHALL yield 409 without ZIP bytes. Only an exact match of name, generation and digest in one consistent read SHALL return 200 with that row's bytes and `application/zip`. Neither value grants access. The session-authorized browser download retains its separate contract without these parameters.

#### Scenario: Bytes match advertised hash

- **WHEN** OCU downloads `a` using its advertised generation and digest with the correct internal key
- **THEN** the body is the corresponding ZIP and its SHA-256 equals the advertised digest

#### Scenario: Deleted skill

- **WHEN** the internal key is valid and a deleted name is still reserved but has no live package
- **THEN** the response is 404 with no ZIP, even when the identity parameters are absent

#### Scenario: Guard before validation

- **WHEN** an internal download lacks a valid key and supplies malformed or missing parameters for an existing or unknown name
- **THEN** the response is an empty 401 in every case
- **AND** with OCU workspace disabled even a correctly authenticated request returns 404

#### Scenario: No name-only downgrade

- **WHEN** a correctly authenticated client requests a live package by name alone, omits one parameter, duplicates a parameter or supplies invalid hex lengths or uppercase hex
- **THEN** each response is 409 and no ZIP bytes are returned

#### Scenario: Replacement or recreation between listing and download

- **WHEN** the ZIP has been replaced in place and OCU presents the correct generation but the old digest
- **THEN** the response is 409 without a ZIP
- **AND** after deletion and private recreation, even an identical digest cannot make the old generation succeed

#### Scenario: Concurrent recreation

- **WHEN** a valid request for the old pair overlaps deletion and recreation under the same name
- **THEN** a successful response contains only the ZIP selected by that pair, or the client receives 404 or 409 without any bytes
