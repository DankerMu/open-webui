## MODIFIED Requirements

### Requirement: A refused publish lists what is missing and can publish the caller's own dependencies

When an agent create, edit or card publish is refused with `agent_publish_blocked`, the dialog SHALL list every `missing` entry by kind and reason, using the name supplied, then the agent's own name for the same kind and key, then the raw key. It SHALL NOT fetch private names. The refused request SHALL leave the stored agent unchanged.

An entry SHALL be selectable only when its reason is `unpublished`, the caller owns it and the caller may publish its kind. Knowledge bases require `sharing.knowledge` and `sharing.public_knowledge`. Native and uploaded skills require `workspace.skills`, `sharing.skills` and `sharing.public_skills`. Administrators meet the permission conditions but still must own the dependency. Uploaded skills additionally require OCU workspace enabled. All other entries SHALL remain visible without a selection control.

一并发布 (`Publish together`) SHALL publish only the selected dependencies, distinguished by kind and key, preserving named grants. For `uploaded_skill` it SHALL request `POST /api/v1/ocu/skills/{name}/publish` with `{"published":true}` and require the same `name` and `published:true` in the response. A failed request or missing confirmation of `user:*:read` SHALL stop the sequence, name the failed dependency inside the dialog without exposing the server text, retain successful changes and leave the agent request unrepeated. After all selected dependencies succeed, the dialog SHALL retry the original request exactly once. Closing the dialog SHALL prevent subsequent steps and retries, without undoing completed publications.

For a native `skill`, 一并发布 SHALL send only `{"published":true}` to `POST /api/v1/skills/id/{id}/access/update`. It SHALL verify that the returned native skill has the selected ID and the stored `user:*:read` grant before proceeding. Neither the editor nor the card SHALL replay a stale list of named grants.

#### Scenario: Directed grants change while the refusal dialog is open

- **WHEN** an administrator removes group A and adds group B to the author's native skill after the refusal and the author chooses 一并发布 in either entry point
- **THEN** the native skill retains B and gains public read without restoring A
- **AND** a response naming another native ID or lacking public read stops the sequence without retrying the agent

#### Scenario: The caller's own knowledge base

- **WHEN** an employee publishes an agent that binds the employee's own private knowledge base
- **THEN** the dialog lists the knowledge base by name with a selection control, and the agent is not published

#### Scenario: Publish together

- **WHEN** the employee selects it and chooses 一并发布
- **THEN** the knowledge base holds `user:*:read`, the agent is published, and the dialog closes

#### Scenario: A step fails half way

- **WHEN** the employee selects a knowledge base and a Skill, the knowledge base is published and the request for the Skill fails
- **THEN** the dialog names the Skill it could not make public, the knowledge base holds `user:*:read`, the Skill does not, and the agent is still unpublished

#### Scenario: The caller may not publish knowledge bases

- **WHEN** the refusal names the caller's own private knowledge base and the caller lacks `sharing.public_knowledge`
- **THEN** the entry is listed without a selection control

#### Scenario: Someone else's Skill

- **WHEN** the refusal names a private native Skill another user owns
- **THEN** the dialog lists it without a selection control, and 一并发布 cannot publish it

#### Scenario: Part of the dependencies remain

- **WHEN** the employee publishes the selectable entries and one entry of another user remains
- **THEN** the repeated request is refused again and the dialog shows only what remains

#### Scenario: An employee's member or LLM

- **WHEN** the refusal names an unpublished member agent or an LLM that is not public
- **THEN** the entry is listed with its kind and has no selection control

#### Scenario: Publish the author's package from the editor or a card

- **WHEN** the caller owns a private package with a group grant and has permission to publish it, and a create, edit or card publish is refused on that package
- **THEN** its row is selectable and 一并发布 adds public read while keeping the group grant
- **AND** if no dependency still blocks publication, one retry completes the original operation and the dialog closes

#### Scenario: A native ID and a package name coincide

- **WHEN** both are listed as missing and the author selects only the uploaded package
- **THEN** only the package is published, the native skill stays private and the retry lists the remaining dependency

#### Scenario: A package cannot be offered

- **WHEN** the package belongs to another user, is missing, OCU workspace is disabled or the non-admin owner lacks any required permission
- **THEN** the refusal lists it without a checkbox and issues no package publication request

#### Scenario: The package remains private

- **WHEN** an earlier step succeeded but the package request fails, returns another name or returns `published:false`
- **THEN** the dialog names the failed package, later steps and the retry do not run and earlier successful publications remain

#### Scenario: The user closes the dialog during publication

- **WHEN** the user closes the dialog before the current step returns
- **THEN** the current step can finish but no further dependency or agent request is sent
