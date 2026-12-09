# Spec Delta

## Purpose

Define the tab bar of the Workspace section after the Plan 3 renaming: which tabs exist, in which order, under which label, who sees them and where `/workspace` lands.

## ADDED Requirements

### Requirement: Tab order and labels

The Workspace tab bar SHALL show its tabs in this order: agents, skills, knowledge, prompts, tools. The first tab SHALL use the interface key `Agents`, whose zh-CN value is 智能体. The other four tabs SHALL keep their existing keys, whose zh-CN values are 技能, 知识库, 提示词 and 工具.

#### Scenario: An administrator opens the Workspace

- **WHEN** an administrator opens `/workspace` with plugins enabled and the zh-CN locale
- **THEN** the tab bar reads 智能体, 技能, 知识库, 提示词, 工具 from left to right

#### Scenario: No tab is labelled 模型

- **WHEN** the tab bar is rendered in the zh-CN locale
- **THEN** no tab has the label 模型

### Requirement: Tab addresses are unchanged

Each tab SHALL keep its address: `/workspace/models`, `/workspace/skills`, `/workspace/knowledge`, `/workspace/prompts`, `/workspace/tools`. The page behind each address SHALL be the page that address served before this change.

#### Scenario: The agents tab opens the existing page

- **WHEN** a user clicks the 智能体 tab
- **THEN** the browser is at `/workspace/models` and the existing custom-model list page is shown

#### Scenario: A saved address still works

- **WHEN** a user opens `/workspace/skills` directly
- **THEN** the existing skills page is shown and the 技能 tab is marked active

### Requirement: Tab visibility follows the existing permissions

A tab SHALL be shown to an administrator always, and to another user only when the matching `workspace.*` permission is on. The tools tab SHALL additionally require plugins to be enabled. This change SHALL NOT alter which permission guards which tab.

#### Scenario: An employee with two permissions

- **WHEN** a user whose only workspace permissions are `workspace.models` and `workspace.skills` opens the Workspace
- **THEN** exactly the tabs 智能体 and 技能 are shown, in that order

#### Scenario: A guarded address is refused as before

- **WHEN** a user without `workspace.knowledge` opens `/workspace/knowledge`
- **THEN** the user is sent to `/`

### Requirement: Landing follows the tab order

Opening `/workspace` SHALL send an administrator to `/workspace/models`, and SHALL send another user to the first tab, in the order agents, skills, knowledge, prompts, tools, that the user may view. A user who may view none SHALL be sent to `/`.

#### Scenario: Skills come before knowledge

- **WHEN** a user whose workspace permissions are `workspace.skills` and `workspace.knowledge` opens `/workspace`
- **THEN** the user lands on `/workspace/skills`

#### Scenario: No workspace permission

- **WHEN** a user with no workspace permission opens `/workspace`
- **THEN** the user lands on `/`
