# ocu-uploaded-skill-ui Specification

## Purpose

Expose uploaded skills in three places: an administrator management tab, a personal preferences tab and a `/` menu group that names a skill in the outgoing message.

## Requirements

### Requirement: Slash menu group

When OCU workspace is enabled, typing `/` in the chat input SHALL show a 工作区 Skills group whenever at least one uploaded skill matches. The group SHALL use the caller's enabled uploaded set defined by `ocu-uploaded-skill-preferences`, independent of sandbox presence or model filters. Built-ins SHALL NOT appear in this group. Search SHALL match English or display names case-insensitively. Entries SHALL sort by shown name and show the display name first with secondary English name if present, otherwise the English name once.

Selecting a package SHALL insert a mention with id `ocu--{name}|{shown name}`, label `{shown name}` and `mentionSuggestionChar` of `/`. The sent message SHALL serialize it as `<$ocu--{name}|{shown name}>`. Historical labels and tool-call summaries SHALL continue using readable metadata even when a package has not been added or is personally disabled.

#### Scenario: Disabled skill absent

- **WHEN** a user has disabled `invoice-builder` and types `/`
- **THEN** `invoice-builder` is not in the 「工作区 Skills」 group

#### Scenario: Marker serialized

- **WHEN** `invoice-builder` has no display name and a user selects it from the group and sends the message
- **THEN** the request's user message content contains `<$ocu--invoice-builder|invoice-builder>`

#### Scenario: Display name shown and sent

- **WHEN** `invoice-builder` has display name `发票生成`, and a user types `/发票`, selects the entry and sends the message
- **THEN** all of the following hold:
  - the entry shows `发票生成` with `invoice-builder` as secondary text;
  - the inserted chip reads `发票生成`;
  - the request's user message content contains `<$ocu--invoice-builder|发票生成>`.

#### Scenario: English query still matches

- **WHEN** `invoice-builder` has display name `发票生成` and a user types `/invoice`
- **THEN** the entry is listed

#### Scenario: Readable but not added

- **WHEN** an employee can read another employee's package but has not added it
- **THEN** neither a search nor the unfiltered slash group offers it, but a historical matching tool call still uses its readable display name
- **AND** after adding it, the next menu offers it if it is not personally disabled

### Requirement: Hidden without workspace

With `features.enable_ocu_workspace=false`, the UI SHALL hide package creation, management, personal controls, binding selection, co-publication actions and the uploaded slash group. It SHALL make no calls to uploaded-skill endpoints. The skill center SHALL remain available for native skills. Stored uploaded agent bindings SHALL survive an unrelated save. Test each surface independently with the feature disabled.

#### Scenario: Admin tab hidden

- **WHEN** `features.enable_ocu_workspace` is false and an administrator opens Admin Settings
- **THEN** no 「工作区 Skills」 tab is shown and zero requests to `/api/v1/ocu/skills` are made

#### Scenario: Personal tab hidden

- **WHEN** `features.enable_ocu_workspace` is false and a user opens personal Settings
- **THEN** no 「工作区 Skills」 tab is shown and zero requests to `/api/v1/ocu/skills` are made

#### Scenario: Slash group hidden

- **WHEN** `features.enable_ocu_workspace` is false and a user types `/` in the chat input
- **THEN** no 「工作区 Skills」 group is shown and zero requests to `/api/v1/ocu/skills` are made

#### Scenario: Native-only center and agent editor

- **WHEN** OCU workspace is disabled and a user opens the skill center or edits an agent
- **THEN** the page offers only native skill controls, issues no package request and leaves stored package names intact
- **AND** a refusal for an existing uploaded dependency can still be displayed without offering to publish that package

### Requirement: Sent message shows the mention label

In a sent or received chat message, a `$` mention whose serialized form carries a label (`<$id|label>`) SHALL render the label after the trigger char. A `$` mention without a label SHALL render its id. This applies to uploaded-skill mentions and to native skill mentions.

#### Scenario: Uploaded skill bubble

- **WHEN** a sent message contains `<$ocu--invoice-builder|发票生成>`
- **THEN** the message shows `$发票生成`

#### Scenario: Mention without label

- **WHEN** a message contains `<$invoice-builder>`
- **THEN** the message shows `$invoice-builder`

### Requirement: Uploaded skill call row label

This requirement covers a message tool call whose tool is `view` and whose `path` argument is exactly `/mnt/skills/user/{name}/SKILL.md`, where `{name}` matches the upload-name grammar `^[a-z0-9][a-z0-9-]{0,63}$`. The `path` argument is read from the decoded call arguments, whether the message stores them as raw JSON or HTML-entity-encoded.

Shown name:

- The call SHALL be labelled with the skill's shown name for the viewing user: the display name from the user's granted list, enabled or disabled, else `{name}`.
- The shown name SHALL be `{name}` when the viewer cannot read the skill, when it no longer exists, and when loading the list failed.

Labels by state:

| State                                         | Full label                      |
| --------------------------------------------- | ------------------------------- |
| preparing or executing                        | 「正在读取技能：{shown name}…」 |
| done, succeeded                               | 「使用技能：{shown name}」      |
| done, with a failed status or an error result | 「读取技能失败：{shown name}」  |
| rejected, awaiting approval, awaiting input   | upstream text, unchanged        |

- The short label SHALL show the shown name.
- The status icon and the expanded input and output SHALL be unchanged.

Unaffected calls: built-in skills under `/mnt/skills/public/`, other paths, and other tools SHALL keep the upstream rendering.

Workspace disabled: the shown name SHALL be `{name}`, and the frontend SHALL NOT call any uploaded-skill endpoint.

#### Scenario: Done call with a display name

- **WHEN** a message holds a done, successful `view` call on `/mnt/skills/user/invoice-builder/SKILL.md`, and `invoice-builder` has display name `发票生成`
- **THEN** the row reads 「使用技能：发票生成」 and the short label reads `发票生成`

#### Scenario: Running call

- **WHEN** the same call is preparing or executing
- **THEN** the row reads 「正在读取技能：发票生成…」

#### Scenario: Failed call

- **WHEN** the same call is done with status `failed` or with an error result
- **THEN** the row reads 「读取技能失败：发票生成」 with the upstream error icon

#### Scenario: Approval state unchanged

- **WHEN** the same call awaits approval or was rejected
- **THEN** the row shows the upstream approval or denied text for `view`

#### Scenario: Built-in skill unchanged

- **WHEN** a message holds a done `view` call on `/mnt/skills/public/docx/SKILL.md`
- **THEN** the row shows the upstream `view` label

#### Scenario: Other paths unchanged

- **WHEN** a message holds a done `view` call on `/mnt/skills/user/invoice-builder/scripts/run.py`, on `/mnt/skills/user/../SKILL.md`, or with arguments that are not valid JSON
- **THEN** the row shows the upstream `view` label

#### Scenario: Disabled but readable skill

- **WHEN** the viewer disabled `invoice-builder`, which has display name `发票生成`
- **THEN** the done row still reads 「使用技能：发票生成」

#### Scenario: Unreadable, deleted or unloaded skill

- **WHEN** the viewer's granted list has no `invoice-builder`, or loading the list failed
- **THEN** the done row reads 「使用技能：invoice-builder」

#### Scenario: Workspace disabled

- **WHEN** `features.enable_ocu_workspace` is false and a message holds a done `view` call on `/mnt/skills/user/invoice-builder/SKILL.md`
- **THEN** the row reads 「使用技能：invoice-builder」 and zero requests to `/api/v1/ocu/skills` are made

### Requirement: Collapsed tool group summary

When adjacent tool calls or reasoning blocks are collapsed into one group, the group summary SHALL list a matching uploaded-skill `view` call (requirement "Uploaded skill call row label") as 「使用技能：{shown name}」, in place of `view`. Equal entries SHALL be counted as upstream counts equal tool names. Other calls in the summary SHALL be unchanged.

#### Scenario: Skill read followed by bash

- **WHEN** a message holds a done `view` call on `/mnt/skills/user/invoice-builder/SKILL.md` directly followed by a `bash_tool` call, and `invoice-builder` has display name `发票生成`
- **THEN** the collapsed group summary reads `Explored 使用技能：发票生成, bash_tool` in its localized form, without expanding the group

### Requirement: The skill center replaces both settings tabs

Neither administrator nor personal Settings SHALL show 工作区 Skills. When OCU workspace is enabled, desktop users SHALL manage personal package choices at `/workspace/skills`. Administrators SHALL retain access to all packages for management, including the read-grant dialog for users and groups. Administration alone SHALL NOT put a package in the user's readable or enabled list. Only administrators and the owner with `workspace.skills` SHALL be offered replacement, deletion and display-name editing. Employees SHALL have no named-grant controls. Publishing and withdrawing SHALL preserve existing named grants.

An authorized uploader SHALL be able to upload a ZIP and see the stored result without a page reload. The center SHALL show server rejection reasons, require confirmation before deletion and update its state only on successful writes. It SHALL explain that a new package starts private, eligible additions take effect on a newly created sandbox and user scripts run without review. It SHALL make both timing limits visible. Revocation or deletion can leave old files readable in a running sandbox until rebuilding. An in-place replacement can reach sandboxes already mounting the same package generation within minutes (roughly 60–420 seconds when a prompt refresh fetches the new archive). Deleting and recreating the name starts a new private generation whose files are isolated from those old mounts.

#### Scenario: The old settings entries are gone

- **WHEN** an administrator checks both settings menus or an employee opens personal Settings with OCU enabled
- **THEN** neither old tab appears and the skill center provides the applicable controls

#### Scenario: Upload and replace

- **WHEN** an administrator or authorized employee uploads a new valid package
- **THEN** its private card appears without reloading
- **AND** a successful same-name replacement updates the package without changing ownership, display name, publication or personal choices

#### Scenario: Rejected upload

- **WHEN** an employee tries to replace someone else's package or submits an invalid ZIP
- **THEN** the server's rejection reason is visible and no successful replacement is reported

#### Scenario: Administrator limits access

- **WHEN** an administrator opens package management with administrator read bypass disabled
- **THEN** even a package outside the administrator's readable list is available for grant management without making it available for personal use
- **AND** an employee cannot open the named-grant dialog

#### Scenario: Timing notice shown

- **WHEN** an owner or administrator opens package management
- **THEN** the revocation and replacement notices are both visible and distinguish in-place replacement from private recreation after deletion

#### Scenario: Delete needs confirmation

- **WHEN** the caller cancels a deletion
- **THEN** no delete request is sent and the package remains
- **AND** after confirmation and a successful delete the package leaves the list

### Requirement: Package labels and personal switches in the skill center

A 脚本包 card SHALL show the display name first and English name second when a label exists, otherwise the English name once. A manager SHALL see the stored label in the editing field. Saving or clearing it SHALL reflect the server result. A rejected value SHALL stay in the field with the server reason and leave the stored value unchanged.

A reader SHALL be able to change the personal switch independently of adding or removing the package. The switch SHALL reflect the stored personal choice, distinguish a package still requiring 添加 and persist across sessions. A failed change SHALL show an error and restore the previous state. The user SHALL see the effects of their own changes on subsequent menu opens without reloading the page.

#### Scenario: Save and clear a display name

- **WHEN** the owner saves `发票生成` for `invoice-builder` and reloads
- **THEN** the field holds `发票生成` and the card shows both names
- **AND** clearing the label restores just `invoice-builder`

#### Scenario: Rejected value

- **WHEN** an administrator saves a 33-character label
- **THEN** the server's reason is shown, the field keeps the typed text and the stored name is unchanged

#### Scenario: Switch persists

- **WHEN** a reader disables an added package, removes it, adds it again and reloads
- **THEN** the switch remains off and the package is absent from the uploaded slash group until the reader enables it

#### Scenario: Failed toggle

- **WHEN** a reader changes a switch and the server refuses the change
- **THEN** the user sees an error, the old value returns and no other user's choice changes

### Requirement: Reopening upload after a successful employee upload

The employee browser check SHALL reopen upload with an ordinary click after observing the successful receipt, even when the notification covers the upload control. A failed interaction SHALL leave the original failure identifiable and clean up only data created by the case.

#### Scenario: The upload receipt covers the next action

- **WHEN** a successful first upload displays a receipt over the upload action
- **THEN** the employee can reopen upload after dismissal and the existing rejection and replacement checks still run

#### Scenario: The second click fails

- **WHEN** the employee cannot reopen upload
- **THEN** the failure identifies the interaction and the case removes its own resources without changing an unrelated package or the next case's initial count

### Requirement: A reopened slash menu checks the current personal choice

The personal switch browser check SHALL verify the current menu request and rendered result after returning to a new chat in the same document. The check SHALL account for an earlier slash draft without typing a second slash or relying on a prior response.

#### Scenario: The earlier slash draft was saved

- **WHEN** the reader returns with a saved slash after enabling the package
- **THEN** the check observes a single slash, the current enabled response and the visible package without reloading the document

#### Scenario: The earlier slash draft was not saved

- **WHEN** the reader returns without a saved slash
- **THEN** opening the menu checks the new response and the package appears only in the enabled round
