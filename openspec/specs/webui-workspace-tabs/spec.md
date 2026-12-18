# webui-workspace-tabs Specification

## Purpose

Define the tab bar of the Workspace section after the Plan 3 renaming: which tabs exist, in which order, under which label, who sees them and where `/workspace` lands.

## Requirements

### Requirement: Tab order and labels

The Workspace tab bar SHALL show its tabs in this order: agents, skills, knowledge, prompts, tools. The first tab SHALL use the interface key `Agents`, whose zh-CN value is 智能体. The other four tabs SHALL keep their existing keys, whose zh-CN values are 技能, 知识库, 提示词 and 工具.

#### Scenario: An administrator opens the Workspace

- **WHEN** an administrator opens `/workspace` with plugins enabled and the zh-CN locale
- **THEN** the tab bar reads 智能体, 技能, 知识库, 提示词, 工具 from left to right

#### Scenario: No tab is labelled 模型

- **WHEN** the tab bar is rendered in the zh-CN locale
- **THEN** no tab has the label 模型

### Requirement: Tab addresses, counts and active marker are unchanged

Each tab SHALL keep its address: `/workspace/models`, `/workspace/skills`, `/workspace/knowledge`, `/workspace/prompts`, `/workspace/tools`. The page behind `/workspace/models` SHALL be the agent center; the page behind each other address SHALL be the page that address served before the tabs were renamed. Each tab SHALL show the count it showed before, and SHALL be marked active on its own address; the first tab SHALL show the number of custom models and be active on `/workspace/models`.

#### Scenario: The agents tab opens the existing page

- **WHEN** a user clicks the 智能体 tab
- **THEN** the browser is at `/workspace/models`, the agent center is shown, and the 智能体 tab is marked active

#### Scenario: The agents tab shows the custom-model count

- **WHEN** an administrator opens the Workspace on a stack that holds two custom models
- **THEN** the 智能体 tab shows the count 2

#### Scenario: A saved address still works

- **WHEN** a user opens `/workspace/skills` directly
- **THEN** the existing skills page is shown and the 技能 tab is marked active

### Requirement: Tab visibility follows the existing rule

The agents, skills, knowledge and prompts tabs SHALL be shown to an administrator always, and to another user only when the matching `workspace.*` permission is on. The tools tab SHALL be shown only when plugins are enabled, and then to an administrator always and to another user only when `workspace.tools` is on. This change SHALL NOT alter which permission guards which tab.

#### Scenario: An employee with two permissions

- **WHEN** a user whose only workspace permissions are `workspace.models` and `workspace.skills` opens the Workspace
- **THEN** exactly the tabs 智能体 and 技能 are shown, in that order

#### Scenario: Plugins are disabled

- **WHEN** an administrator opens the Workspace with plugins disabled
- **THEN** the tabs 智能体, 技能, 知识库 and 提示词 are shown and the 工具 tab is not

#### Scenario: A guarded address is refused as before

- **WHEN** a user without `workspace.prompts` opens `/workspace/prompts`
- **THEN** the user is sent to `/`

### Requirement: Landing follows the tab order

Opening `/workspace` SHALL send an administrator to `/workspace/models`, and SHALL send another user to the first tab, in the order agents, skills, knowledge, prompts, tools, that the user may view under the visibility rule. A user who may view none SHALL be sent to `/`.

#### Scenario: An administrator

- **WHEN** an administrator opens `/workspace`
- **THEN** the administrator lands on `/workspace/models`

#### Scenario: Skills come before knowledge

- **WHEN** a user whose workspace permissions are `workspace.skills` and `workspace.knowledge` opens `/workspace`
- **THEN** the user lands on `/workspace/skills`

#### Scenario: Only tools, with plugins disabled

- **WHEN** a user whose only workspace permission is `workspace.tools` opens `/workspace` with plugins disabled
- **THEN** the user lands on `/`

#### Scenario: No workspace permission

- **WHEN** a user with no workspace permission opens `/workspace`
- **THEN** the user lands on `/`
