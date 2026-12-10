## ADDED Requirements

### Requirement: The agent editor has a publish switch

When it edits or creates an agent, the editor SHALL show a switch labelled with the key `Publish` (zh-CN 发布) beside the agent's name, on when the agent's grants hold `user:*:read`. Turning it on SHALL add `user:*:read` to the grants that are saved; turning it off SHALL remove every user-wildcard and anyone-wildcard grant; grants to named users and groups SHALL be kept in both cases. The switch SHALL be offered when the caller holds both `sharing.models` and `sharing.public_models`, or is an administrator, or the agent is already published.

A caller who is not an administrator SHALL NOT be offered the access dialog in the agent editor. An administrator SHALL be offered the access dialog as before, next to the switch, and the two SHALL show the same grants.

#### Scenario: An employee publishes

- **WHEN** an employee with the nine permissions turns the switch on in the editor of an agent whose dependencies are public, and saves
- **THEN** the stored grants hold `user:*:read` and the agent is published

#### Scenario: An employee unpublishes and named grants survive

- **WHEN** the agent also holds a read grant for one group and the employee turns the switch off and saves
- **THEN** the stored grants hold the group grant and no wildcard grant

#### Scenario: An employee sees no access dialog

- **WHEN** an employee opens the agent editor
- **THEN** there is the 发布 switch and no control that opens the access dialog

#### Scenario: An administrator sees both

- **WHEN** an administrator opens the agent editor and chooses Public in the access dialog
- **THEN** the 发布 switch is on

#### Scenario: An employee without the public-sharing permission

- **WHEN** a user without `sharing.public_models` opens the editor of their own unpublished agent
- **THEN** no 发布 switch is offered

### Requirement: Cards of editable agents have the same switch

A card of an agent the caller may write SHALL carry the same switch, under the same offering rule. Toggling it SHALL store the grants at once through the access-update endpoint and update the card's 未发布 mark.

#### Scenario: Publishing from a card

- **WHEN** the owner turns the switch on on the card of an agent whose dependencies are public
- **THEN** the agent is published and the card loses the 未发布 mark

#### Scenario: A card of someone else's agent

- **WHEN** B looks at A's published agent, which B may not write
- **THEN** the card has no switch

### Requirement: A refused publish lists what is missing and can publish the caller's own dependencies

When a save from the editor or a toggle on a card is refused with `agent_publish_blocked`, a dialog SHALL open that lists every entry of `missing` with its kind and reason, using the name the refusal gives or else the name the agent's own data carries or else the id. The agent SHALL stay as it was stored before. An entry that is the caller's own knowledge base or native Skill with reason `unpublished` SHALL be selectable. The action 一并发布 SHALL give each selected dependency `user:*:read` while keeping its other grants, and then repeat the refused request. When a step fails, the dialog SHALL stop, show the error, and leave what was already published as it is. Entries of another kind, or not owned by the caller, SHALL be listed without a selection control.

#### Scenario: The caller's own knowledge base

- **WHEN** an employee publishes an agent that binds the employee's own private knowledge base
- **THEN** the dialog lists the knowledge base by name with a selection control, and the agent is not published

#### Scenario: Publish together

- **WHEN** the employee selects it and chooses 一并发布
- **THEN** the knowledge base holds `user:*:read`, the agent is published, and the dialog closes

#### Scenario: Someone else's Skill

- **WHEN** the refusal names a private native Skill another user owns
- **THEN** the dialog lists it without a selection control, and 一并发布 cannot publish it

#### Scenario: Part of the dependencies remain

- **WHEN** the employee publishes the selectable entries and one entry of another user remains
- **THEN** the repeated request is refused again and the dialog shows only what remains

#### Scenario: An employee's member or LLM

- **WHEN** the refusal names an unpublished member agent or an LLM that is not public
- **THEN** the entry is listed with its kind and has no selection control

### Requirement: Dependents are confirmed in the interface

When unpublishing from the editor or a card, or deleting from a card, is refused with `agent_has_dependents`, a confirmation SHALL show the names of the teams and SHALL repeat the request with the confirmation when the user agrees. Declining SHALL leave the agent unchanged and, for a switch, return it to on.

#### Scenario: Unpublishing a member from a card

- **WHEN** the owner turns the switch off on an agent that a published team lists
- **THEN** a confirmation names the team; on agreement the agent is unpublished; on refusal it stays published and the switch is on

#### Scenario: Deleting a member from a card

- **WHEN** the owner deletes that agent and agrees to the confirmation that names the team
- **THEN** the agent is deleted

#### Scenario: Unpublishing a member in the editor

- **WHEN** the owner turns the switch off in the editor and saves
- **THEN** the same confirmation appears, and on agreement the save goes through
