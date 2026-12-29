# webui-skill-center Specification

## Purpose

Give every verified employee one place to discover and download readable skills, choose which to use, and manage the skills they are authorized to change.

## Requirements

### Requirement: The center lists readable skill metadata

`GET /api/v1/skill-center/` SHALL return `{items,total}` for the verified caller. Readability SHALL include ownership, applicable user, group and public read grants, and the existing administrator read bypass when enabled. Management alone SHALL NOT extend personal read access. The identity SHALL be `(kind,key)`, with `native` and the native ID, or `uploaded` and the package name. Each item SHALL include:

- `kind`, `key`, `name`, nullable `display_name`, `description`, `updated_at` in epoch seconds and `owner` limited to the owner's ID and display name, or null for a missing account.
- Booleans `owned`, `published` (a `user:*:read` grant), `added` (the caller's explicit addition), `default_enabled`, `enabled` and `write_access` (current management eligibility).
- `is_active` only for native skills and `disabled` only for packages.

The list SHALL neither load native content or ZIP bytes nor expose those fields, grant lists or owners' contact details. Unauthorized items SHALL NOT contribute to the total. The center endpoints SHALL require an authenticated, verified user.

#### Scenario: Two kinds share a key

- **WHEN** a reader owns the native skill with ID `invoice`, can read another employee's package named `invoice` and cannot read a third item
- **THEN** the list contains two independently addressable items and the total is 2
- **AND** only the native item has `owned: true`, and neither item carries content or grants

#### Scenario: Management and personal visibility differ

- **WHEN** an administrator without the read bypass has no read grant for another user's private package
- **THEN** that package stays out of the administrator's personal center list despite the separate administration capability

#### Scenario: Authentication

- **WHEN** an anonymous caller or an account awaiting verification requests the center list or changes a personal addition
- **THEN** the response is 401 and no personal state changes

#### Scenario: OCU unavailable

- **WHEN** a verified user opens the center with OCU disabled
- **THEN** the combined list and count include only readable native skills, native actions work, and requests specific to uploaded skills return 404

### Requirement: Search and paginate across both kinds

The list SHALL default to `view=all`, both kinds, all availability states, an empty query and page 1. `view=mine` SHALL return the union of the caller's own and explicitly added readable items, each identity once. `kind=native|uploaded` SHALL narrow the kind. `usable=true|false` SHALL filter by the final `enabled` value. `query` SHALL match a case-insensitive substring of the name, display name or description after trimming the query. Apply all filters before counting and paginating the merged result. The order SHALL be descending `updated_at` then ascending `kind` and `key`, 30 items per page.

#### Scenario: Mine and default availability differ

- **WHEN** a reader owns one item, added another user's item and can use a third item by default without adding it
- **THEN** 全部 lists all three and 我的 lists the first two

#### Scenario: A mixed page boundary

- **WHEN** 31 readable items match with tied timestamps across both kinds
- **THEN** pages 1 and 2 contain 30 and 1 distinct items in the specified order
- **AND** page 3 returns an empty array with total 31

#### Scenario: Search and availability compose

- **WHEN** the caller requests `kind=uploaded&usable=false&query=%20INVoice%20`
- **THEN** only readable, personally unavailable packages matching invoice in any of the three fields count, including a match by description alone

#### Scenario: Invalid query

- **WHEN** the caller supplies an unknown view or kind, an invalid boolean, or a page below 1 or not an integer
- **THEN** the response is 422

### Requirement: The desktop skill center shows cards and permitted actions

The 技能中心 at `/workspace/skills` SHALL open on 全部, with 我的, search, pagination and a distinct empty state. Each card SHALL identify its kind (说明型 or 脚本包), name, description, owner, publication and personal state. Only 我的 SHALL show origin markers distinguishing items created by the reader from items they added. Only the latest requested view, query and page SHALL supply cards and totals. Changed search or view SHALL start on page 1. Failed reads SHALL show an error distinct from an empty list.

The center SHALL offer online creation and ZIP upload to authorized users, management on writable items, download on readable items, permitted publication and personal choices. It SHALL remove the old list's import, export, clone, copy, extra filtering, sorting, bulk and shortcut actions. Existing backend import and export capabilities SHALL retain their own checks. Only an administrator SHALL see the named user and group access dialog for either kind. The agent editor's existing sharing controls SHALL remain independent.

#### Scenario: A consumer opens the center

- **WHEN** an employee without `workspace.skills` opens the center with readable items of both kinds
- **THEN** the employee can download, add, remove and operate personal package switches, with no create, upload, edit, delete, publication or access controls

#### Scenario: A manager opens the center

- **WHEN** a permitted employee views their own two kinds with OCU enabled
- **THEN** online creation and ZIP upload are available and existing items offer the appropriate management and publication actions
- **AND** no named sharing dialog, legacy list operation or Shift-key shortcut is available to the employee

#### Scenario: Search races a tab change

- **WHEN** a search from page 2 is still pending as the employee switches to 我的 and the new query finishes first
- **THEN** the page shows the new first page or its empty state and the late result cannot replace it

#### Scenario: A list request fails

- **WHEN** a request for 我的 fails while switching from 全部
- **THEN** the employee sees a failure rather than an empty result or the previous view's cards labelled as 我的

#### Scenario: A card operation fails

- **WHEN** an add, removal, personal switch or publication request fails
- **THEN** the user sees the failure, the control reflects the stored state and the user can retry

### Requirement: Personal additions persist independently of grants and switches

`PUT /api/v1/skill-center/{kind}/{key}/install` SHALL accept `{"added":true}` or `{"added":false}` and return the updated list item for the session user. A readable item can be added or removed repeatedly without duplicate additions or changes to any other identity or user. The operation SHALL NOT grant access, publish, change global activation or reset a personal package switch. The center SHALL offer 添加 where required and 移除 for explicit additions, including a previous addition that has since become a default. Removing an addition SHALL leave default eligibility intact.

The `add_skill_user_install` migration SHALL start `skill_user_install` without inferred additions. Its unique identity SHALL be the triple `(user_id, skill_kind, skill_key)` with kinds limited to native and uploaded. It SHALL preserve existing content, grants and personal disable records. A resource deletion SHALL remove its additions in the same transaction as the resource and its grants. Concurrent add and delete requests SHALL leave no orphan addition. A failed deletion SHALL preserve the prior state.

#### Scenario: Addition is idempotent and personal

- **WHEN** B adds A's native `invoice` twice, signs in again and removes it twice
- **THEN** B has exactly one addition after the adds and none after the removals
- **AND** B's uploaded `invoice` and C's native `invoice` are unchanged

#### Scenario: Access is lost and restored

- **WHEN** the last grant allowing B to read an added item is revoked
- **THEN** the next lists exclude it, both install operations return 404 as for a missing item and the existing choice is retained
- **WHEN** B regains access to that same item
- **THEN** the next list again reports `added: true` and the previous personal switch state

#### Scenario: Invalid addition

- **WHEN** the request has an invalid kind, omits `added` or uses a string, number or null instead of a boolean
- **THEN** the response is 422 and no addition changes

#### Scenario: Migration preserves existing choices

- **WHEN** the database is upgraded with a shared native skill and a publicly readable package already switched off by one reader
- **THEN** neither skill has a new addition, both retain their data and grants, and the reader's package switch is still off

#### Scenario: A deleted native ID is reused

- **WHEN** an added native skill is deleted while another user tries to add it, then a new native skill uses that ID
- **THEN** neither user's old addition nor the old grants apply to the new skill
- **AND** a package with the same key retains its own state

#### Scenario: A native deletion fails

- **WHEN** a deletion fails after starting to remove related records
- **THEN** the native skill, its grants and all additions are still present and the caller sees a failure

### Requirement: Personal availability reflects current ownership and visibility

For a readable item, `default_enabled` SHALL be true exactly when the caller owns it or its current owner is an administrator and it is published. A missing owner SHALL NOT confer administrator status. `enabled` SHALL require default eligibility or an explicit addition, and also require global activation for a native skill or the absence of personal disablement for a package. Current role and access SHALL be evaluated on each fresh query. Neither publication nor a role change SHALL silently create or remove additions.

#### Scenario: Private sharing does not opt a reader in

- **WHEN** an administrator grants B a private native skill and a private package through B's group and B has added neither
- **THEN** B can read and download both, with `default_enabled: false`, `added: false` and `enabled: false` for each

#### Scenario: A public skill's owner changes roles

- **WHEN** the employee owning a published active native skill becomes an administrator and later returns to employee status
- **THEN** an unadded reader can select it only while the owner is an administrator
- **AND** a reader who added it keeps that addition and eligibility throughout

#### Scenario: An explicit choice survives a default

- **WHEN** B removes a previous addition of a now public administrator-owned package while B has switched it off
- **THEN** B sees `added: false`, `default_enabled: true`, `disabled: true` and `enabled: false`
- **AND** switching it back on makes it available without a new addition

#### Scenario: Removing an addition leaves the personal switch alone

- **WHEN** B switches off an added employee-owned package, removes it and adds it again
- **THEN** the package remains switched off until B explicitly enables it

### Requirement: Native management respects workspace and resource permissions

Native creation SHALL require administrator status or `workspace.skills`. An employee updating content or grants, toggling global activation or deleting SHALL also own the skill or hold write access to it. The server SHALL enforce these checks independently of the UI. Import permission alone SHALL NOT confer creation rights. A denied write SHALL make no change. A regular edit SHALL preserve the owner's identity, stored metadata, activation and grants that the writer did not change. Confirm deletion before sending it. Global activation SHALL remain a management action, with no personal disable switch for native skills.

#### Scenario: A collaborator keeps write access

- **WHEN** an employee with `workspace.skills` and a group write grant edits a globally inactive native skill
- **THEN** the edit persists without reactivating the skill or replacing the owner or grants
- **AND** the writer can explicitly reactivate the skill or confirm its deletion

#### Scenario: A missing permission blocks management

- **WHEN** an employee with only import permission submits a create, or an employee without `workspace.skills` submits a write to an owned skill
- **THEN** the request is denied and the stored state is unchanged
- **WHEN** a reader with `workspace.skills` but no ownership or write grant tries to edit, toggle, change grants or delete
- **THEN** all those requests are denied

#### Scenario: Cancelling deletion

- **WHEN** a writer declines the native delete confirmation
- **THEN** the skill remains with its grants and personal additions intact

### Requirement: Native publication preserves directed sharing

The native creation, update and `POST /api/v1/skills/id/{id}/access/update` boundaries SHALL require management eligibility and either administrator status or both `sharing.skills` and `sharing.public_skills` to newly publish. A denied publication SHALL NOT partially change the skill or grants. Publication SHALL add `user:*:read` while retaining named grants. Unpublishing SHALL remove public wildcard access and retain named grants. A manager without either required sharing permission SHALL still be able to unpublish but cannot turn publication back on. The employee UI SHALL offer publication only through 发布. The administrator's access dialog and switch SHALL reflect the same stored access. Existing grant filtering on legacy APIs SHALL remain in force.

The card switch SHALL send only `{"published":true}` or `{"published":false}` to `POST /api/v1/skills/id/{id}/access/update`. The endpoint SHALL accept exactly one of a strict boolean `published` or the existing `access_grants` list and return the stored skill with its grants on success. The administrator's directed-sharing dialog and compatible legacy clients retain explicit grant replacement under existing permission filters. Publication-only operations SHALL NOT resubmit or re-filter named grants as new assignments. The switch SHALL reflect the returned stored publication state and report any failure to persist the requested change.

The editor SHALL omit both fields for ordinary content edits and send only the `published` boolean alongside content for an explicit publication change. A new native skill defaults to private when neither field is supplied. Create and update SHALL reject conflicting intents. The server SHALL apply a publication choice to the latest stored grants in the same transaction as any submitted content. It SHALL preserve named grants even when the caller cannot assign them, and SHALL NOT restore grants revoked since the editor or card was opened. Editing content alone SHALL preserve current activation and publication, including concurrent changes.

#### Scenario: A concurrent change to named access

- **WHEN** an employee opens a skill shared with group A, an administrator replaces A with B, and the employee publishes from the card or saves content with 发布 on
- **THEN** the stored skill and response include B and public read, exclude A, and retain B even if the employee cannot assign group access
- **AND** a failed content write leaves B's grant, the prior publication state and the prior content intact

#### Scenario: A content edit outlives a permission change

- **WHEN** an administrator withdraws publication and globally disables a skill after its editor opened, and a writer saves only a description change
- **THEN** the description changes, the skill stays private and inactive, and the editor did not submit an old grant list

#### Scenario: Reject ambiguous or malformed publication

- **WHEN** an access update supplies both fields, neither field, or a string, number or null for `published`, or a content save specifies both fields or an invalid boolean
- **THEN** the server returns 422 with no change to content, activation or grants

#### Scenario: Named grants survive a round trip

- **WHEN** an employee with both sharing permissions publishes a writable native skill with an existing user read grant and group write grant, then unpublishes it
- **THEN** both named grants remain, the public read grant is gone, and saving unrelated content leaves the grants intact

#### Scenario: A manager loses one sharing permission

- **WHEN** a manager lacking either sharing permission saves ordinary content on a published skill
- **THEN** publication is preserved until explicitly withdrawn
- **AND** after withdrawal, a new publication through creation, update or access update is denied with no partial write

#### Scenario: Administrator access changes

- **WHEN** an administrator changes a native skill from public to private through the access dialog and grants one group read access
- **THEN** 发布 is off and that group can still read the item

### Requirement: Readers can download native skills

Download SHALL read the current native skill through `GET /api/v1/skills/id/{id}` and produce UTF-8 `SKILL.md` with one YAML frontmatter block. Stored name and description SHALL take precedence over matching fields in a valid pre-existing header. Other header fields and the body SHALL survive. Non-header content SHALL remain intact. Read access suffices regardless of addition, activation or export permission. Download SHALL NOT change publication or personal state. A failed read SHALL report failure without producing a file.

#### Scenario: A reader downloads before adding

- **WHEN** a reader downloads an inactive skill whose stored description contains quotes and a newline and whose body has no header
- **THEN** the parsed file has the stored name and description and the unchanged body, and the skill stays inactive and unadded

#### Scenario: A valid header exists

- **WHEN** an authorized reader downloads content with a valid header containing an old name and an extra field
- **THEN** the result has one header with the current name and extra field followed by the original body

#### Scenario: The reader loses access

- **WHEN** a listed native skill becomes unreadable before the download
- **THEN** the browser shows an error and writes no file

### Requirement: Hand selection uses the enabled set independently of agent bindings

The chat feature menu, native `$` picker and native `/` group SHALL offer only personally enabled native skills, including when searching. The uploaded `/` group SHALL offer only enabled packages. Results SHALL remain reachable beyond the first page. The input's skill button, selected list, draft selections and default preselection SHALL NOT reintroduce an unavailable manual choice. Additions, removals and switch changes SHALL refresh affected choices in the same session without requiring a full page reload. Existing mention serialization and history labels SHALL remain intact.

Agent editing SHALL use the readable set across pages. An agent's native bindings SHALL still be applied under the caller's read access and global activation, independently of personal addition. Removing a manual choice SHALL NOT remove a stored binding.

For native selections, mentions and bindings, the model request SHALL include only requested, globally active skills readable by the invoking user under the center's read policy, including `BYPASS_ADMIN_ACCESS_CONTROL` for administrators when enabled. An addition alone confers no read access. A mention or a request without built-in tools SHALL supply the skill body. Other eligible skills SHALL appear in the native manifest for the model. The existing native detail endpoint and `view_skill` SHALL keep their separate access rules. An administrator's ability to use either directly SHALL NOT grant injection eligibility when the bypass is off.

#### Scenario: Administrator bypass on and off at the model boundary

- **WHEN** an administrator with the bypass enabled adds an employee's private active skill and requests it through manual selection, a mention or an agent binding in separate chats
- **THEN** the model receives the selected or bound skill in the manifest with built-in tools enabled, and receives its body for the mention or when built-in tools are unavailable
- **AND** after the bypass is disabled without another read grant, the next request contains neither the body nor a manifest entry for that skill in any of the three cases

#### Scenario: Administrator access does not propagate

- **WHEN** an employee without read access uses that same agent, selected ID or mention, or an administrator with the bypass enabled requests a globally inactive skill
- **THEN** the model receives neither its body nor a manifest entry and no grant or personal addition is created

#### Scenario: Three manual entry points agree

- **WHEN** B searches for A's published active native skill in the feature menu, `$` and `/` before adding it, after adding it and after removing it
- **THEN** all three offer it only in the middle state and the removal clears it from restored manual selections
- **AND** the agent editor can still find it while B retains read access

#### Scenario: A bound skill is absent from the manual list

- **WHEN** B chats with an agent bound to an active readable native skill that B has not added
- **THEN** the backend still includes that skill for the agent, without creating a personal addition or offering a new manual choice

#### Scenario: A native skill is globally inactive

- **WHEN** the native skill is globally disabled, even if owned, added or bound
- **THEN** it remains readable for authorized management, binding and download, and does not participate in chat

#### Scenario: Later pages and personal package choices

- **WHEN** a reader searches for an enabled skill beyond the first 30 items and switches off a package that was previously selectable
- **THEN** the search can find the enabled item and the next `/` menu omits the package without removing its display name from existing messages

### Requirement: The manual selection check cleans up its employee even when provider setup fails

The manual selection and agent binding browser check SHALL own its temporary employee from creation through teardown. It SHALL attempt employee cleanup once and restore the provider independently when setup returned the previous configuration. It SHALL keep setup errors observable and keep configuration, credentials and email addresses out of diagnostics.

#### Scenario: Reading the initial configuration fails

- **WHEN** the provider read fails after the employee was created
- **THEN** the original failure is reported, the employee is gone before stack teardown and no provider write is attempted

#### Scenario: A committed provider write loses its response

- **WHEN** the provider update takes effect but its response is lost
- **THEN** the setup helper alone restores the previous configuration and the check reports the failure and removes the employee before stack teardown

#### Scenario: Independent teardown on a reused stack

- **WHEN** setup succeeds and the check finishes or one cleanup action reports an error
- **THEN** both cleanup actions are attempted independently without double deletion, and a cleanup failure remains visible
- **AND** on success the next run on that stack can exercise manual selection, draft restoration and model receipt again without an employee left by the previous run

### Requirement: The management browser check observes recovery after rejected skill writes

The management browser check SHALL isolate its first simulated toggle and delete refusals from subsequent real writes. It SHALL observe the list refresh caused by the rejected toggle and distinguish request, response and rendered recovery failures without exposing credentials.

#### Scenario: Immediate list refresh after a refused toggle

- **WHEN** the first toggle is held and rejected with 400
- **THEN** the switch is disabled while pending, the failure appears, the new list request succeeds and the switch is checked again
- **AND** subsequent real toggles and editing still verify the stored skill

#### Scenario: Cancellation and a rejected delete precede a real delete

- **WHEN** the user cancels deletion, confirms once and confirms again after the simulated refusal
- **THEN** cancellation sends no delete, the refused attempt leaves stored data unchanged and the next confirmation performs the real deletion

#### Scenario: Refresh fails to progress

- **WHEN** a refresh request is not observed, does not complete successfully or fails to restore the switch
- **THEN** the browser check identifies the stalled step and fails within the existing limits

### Requirement: Retrying a failed skill detail check uses a fresh read without resaving

The skill editor browser check SHALL verify that after public write is withdrawn, a collaborator retaining group write can retry a failed detail check without sending another update. A retry SHALL use a normal unobstructed click and verify its own detail read.

#### Scenario: A retry also fails

- **WHEN** the save receipt is empty, the initial detail check fails and a manual retry also returns an invalid result
- **THEN** retry remains available, saving and publishing remain unavailable and no update is sent

#### Scenario: A subsequent retry returns valid group write access

- **WHEN** the previous error notification has cleared and the user retries again
- **THEN** exactly one fresh detail request for the target skill confirms write access without a save
- **AND** the original draft is editable, publishing is off and saving is enabled

#### Scenario: A click does not start a read

- **WHEN** an attempted retry produces no detail request
- **THEN** the check distinguishes the missing request from a failed read or failure to restore the editor after a valid response

### Requirement: The skill withdrawal check attributes each empty receipt to its own error notice

The browser check SHALL observe the current save, its detail recheck and its error notice for each empty withdrawal receipt. It SHALL reject a missing or incorrect notice, a repeated save or a stale result. Failure evidence SHALL identify the scenario and stage without disclosing credentials or skill content.

#### Scenario: A named reader loses public write

- **WHEN** the real update commits, the simulated receipt is empty and the subsequent real detail confirms read-only access
- **THEN** the check observes the current error notice without a success notice, verifies read-only state and detects any repeated save

#### Scenario: A group writer gets an invalid first recheck

- **WHEN** the real update returns a simulated empty receipt and the first detail read returns null
- **THEN** the current error notice appears without success or a repeated save
- **AND** the original draft, permission, retry and subsequent real edit checks still run

#### Scenario: A recheck stalls or no error appears

- **WHEN** the detail request does not complete or the editor does not show the expected error
- **THEN** the check fails with evidence distinguishing the affected round and last observed step
