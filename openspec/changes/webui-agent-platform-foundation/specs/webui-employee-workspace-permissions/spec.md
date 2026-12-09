# Spec Delta

## Purpose

State which default permissions let an employee create and publish agents, knowledge bases and Skills, where a deployment and the harness turn them on, and how an operator confirms the result after a restart.

## ADDED Requirements

### Requirement: The six platform permissions

The agent platform SHALL rely on these six default permissions being on for ordinary users: `workspace.models`, `workspace.knowledge`, `workspace.skills`, `sharing.public_models`, `sharing.public_knowledge`, `sharing.public_skills`. This change SHALL NOT turn on `workspace.tools`, and SHALL NOT change `access_grants.allow_users` or `access_grants.allow_groups`.

#### Scenario: An employee under the six permissions

- **WHEN** a user with role `user` signs in to a stack that has the six permissions on and no stored default-permission record
- **THEN** the permissions returned for that user have the six on and `workspace.tools` off

### Requirement: The code defaults are unchanged

This change SHALL NOT edit the default values in `backend/open_webui/config.py`. A stack started without the six variables SHALL keep the six permissions off.

#### Scenario: Variables absent

- **WHEN** a stack starts without the six variables and has no stored default-permission record
- **THEN** the permissions returned for a user with role `user` have the six off

### Requirement: The deployment overlay sets the six variables

The Open WebUI service of the OCU deployment overlay SHALL set each of these variables to `"true"`: `USER_PERMISSIONS_WORKSPACE_MODELS_ACCESS`, `USER_PERMISSIONS_WORKSPACE_KNOWLEDGE_ACCESS`, `USER_PERMISSIONS_WORKSPACE_SKILLS_ACCESS`, `USER_PERMISSIONS_WORKSPACE_MODELS_ALLOW_PUBLIC_SHARING`, `USER_PERMISSIONS_WORKSPACE_KNOWLEDGE_ALLOW_PUBLIC_SHARING`, `USER_PERMISSIONS_WORKSPACE_SKILLS_ALLOW_PUBLIC_SHARING`. It SHALL NOT set `USER_PERMISSIONS_WORKSPACE_TOOLS_ACCESS`.

#### Scenario: Overlay structure

- **WHEN** the overlay's Open WebUI environment is read
- **THEN** the six variables are present with the value `"true"` and the tools variable is absent

### Requirement: The harness sets the six variables

The development harness SHALL start its backend with the six variables set to `true`, so that the checks of later work packages run as an employee would.

#### Scenario: A harness employee

- **WHEN** `make smoke` creates a user with role `user` on a fresh harness database and reads that user's permissions
- **THEN** the six permissions are on and `workspace.tools` is off

### Requirement: A stored record wins, and the operator is told

Because a default-permission record saved once in the admin UI takes precedence over the variables, the operator document SHALL state:

- the six permissions and the six variable names;
- that the variables take effect at start only when no default-permission record is stored;
- the check after a restart: an ordinary user sees the Workspace entry and can open the agents, skills and knowledge tabs;
- the fallback when the check fails: turn the six permissions on under the admin panel's default permissions for users, and save.

#### Scenario: The document covers both states

- **WHEN** an operator reads `docs/agent-platform-permissions.md`
- **THEN** it names the six permissions, the six variables, the precedence rule, the check and the fallback

#### Scenario: A stored record is not overwritten

- **WHEN** a stack that has a stored default-permission record with `workspace.models` off restarts with the six variables set
- **THEN** `workspace.models` stays off for an ordinary user until an administrator changes it
