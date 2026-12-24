## REMOVED Requirements

### Requirement: Administrator tab

**Reason**: The skill center now provides package management for administrators and eligible owners.
**Migration**: Remove the administrator 工作区 Skills tab once upload, replacement, listing, grants, display names, timing notices and confirmed deletion work in the skill center.

### Requirement: Personal preferences tab

**Reason**: Personal choices and discovery now share a single surface.
**Migration**: Move per-user switches to the skill center and retain all stored disable records.

### Requirement: Display name editing in the administrator tab

**Reason**: Owners can now manage their own package labels.
**Migration**: Show the stored label and save action on the skill center's package management surface.

### Requirement: Display name in the personal tab

**Reason**: The personal settings tab is retired.
**Migration**: Retain the two-name presentation on skill center cards.

## ADDED Requirements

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

## MODIFIED Requirements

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
