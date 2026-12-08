# ocu-init-code-refresh Specification

## Purpose

Keeps the stored Computer Use tool and filter code current. Every `open-webui-init` run signs in and writes the shipped code; the init marker gates only the first-init settings (Valves, grant, toggles, model defaults), so an upgrade delivers new plugin code without resetting admin choices.

## Requirements

### Requirement: Every initializer run refreshes the shipped tool and filter code

OCU's `openwebui/init.sh` SHALL sign in on every run, and SHALL leave the stored `content` of `ai_computer_use`, `computer_use_filter` and `video_production_filter` byte-equal to the shipped files, whether or not the marker exists. It SHALL do the same for `org_prompt_filter` when `OCU_ORG_PROMPT_FILTER=install`, or, when the marker exists, when that function already exists.

When the marker exists, an object that already exists SHALL get a content-only update. The run SHALL NOT write:

- Valves;
- the tool's access grants;
- any function's toggle or global state;
- the models configuration.

The run SHALL leave the marker in place, and SHALL NOT call the model list. Existence SHALL come from the admin tool and function lists, and a failed list read SHALL end the run non-zero. An object that the run creates SHALL get the settings that the first init gives it. If that fails, the run SHALL delete the object and end non-zero, so the next run retries.

When the marker is absent, the run SHALL behave as before this change and SHALL write the marker only when every step succeeded.

A failed sign-in or a failed read or write of tool or filter content SHALL end the run with a non-zero exit, naming the object.

#### Scenario: Upgrade with changed code

- **WHEN** the marker exists, and the shipped tool and filter sources differ from the stored ones
- **THEN** after the run the stored `content` of each equals the shipped file byte for byte, and the run exits 0

#### Scenario: Admin state is kept

- **WHEN** an admin changed the tool and filter Valves, removed the tool's public grant, and switched `video_production_filter` off, and the run then refreshes with the marker present
- **THEN** the Valves, grants and `is_active` / `is_global` values are those the admin set, and no Valve, access, toggle or models-configuration endpoint was called

#### Scenario: A filter added by a later release

- **WHEN** the marker exists and `video_production_filter` does not exist yet
- **THEN** the run creates it, makes it active and global, and exits 0

#### Scenario: Follow-up failure is retried

- **WHEN** the marker exists, the run creates `video_production_filter`, and its toggle fails
- **THEN** the run deletes it and exits non-zero, and the next run creates it active and global

#### Scenario: Company prompt filter without the opt-in

- **WHEN** the marker exists, `OCU_ORG_PROMPT_FILTER` is unset, and `org_prompt_filter` exists, switched off
- **THEN** the run updates its content only, and it stays switched off
- **AND** when it does not exist, the run does not create it

#### Scenario: Refresh failure

- **WHEN** the marker exists and sign-in fails, a list read fails, or a content update returns an error
- **THEN** the run exits non-zero, names what failed, and the marker stays

#### Scenario: First init unchanged

- **WHEN** the marker is absent
- **THEN** the run seeds Valves, sets the grant and toggles, writes `DEFAULT_MODEL_PARAMS`, and writes the marker, as before
