# webui-agent-publish-controls Specification

## Purpose

The publish switch in the agent editor and on the cards of editable agents, the dialog that lists unpublished dependencies and can co-publish the caller's own, the dependents confirmation, and the administrator's model list showing an agent's stored access without publishing it (Plan 3 WP2, #1064).

## Requirements

### Requirement: The agent editor has a publish switch

When it edits or creates an agent, the editor SHALL show a switch labelled with the key `Publish` (zh-CN 发布) beside the agent's name, on when the agent's grants hold `user:*:read`. Turning it on SHALL add `user:*:read` to the grants that are saved; turning it off SHALL remove every user-wildcard and anyone-wildcard grant; grants to named users and groups SHALL be kept in both cases. A caller may publish agents when the caller holds both `sharing.models` and `sharing.public_models`, or is an administrator. The switch SHALL be shown when the caller may publish agents or the agent is already published. A caller who may not publish SHALL NOT be able to turn it on. For a caller without `sharing.public_models` who is not an administrator, an on switch SHALL carry a note that saving unpublishes the agent, because the server removes the wildcard grant from whatever that caller saves; a caller who holds `sharing.public_models` without `sharing.models` keeps a published agent on save and SHALL see no note.

The access dialog SHALL be offered in the agent editor as before, next to the switch, to every caller, and the two SHALL show the same grants.

#### Scenario: An employee publishes

- **WHEN** an employee with the nine permissions turns the switch on in the editor of an agent whose dependencies are public, and saves
- **THEN** the stored grants hold `user:*:read` and the agent is published

#### Scenario: An employee unpublishes and named grants survive

- **WHEN** the agent also holds a read grant for one group and the employee turns the switch off and saves
- **THEN** the stored grants hold the group grant and no wildcard grant

#### Scenario: An employee keeps the access dialog

- **WHEN** an employee opens the agent editor
- **THEN** there are the 发布 switch and the control that opens the access dialog

#### Scenario: The switch follows the access dialog

- **WHEN** a caller who may publish opens the agent editor and chooses Public in the access dialog
- **THEN** the 发布 switch is on

#### Scenario: The access dialog follows the switch

- **WHEN** the caller then turns the 发布 switch off and opens the access dialog
- **THEN** the dialog shows Private

#### Scenario: A writer who may not publish edits a published agent

- **WHEN** a user without `sharing.public_models` who may write a published agent opens its editor
- **THEN** the switch is on, carries the note that saving unpublishes the agent, and cannot be turned on again once turned off

#### Scenario: A new agent is refused

- **WHEN** an employee creates an agent with the switch on and a dependency that is not public
- **THEN** the dependency dialog opens on the create page and no agent has been created

#### Scenario: An employee without the public-sharing permission

- **WHEN** a user without `sharing.public_models` opens the editor of their own unpublished agent
- **THEN** no 发布 switch is offered

### Requirement: Cards of editable agents have the same switch

A card of an agent the caller may write SHALL carry the same switch, under the same rule for showing it and for turning it on. Toggling it SHALL store the grants at once through the access-update endpoint and update the card's 未发布 mark. When the request is refused and the user closes the dialog without publishing, the agent SHALL stay unpublished and the switch SHALL return to off. A card has no save, so its switch SHALL NOT carry the note that saving unpublishes the agent. While one toggle of the page is under way, the switches of its cards SHALL NOT accept another. A request that fails for another reason SHALL be shown as an error and SHALL return the switch to the stored state.

#### Scenario: Publishing from a card

- **WHEN** the owner turns the switch on on the card of an agent whose dependencies are public
- **THEN** the agent is published and the card loses the 未发布 mark

#### Scenario: The refusal dialog is closed on a card

- **WHEN** the owner turns the switch on for an agent with a private dependency and closes the dialog
- **THEN** the switch is off and the card keeps the 未发布 mark

#### Scenario: A card of someone else's agent

- **WHEN** B looks at A's published agent, which B may not write
- **THEN** the card has no switch

#### Scenario: A writer who may not publish looks at the card of a published agent

- **WHEN** a writer without the permission to publish agents looks at the card of a published agent
- **THEN** the switch is on and the card carries no note about saving

#### Scenario: A second toggle while one is under way

- **WHEN** the access update of one card has not been answered yet
- **THEN** the switches of the page's cards are disabled until it is

#### Scenario: The access update fails

- **WHEN** the access update of a toggle is answered with a server error
- **THEN** an error is shown, the switch shows the stored state and the switches accept a toggle again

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

### Requirement: Dependents are confirmed in the interface

When unpublishing from the editor or a card, or deleting from a card, is refused with `agent_has_dependents`, a confirmation SHALL show the names of the teams and SHALL repeat the request with the confirmation when the user agrees. Declining SHALL leave the agent unchanged and, for a switch, return it to on. The confirmation of a delete SHALL say that the agent is deleted, not unpublished.

#### Scenario: Unpublishing a member from a card

- **WHEN** the owner turns the switch off on an agent that a published team lists
- **THEN** a confirmation names the team; on agreement the agent is unpublished; on refusal it stays published and the switch is on

#### Scenario: Deleting a member from a card

- **WHEN** the owner deletes that agent and agrees to the confirmation that names the team
- **THEN** the agent is deleted

#### Scenario: Declining the delete confirmation

- **WHEN** the owner deletes from its card an agent that a published team lists and declines the confirmation that names the team
- **THEN** the agent still exists and its card is listed

#### Scenario: Unpublishing a member in the editor

- **WHEN** the owner turns the switch off in the editor and saves
- **THEN** the same confirmation appears, and on agreement the save goes through

### Requirement: The administrator's model list shows an agent's stored access and does not publish it

The administrator's model list SHALL read an agent or team row's access from the grants stored for that model, SHALL show the row's kind, and SHALL NOT offer to make an agent or team row public or private, or to hide it; it SHALL offer to open the agent editor instead. An LLM row's public switch SHALL show the server's refusal message when the update is refused, and an LLM row's hide switch SHALL report success only when the update succeeded. The list's 全部隐藏 and 全部禁用 SHALL send no request for an agent or team row, and 全部隐藏 SHALL report success only when every request it sent succeeded. The list's LLM settings editor SHALL show the error of a failed save and stay open with the input.

#### Scenario: A published agent reads public

- **WHEN** an administrator opens the model list and an agent's stored grants include the wildcard read grant
- **THEN** the agent's row shows the badge 智能体 and reads 公共, and the 公共 view lists it

#### Scenario: An agent row offers the editor instead of publishing

- **WHEN** an administrator opens the menu of an agent or team row
- **THEN** it offers 编辑, which opens the agent editor, and offers neither 设为公开, 设为私有 nor 隐藏模型, so the list cannot replace the agent's grants

#### Scenario: An LLM row's refused switch says why

- **WHEN** an administrator switches an LLM row's access and the server refuses the update
- **THEN** a toast shows the refusal's message and the row keeps its label

#### Scenario: Hide all and disable all leave agent rows alone

- **WHEN** an administrator uses 全部隐藏 or 全部禁用 on a list that shows LLM, agent and team rows
- **THEN** requests are sent for the LLM rows only

#### Scenario: An LLM's second switch updates the row its first created

- **WHEN** an administrator hides an LLM that has no stored row, or toggles its enable switch, which creates the row, and then hides, shows or toggles it without reloading
- **THEN** the second request updates or toggles the stored row and succeeds, and the stored state matches the list

#### Scenario: A failed save keeps the LLM settings editor open

- **WHEN** an administrator saves an LLM's settings in the list's editor and the server refuses the create or the update
- **THEN** a toast shows the server's message, the editor stays open with the input, and a later successful save closes it and reloads the list

#### Scenario: Hide all reports a failed row

- **WHEN** 全部隐藏 sends a request for an LLM row and the server refuses it
- **THEN** the toast 更新状态失败 shows, not 已隐藏全部模型
