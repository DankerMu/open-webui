# agent-platform-vocabulary Specification

## Purpose

Fix the words the project uses for agents, agent teams and their parts, so that code, documents and interface text written by later Plan 3 work packages name the same thing the same way.

## Requirements

### Requirement: Glossary defines the agent platform terms

`openspec/glossary.md` SHALL define each of these terms with a Chinese canonical name, an English name and an `_Avoid_` list: 智能体 (agent), 主智能体 (main agent), 大模型 (LLM), 智能体团队 (agent team), 团队领导 (team leader), 成员 (member), 任务列表 (task list), 调用方 (external caller). The entry for 智能体 SHALL state that an agent is a workspace custom model, and the entry for 智能体团队 SHALL state that a team is an agent with a member list and is its own team leader.

#### Scenario: A reader looks up a platform term

- **WHEN** a reader searches the glossary for any of the eight terms
- **THEN** exactly one entry defines it, with its English name and the words to avoid

#### Scenario: The two structural definitions are stated

- **WHEN** a reader reads the entries for 智能体 and 智能体团队
- **THEN** the first says an agent is a workspace custom model, and the second says a team is an agent with a member list and is its own team leader

#### Scenario: Terms for later work say so

- **WHEN** a reader reads the entries for 任务列表 and 调用方
- **THEN** each says that a later Plan 3 work package builds the thing it names

#### Scenario: Withdrawn names are listed as words to avoid

- **WHEN** a reader looks at the entries for 智能体, 团队领导 and 大模型
- **THEN** 专家 and 模型 (for a custom model) are listed under 智能体, 主理人 under 团队领导, and 模型 (alone) under 大模型

### Requirement: Glossary separates the Workspace section from the OCU workspace

The glossary SHALL define 工作空间 as the Open WebUI section that holds the agent, skill, knowledge, prompt and tool tabs, and SHALL state that it is not the 工作区 of a chat. The existing 工作区 entry SHALL list 工作空间 under `_Avoid_`.

#### Scenario: The two terms are told apart

- **WHEN** a reader looks up 工作空间 or 工作区
- **THEN** each entry names the other as a different thing

### Requirement: Existing entries use 智能体 for the acting model

The definition text of glossary entries that existed before this change SHALL NOT use the capitalised word "Agent" as a generic word for the model acting in a chat; it SHALL use 智能体. Identifiers and product names that contain the word, such as `sub_agent`, are unchanged, and so are `_Avoid_` lines.

#### Scenario: Generic uses are replaced

- **WHEN** the definition text of the entries that existed before this change is searched, case-sensitively and without their `_Avoid_` lines, for the standalone word "Agent"
- **THEN** there is no hit outside an identifier or a product name

### Requirement: The uploaded-skill entry is left for the Skill work package

This change SHALL NOT edit the 上传 skill entry. Its statement that an administrator uploads the ZIP stays true until the Skill work package changes the behaviour.

#### Scenario: The entry is unchanged

- **WHEN** the glossary diff of this change is read
- **THEN** the 上传 skill entry has no changed line
