# webui-agent-member-dependents Specification

## Purpose

The 409 warning and its confirmation when a member of a published agent team is unpublished or deleted, and which teams and paths count (Plan 3 WP2, #1064).

## Requirements

### Requirement: Unpublishing or deleting a member of a published team asks first

When a published agent is listed in `meta.team.members` of at least one published agent, a request that would unpublish it (update or access update whose result lacks `user:*:read` while the stored grants hold it) or delete it SHALL be refused with status 409 unless the request carries `confirm_dependents=true`. The `detail` SHALL be an object with `code` equal to `agent_has_dependents`, a human-readable `message`, and `dependents`, a list of the `id` and `name` of each published team that lists the agent. A refused request SHALL change nothing. The permission checks of the three paths SHALL run before this check and SHALL be unchanged.

#### Scenario: Unpublishing a member through access update

- **WHEN** the owner removes `user:*:read` from an agent that a published team lists, without the confirmation
- **THEN** the answer is 409 with that team in `dependents`, and the agent is still published

#### Scenario: Unpublishing a member through update

- **WHEN** the owner updates the same agent with grants that lack `user:*:read`, without the confirmation
- **THEN** the answer is 409 and the stored row is unchanged

#### Scenario: Deleting a member

- **WHEN** the owner deletes a published agent that a published team lists, without the confirmation
- **THEN** the answer is 409 and the agent still exists

#### Scenario: Confirmed

- **WHEN** the same request is sent with `confirm_dependents=true`
- **THEN** it proceeds, and the team keeps the id in its member list

#### Scenario: A caller who may not write the agent

- **WHEN** a user who may not write the agent sends the delete, with or without the confirmation
- **THEN** the answer is the one delete gave before this change and no team is revealed

### Requirement: Only published teams count, and only these paths

An agent listed only by unpublished agents SHALL be unpublished or deleted without the confirmation. An unpublished agent SHALL be deleted without the confirmation, even when a published team lists it. A write that keeps the agent published SHALL NOT be refused. Import, sync and delete-all SHALL NOT perform this check.

#### Scenario: Listed by a private team only

- **WHEN** the owner deletes an agent that only an unpublished agent lists as a member
- **THEN** the delete succeeds without the confirmation

#### Scenario: Deleting an unpublished member

- **WHEN** the owner deletes an unpublished agent that a published team lists, without the confirmation
- **THEN** the delete succeeds, and the team keeps the id in its member list

#### Scenario: A change that keeps it published

- **WHEN** the owner changes the description of a published agent that a published team lists
- **THEN** the update succeeds without the confirmation

#### Scenario: No team lists it

- **WHEN** the owner unpublishes an agent that no agent lists
- **THEN** the request succeeds without the confirmation
