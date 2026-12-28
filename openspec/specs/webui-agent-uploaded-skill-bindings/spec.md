# webui-agent-uploaded-skill-bindings Specification

## Purpose

Let an agent author bind readable OCU script packages without changing anyone's personal installation choices or losing existing bindings when the catalog changes.

## Requirements

### Requirement: An agent binds uploaded skills by English name

The agent create and edit pages SHALL offer a 脚本包 picker when OCU workspace is enabled. It SHALL offer all uploaded skills the editor may read, including their own private packages and those they have not added or have personally disabled. It SHALL show the English name alongside any display name. Selection SHALL neither add a skill for anyone nor enable it. The native picker SHALL continue to use readable native skills. The administrator's LLM settings SHALL gain no uploaded-skill picker.

The agent SHALL store the selected English names in `meta.ocuSkills`, independently of native IDs in `meta.skillIds`. Only arrays supply bindings. Keep distinct non-empty string entries in first-seen order. Removing the last entry SHALL clear the binding. Saving SHALL preserve unrelated metadata and grants. Existing public-agent checks SHALL still apply to the resulting bindings.

#### Scenario: A readable package is on a later page

- **WHEN** an author searches for an unadded or personally disabled package beyond the first page and selects it
- **THEN** it can be saved to a private agent and is still selected after reopening, with personal choices unchanged

#### Scenario: Two kinds have the same key

- **WHEN** an author binds the native ID `invoice` and the package `invoice` displayed as 发票 and saves
- **THEN** the stored arrays independently contain `invoice` and the package binding survives a change of display name
- **AND** removing the package and saving again leaves the native binding and unrelated settings unchanged

#### Scenario: Legacy metadata

- **WHEN** a private agent opens with `ocuSkills` set to `["a",null,"b","a","",3]`
- **THEN** the editor shows `a` and `b` in that order and saves each once
- **AND** a string or object in place of the array produces no selection and no exception

#### Scenario: Existing agent and LLM controls

- **WHEN** an administrator saves a native binding in the LLM settings or edits only the tools of an agent
- **THEN** the LLM settings offer no package control and the agent retains its original package names

### Requirement: Unavailable bindings survive unrelated edits

The editor SHALL distinguish a saved binding that is missing or unreadable from a readable package that the editor cannot currently use. It SHALL mark unavailable bindings, allow explicit removal and preserve unremoved names on save. It SHALL NOT fetch or disclose another user's private package details. Filtering, pagination, an unsuccessful list request or disabling the workspace SHALL NOT erase stored names. With OCU workspace off the editor SHALL hide package controls and make no package requests.

#### Scenario: Read permission is lost

- **WHEN** a saved package was deleted or is no longer readable and a writer edits the agent
- **THEN** the writer sees the stored English key marked unavailable without any private label or owner data
- **AND** saving a private agent preserves the key unless explicitly removed

#### Scenario: Catalog unavailable

- **WHEN** the picker request fails or OCU workspace is disabled and an unrelated field is saved
- **THEN** the original package bindings survive and no replacement is inferred from an empty list
- **AND** with OCU disabled the page requests no uploaded skills

#### Scenario: Publication checks the retained dependency

- **WHEN** a writer tries to publish with a retained missing or unpublished package
- **THEN** the save is refused with `agent_publish_blocked` identifying `uploaded_skill` and the saved name, and the agent is unchanged

#### Scenario: A reader invokes the agent

- **WHEN** a reader uses an agent with an available native binding outside the reader's personal selection list and an uploaded binding absent from the current OCU skills manifest
- **THEN** the active readable native binding participates under the invoking user's center read policy, the uploaded binding adds no instruction and no skill is automatically added or enabled

#### Scenario: The author's administrator bypass belongs to the author

- **WHEN** an administrator uses `BYPASS_ADMIN_ACCESS_CONTROL` to bind an active private native skill and a readable package to an unpublished agent shared with an employee who can read neither skill
- **THEN** the employee's model request contains neither the private native skill nor a binding instruction for the unavailable package
- **AND** invoking the same agent as an administrator can include the native skill only while the administrator retains read access, and a package instruction still requires a matching current OCU manifest entry
