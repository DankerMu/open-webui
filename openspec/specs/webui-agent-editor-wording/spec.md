# webui-agent-editor-wording Specification

## Purpose

The agent editor speaks of 智能体 and 大模型, while the administrator's LLM settings page that reuses the editor keeps its wording (Plan 3 WP2, #1064).

## Requirements

### Requirement: The agent editor speaks of agents and LLMs

In the zh-CN locale, the agent editor opened from `/workspace/models/create` or `/workspace/models/edit`, and the messages those two pages show on saving, SHALL NOT show the word 模型 except as part of 大模型. The name field SHALL read 智能体名称, the id field 智能体 ID, and the base-model field SHALL be labelled 大模型. The wording SHALL come from interface keys that exist in the locale files with zh-CN values.

The requirement covers the rendered text and placeholders of the editor, its bindings block and the hint of its default-filter selector, and the messages of the two pages. Tooltips, and the parameter and capability components the editor shares with the chat settings and the LLM settings page, are outside it.

#### Scenario: Creating an agent

- **WHEN** a user opens `/workspace/models/create` in the zh-CN locale
- **THEN** the page shows 智能体名称, 智能体 ID and 大模型, and no text of the editor contains 模型 outside 大模型

#### Scenario: The default-filter hint

- **WHEN** a global filter that can be toggled exists and a user opens `/workspace/models/create`
- **THEN** the hint under the default filters contains no 模型 outside 大模型

#### Scenario: Saving an agent

- **WHEN** the user saves a new agent
- **THEN** the success message contains 智能体 and not 模型

#### Scenario: A validation message

- **WHEN** the user saves without choosing an LLM
- **THEN** the message names the 大模型 and contains no other 模型

### Requirement: The LLM settings page keeps its wording

The editor opened from the administrator's model settings page SHALL show the same labels, placeholders and messages as before this change, and SHALL show neither the publish switch nor any agent wording.

#### Scenario: An administrator edits an LLM

- **WHEN** an administrator opens an LLM in the admin model settings in the zh-CN locale
- **THEN** the name field reads 模型名称, the access control is the one shown before, and there is no 发布 switch

### Requirement: Moving the bindings block changes nothing

The editor's bindings for knowledge, tools, native Skills, filters, default filters and actions SHALL load, display and save the same values after the block is moved into its own component, for the agent editor and for the LLM settings page.

#### Scenario: Bindings round trip

- **WHEN** a user opens an agent with one knowledge base, one tool, one native Skill and one filter, changes nothing and saves
- **THEN** the saved `meta` holds the same four bindings

#### Scenario: A binding is changed

- **WHEN** the user removes the tool and adds a second native Skill and saves
- **THEN** the saved `meta` holds exactly that

#### Scenario: Bindings on the LLM settings page

- **WHEN** an administrator opens an LLM in the admin model settings, adds one native Skill and saves, and opens it again
- **THEN** the Skill is shown as bound and the stored `meta` holds it
