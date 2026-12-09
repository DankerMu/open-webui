# Spec Delta

## Purpose

State which default permissions let an employee create agents, knowledge bases and Skills and choose Public for them in the existing visibility dialog, where a deployment and the harness turn them on, and how an operator confirms the result after a restart.

## ADDED Requirements

### Requirement: The nine platform permissions

The agent platform SHALL rely on these nine default permissions being on for ordinary users:

- `workspace.models`, `workspace.knowledge`, `workspace.skills`;
- `sharing.models`, `sharing.knowledge`, `sharing.skills`;
- `sharing.public_models`, `sharing.public_knowledge`, `sharing.public_skills`.

This change SHALL NOT turn on `workspace.tools` or `workspace.prompts`, and SHALL NOT change `access_grants.allow_users` or `access_grants.allow_groups`.

A user's effective permissions are the default permissions combined with those of every group the user belongs to. The scenarios of this spec therefore speak of a user who belongs to no group.

#### Scenario: An employee under the nine permissions

- **WHEN** a user with role `user` who belongs to no group signs in to a stack that has the nine variables set and no stored default-permission record
- **THEN** the permissions returned for that user have the nine on, `workspace.tools` and `workspace.prompts` off, and `access_grants.allow_users` and `access_grants.allow_groups` at their code defaults

### Requirement: The code defaults are unchanged

This change SHALL NOT edit the default values in `backend/open_webui/config.py`. With the nine variables unset, the nine code defaults SHALL be off.

#### Scenario: Variables absent

- **WHEN** the nine variables are unset
- **THEN** each of the nine code defaults is off

### Requirement: The deployment overlay sets the nine variables

The Open WebUI service of the OCU deployment overlay SHALL set each of these variables to `"true"`: `USER_PERMISSIONS_WORKSPACE_MODELS_ACCESS`, `USER_PERMISSIONS_WORKSPACE_KNOWLEDGE_ACCESS`, `USER_PERMISSIONS_WORKSPACE_SKILLS_ACCESS`, `USER_PERMISSIONS_WORKSPACE_MODELS_ALLOW_SHARING`, `USER_PERMISSIONS_WORKSPACE_KNOWLEDGE_ALLOW_SHARING`, `USER_PERMISSIONS_WORKSPACE_SKILLS_ALLOW_SHARING`, `USER_PERMISSIONS_WORKSPACE_MODELS_ALLOW_PUBLIC_SHARING`, `USER_PERMISSIONS_WORKSPACE_KNOWLEDGE_ALLOW_PUBLIC_SHARING`, `USER_PERMISSIONS_WORKSPACE_SKILLS_ALLOW_PUBLIC_SHARING`. It SHALL NOT set `USER_PERMISSIONS_WORKSPACE_TOOLS_ACCESS`, and SHALL NOT set any `USER_PERMISSIONS_ACCESS_GRANTS_*` variable.

#### Scenario: Overlay structure

- **WHEN** the overlay's Open WebUI environment is read
- **THEN** the nine variables are present with the value `"true"`, and the tools-access variable and every access-grants variable are absent

### Requirement: The harness sets the nine variables

The development harness SHALL start its backend with the nine variables set to `true`, so that the checks of later work packages run as an employee would.

#### Scenario: A harness employee

- **WHEN** `make smoke` creates a user with role `user` on a harness stack that has no stored default-permission record, and reads that user's permissions
- **THEN** the nine permissions are on, `workspace.tools` is off, and `access_grants.allow_users` and `access_grants.allow_groups` are on

#### Scenario: The check can run twice

- **WHEN** `make smoke` runs a second time against the same harness database
- **THEN** the permission check passes again and leaves no user and no default-permission record behind

### Requirement: A stored record wins, and the operator is told

A stored default-permission record takes precedence over the variables whenever persistent configuration is enabled, which is the default. Such a record exists once an administrator has saved the default permissions, once a configuration import carried the key, or when the legacy configuration migration found the key. The operator document SHALL state:

- the nine permissions and the nine variable names;
- that the image does not carry the variables: they reach the container only when the stack is started by the OCU deploy script from a checkout whose overlay file holds them;
- that the variables take effect at start only when no default-permission record is stored, and the three ways such a record comes to exist;
- the check after a restart, done with an ordinary user who belongs to no group: the user sees the Workspace entry, can open the agents, skills and knowledge tabs, and is offered Public in the visibility dialog of a new knowledge base;
- that a group permission can make the check pass for one user while the default is still off;
- the fallback when the check fails: in the admin panel's default permissions, turn on workspace access for models, knowledge and skills, then for each of the three turn on sharing and, in the options that sharing reveals, public sharing; then save.

#### Scenario: The document covers both states

- **WHEN** an operator reads `docs/agent-platform-permissions.md`
- **THEN** it names the nine permissions, the nine variables, how the variables reach the container, the precedence rule with the three origins of a stored record, the check with its no-group condition, and the fallback with sharing before public sharing

#### Scenario: A stored record is not overwritten

- **WHEN** the defaults have the nine on and a stored default-permission record has `workspace.models` off
- **THEN** the default permissions read back have `workspace.models` off
