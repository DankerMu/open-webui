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

### Requirement: Landing follows the tab order

Opening `/workspace` SHALL send an administrator to `/workspace/models` and a verified employee to the first visible tab in the order agents, skills, knowledge, prompts, tools. The skills tab is always visible to a verified employee. The existing authentication and account verification checks SHALL still apply.

#### Scenario: An administrator

- **WHEN** an administrator opens `/workspace`
- **THEN** the administrator lands on `/workspace/models`

#### Scenario: Agents remain first

- **WHEN** an employee with `workspace.models` but without `workspace.skills` opens `/workspace`
- **THEN** the employee lands on `/workspace/models` and can still open 技能

#### Scenario: Skills come before knowledge

- **WHEN** a user whose workspace permissions are `workspace.skills` and `workspace.knowledge` opens `/workspace`
- **THEN** the user lands on `/workspace/skills`

#### Scenario: Only tools, with plugins disabled

- **WHEN** a verified user whose only workspace permission is `workspace.tools` opens `/workspace` with plugins disabled
- **THEN** the user lands on `/workspace/skills`

#### Scenario: No workspace permission

- **WHEN** a verified user with no workspace permission opens `/workspace`
- **THEN** the user lands on `/workspace/skills` in consumer mode

### Requirement: Workspace addresses and skill count

The five tabs SHALL keep their addresses `/workspace/models`, `/workspace/skills`, `/workspace/knowledge`, `/workspace/prompts` and `/workspace/tools` and their active markers. The skills tab SHALL show the caller's total readable skills across both kinds, using the unfiltered 全部 total independently of the center's view, query and page. The other tabs SHALL retain their existing pages and counts.

#### Scenario: The agents tab opens the existing page

- **WHEN** a user clicks the 智能体 tab
- **THEN** the browser is at `/workspace/models`, the agent center is shown, and the 智能体 tab is marked active

#### Scenario: The agents tab shows the custom-model count

- **WHEN** an administrator opens the Workspace on a stack that holds two custom models
- **THEN** the 智能体 tab shows the count 2

#### Scenario: A saved address still works

- **WHEN** an employee opens `/workspace/skills` directly
- **THEN** the skill center is shown and the 技能 tab is marked active

#### Scenario: Filtering the center leaves the tab total intact

- **WHEN** a reader with 30 readable native skills and one readable package narrows 我的 to one match
- **THEN** the skills tab still shows 31 and the center displays one match
- **AND** removing that package from the reader's additions leaves the tab count at 31 while it remains readable

### Requirement: Workspace entry and access to the skill center

The Workspace navigation entries, the 技能 tab and `/workspace/skills` SHALL be available to every verified user. The `workspace.skills` permission SHALL gate employee management rather than consumption. An administrator SHALL see the agents, knowledge and prompts tabs, and an employee SHALL see each only with the matching workspace permission. Tools SHALL require plugins and either an administrator or `workspace.tools`. Disabling OCU SHALL leave the native skill center accessible.

#### Scenario: An employee with two permissions

- **WHEN** a user whose only workspace permissions are `workspace.models` and `workspace.skills` opens the Workspace
- **THEN** exactly the tabs 智能体 and 技能 are shown, in that order

#### Scenario: A consumer with no workspace permissions

- **WHEN** a verified employee with no workspace permissions opens Workspace from the sidebar or user menu
- **THEN** the employee can reach 技能, the only visible tab, and cannot create or edit skills via a direct editor URL

#### Scenario: Plugins are disabled

- **WHEN** an administrator opens the Workspace with plugins disabled
- **THEN** the tabs 智能体, 技能, 知识库 and 提示词 are shown and the 工具 tab is not

#### Scenario: A guarded address is refused as before

- **WHEN** a user without `workspace.prompts` opens `/workspace/prompts`
- **THEN** the user is sent to `/`
