## MODIFIED Requirements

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
