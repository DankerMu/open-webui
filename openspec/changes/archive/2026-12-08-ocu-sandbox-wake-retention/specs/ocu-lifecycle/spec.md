## MODIFIED Requirements

### Requirement: Explicit resume and observed launch

Tool and MCP paths SHALL return a running sandbox. When neither sandbox nor valid metadata exists they SHALL create one. For an exited, created, paused or restarting sandbox, or an absent sandbox with valid metadata, they SHALL perform the same locked transition as launch within the same lock acquisition and continue only after observing running. Every transition that reaches running, on either path, SHALL leave a fresh host idle window, so a reaper tick within one idle timeout cannot stop the sandbox. Launch SHALL return200 only after observing running: running is idempotent; exited/created start; paused receives a fresh host idle window before unpause; restarting waits within a bounded deadline. An absent container with valid metadata SHALL recreate using server-side credential fallbacks only, on both the launch and the tool path. A non-running create-conflict winner SHALL return explicit failure without deletion, on both paths. Dead, readiness timeout, engine refusal, a legacy paused sandbox without migration evidence and corrupt metadata SHALL return explicit failure through the existing lifecycle error contract without deleting the sandbox or metadata, on both paths. Internal launch/describe and restart/resurrect aliases SHALL enforce the internal token and canonical chat guard.

#### Scenario: Stopped tool call

- **WHEN** a tool or MCP request arrives for an exited, created, paused, restarting or absent-with-metadata chat
- **THEN** the sandbox is brought to running with the launch semantics and the request runs in it
- **AND** a sandbox woken an hour after an idle stop is still running after the next reaper tick

#### Scenario: Tool call on an unrecoverable sandbox

- **WHEN** a tool or MCP request arrives for a dead sandbox, or the transition hits engine refusal, readiness timeout, legacy pause without migration evidence or corrupt metadata
- **THEN** the request returns that explicit lifecycle error and the sandbox and metadata are neither removed nor recreated

#### Scenario: Launch failure preserves state

- **WHEN** launch encounters dead, engine refusal, restart timeout or corrupt metadata
- **THEN** it returns an explicit error and neither removes nor recreates the sandbox

#### Scenario: Never created

- **WHEN** launch is requested with neither sandbox nor metadata
- **THEN** it returns409 with literal `never_created` and creates nothing

#### Scenario: Recreate from metadata

- **WHEN** launch or a tool request finds an absent sandbox with valid metadata
- **THEN** it recreates from server-side credential fallbacks, never from request credentials, and proceeds only after observing running

#### Scenario: Internal authorization refused

- **WHEN** internal launch or describe receives a missing or invalid internal token
- **THEN** authorization fails before Docker access or metadata mutation

#### Scenario: Repeated launch

- **WHEN** launch is repeated for a running sandbox
- **THEN** it returns running without restarting or recreating the sandbox

### Requirement: Non-mutating describe

Authorized describe SHALL return200 `{state, revision, views, cli_badge}` for every canonical chat without creating or changing a sandbox, except that a chat holding a deletion tombstone SHALL return410 with reason `chat_deleted`. State is running, stopped or never_created; revision SHALL be the validated persisted broker counter, or0 if no index exists, without reconciling files or creating an index. Invalid authority SHALL fail explicitly rather than return0. Views include browser/terminal only while running; cli_badge matches `/api/runtime/cli`.

#### Scenario: Running without terminal

- **WHEN** the sandbox is running but ttyd is inactive
- **THEN** describe returns running and does not start anything

#### Scenario: Absent or paused

- **WHEN** the sandbox is paused or absent with valid metadata
- **THEN** describe returns stopped and state remains unchanged

#### Scenario: Persisted revision after reconciliation

- **WHEN** listing has persisted a nonzero revision and describe is called for a running or stopped sandbox
- **THEN** describe returns that revision without scanning outputs or changing the index

#### Scenario: Missing or corrupt index

- **WHEN** describe has no persisted index
- **THEN** it returns revision0 without creating the index
- **AND** a corrupt index instead returns an explicit failure without reset

#### Scenario: Deleted chat

- **WHEN** describe is called for a chat holding a deletion tombstone
- **THEN** it returns410 `chat_deleted` and creates nothing

## ADDED Requirements

### Requirement: Stopped sandbox retention

While OCU is online, the host reaper SHALL remove a sandbox container whose status is exited or created and whose engine-recorded stop time is at least `SANDBOX_RETENTION_DAYS` days old. When the stop time is the engine's zero time, the creation time SHALL be used instead. Removal SHALL include the chat's `chat-<id>-workspace` volume. It SHALL keep the chat directory under the data root, including workspace outputs, metadata and the broker index. The reaper SHALL revalidate container identity, status and age under the lifecycle lock immediately before removal. Running, paused, restarting and dead containers SHALL never be removed by retention, and neither SHALL a container whose timestamps do not parse. The reaper SHALL record the retention before removing the container. A volume that could not be removed, including after an interruption between container and volume removal, SHALL be retried on a later tick. `SANDBOX_RETENTION_DAYS` SHALL default to 30 when unset; any other value that is not a positive integer SHALL refuse startup.

#### Scenario: Retention period elapsed

- **WHEN** a sandbox has been exited for longer than the retention period
- **THEN** its container and workspace volume are removed and its outputs and metadata remain
- **AND** the next tool request for that chat recreates a sandbox that sees the existing outputs

#### Scenario: Within the retention period or not stopped

- **WHEN** a sandbox stopped less than the retention period ago, or is running, paused, restarting or dead
- **THEN** retention leaves it in place

#### Scenario: Restarted before removal

- **WHEN** a sandbox is launched between the age check and removal
- **THEN** revalidation under the lock keeps it

#### Scenario: Invalid retention configuration

- **WHEN** `SANDBOX_RETENTION_DAYS` is empty, zero, negative or not an integer
- **THEN** the server refuses to start

### Requirement: Internal sandbox deletion

`DELETE /internal/sandbox/{chat_id}` SHALL enforce the internal token and canonical chat guard before any engine or filesystem access, refusing a non-canonical id with400. Under the lifecycle lock it SHALL, in order, remove the chat's container (stopping it if running) and its workspace volume, write a deletion tombstone, and remove every chat-scoped file under the data root except the lifecycle lock entry and the tombstone. The tombstone SHALL be written even when the chat directory did not yet exist. It SHALL report which of the three were removed. Any later create-capable lifecycle acquisition for a tombstoned chat, other than a repeated delete, SHALL refuse with410 and reason `chat_deleted`. The tombstone SHALL be checked only after the cross-process lock is held, so no tool call, launch, outputs or Office write, including one already waiting on the lock in another worker, recreates the chat's sandbox or files. It SHALL be idempotent: a repeated call succeeds and reports nothing removed. An engine or filesystem failure SHALL return an explicit error with reason `delete_failed`, and a retry SHALL complete the remaining steps. The deployment proxy SHALL NOT route this endpoint from browsers.

#### Scenario: Delete a running sandbox

- **WHEN** an authorized delete names a chat with a running sandbox
- **THEN** the container and workspace volume are removed, the chat directory holds only the lifecycle lock and the tombstone, and the response reports all three removed

#### Scenario: Repeated or unknown chat

- **WHEN** an authorized delete names a chat that has nothing left, or a chat that OCU has never seen
- **THEN** it succeeds, reports nothing removed and leaves a tombstone that refuses a later first tool call

#### Scenario: Creator queued behind the delete

- **WHEN** a tool request for the chat in another worker process has opened the lock file and is blocked on the cross-process lock while the delete runs
- **THEN** after the delete it is refused with `chat_deleted` and creates no container, volume or files

#### Scenario: Unauthorized delete

- **WHEN** the internal token is missing or invalid, the chat id is not canonical, or the request comes through the deployment proxy
- **THEN** nothing is removed and no engine call is made
