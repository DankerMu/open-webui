# webui-agent-center Specification

## Purpose

The agent center at `/workspace/models`: its cards, tabs, search, summon, edit, delete and enable actions, the list's freshness and counts, and how failed toggles and saves are shown (Plan 3 WP2, #1064).

## Requirements

### Requirement: The agents tab shows the agent center

`/workspace/models` SHALL show the agent center: a page of agent cards with two tabs, 全部 and 我的, a search box, and a create button for a caller who may create agents. 全部 SHALL be selected on arrival and SHALL list every agent the caller can read: published agents, agents granted to the caller or to one of the caller's groups, and the caller's own. 我的 SHALL list the agents the caller created. The lists SHALL come from the existing custom-model list endpoint, 30 per page, with a pagination control when there are more. The page title SHALL use the key `Agent Center`, whose zh-CN value is 智能体中心.

#### Scenario: An employee opens the center

- **WHEN** employee B opens `/workspace/models` and there are a published agent of A, an unpublished agent of A, an agent of A granted to B, and an unpublished agent of B
- **THEN** 全部 shows the published agent, the granted agent and B's own agent, and does not show A's unpublished agent

#### Scenario: The 我的 tab

- **WHEN** B selects 我的
- **THEN** only B's own agent is shown

#### Scenario: Search

- **WHEN** B types part of an agent's name into the search box
- **THEN** only the agents are shown whose name, whose LLM's id, or whose author's name, email or username matches, as the list page did before

#### Scenario: More than one page

- **WHEN** the caller can read 31 agents
- **THEN** the first page shows 30 cards and the pagination control leads to the last one

#### Scenario: No agent matches

- **WHEN** the list is empty
- **THEN** the page shows 未找到智能体

### Requirement: The agent center speaks of agents

In the zh-CN locale the search box SHALL carry the placeholder 搜索智能体 (key `Search Agents`), the empty list the text 未找到智能体 (key `No agents found`), and no text, placeholder, confirmation or message of the page SHALL contain 模型 except as part of 大模型.

#### Scenario: Page texts

- **WHEN** an administrator opens the center in the zh-CN locale, opens the delete confirmation of an agent and cancels it
- **THEN** the placeholder reads 搜索智能体 and none of the texts shown contains 模型 outside 大模型

### Requirement: A card identifies the agent

Each card SHALL show the agent's avatar, name as plain text (the name SHALL NOT link to a chat), description (or the existing "no description" text), the author's name (or the existing "deleted user" text), and the kind badge of the selector: 智能体 for an agent, 团队 for an agent whose `meta.team.members` is a non-empty list. A team's card SHALL also show the avatars of up to five members and, beyond five, the number of the rest. A card of an agent without `user:*:read` SHALL carry the mark 未发布, and a card of an inactive agent the mark 已禁用.

#### Scenario: A published agent of someone else

- **WHEN** B looks at A's published agent
- **THEN** the card shows its avatar, name, description, A's name and the badge 智能体, and no 未发布 mark

#### Scenario: A team with seven members

- **WHEN** an agent's `meta.team.members` lists seven agents
- **THEN** its card shows the badge 团队, five member avatars and the number 2

#### Scenario: One's own unpublished agent

- **WHEN** B looks at B's own agent that has no wildcard grant
- **THEN** the card carries the mark 未发布

#### Scenario: A hidden flag is ignored

- **WHEN** an agent's row still holds `meta.hidden` true
- **THEN** its card looks like any other

### Requirement: Summon opens a chat with the agent

Every card of an active agent SHALL offer 召唤 (key `Summon`), which opens `/?models=<id>` with the id URL-encoded. A card of an inactive agent SHALL NOT offer it. Clicking the card outside its controls SHALL do nothing.

#### Scenario: Summon

- **WHEN** B clicks 召唤 on the card of the agent `team/a b`
- **THEN** the browser is at `/?models=team%2Fa%20b`

#### Scenario: An inactive agent

- **WHEN** an agent is inactive
- **THEN** its card has no 召唤 control

### Requirement: Edit, delete and enable are for callers who may write

A card SHALL offer 编辑, 删除 and the enable switch only when the list marks the agent as writable by the caller. 编辑 SHALL open the agent editor for that agent. 删除 SHALL ask for confirmation and then delete the agent and remove its card. The enable switch SHALL toggle the agent between active and inactive.

#### Scenario: A reader

- **WHEN** B looks at A's published agent, which B may not write
- **THEN** the card offers 召唤 and none of 编辑, 删除 or the enable switch

#### Scenario: The owner deletes

- **WHEN** B confirms 删除 on B's own agent
- **THEN** the agent no longer exists and its card is gone

#### Scenario: The owner disables

- **WHEN** B turns the enable switch off on B's own agent
- **THEN** the agent is inactive, its card carries 已禁用 and offers no 召唤

### Requirement: The removed list functions are gone from the page

The page SHALL NOT offer: clone, import, export of one or all, the tag filter, sorting by column, enable all, disable all, show all, hide all, hide or show one agent, pin to the sidebar, copy link, share to the community, or the community discovery link. The backend endpoints behind them SHALL remain.

#### Scenario: No removed control

- **WHEN** an administrator opens the center, with the Shift key held or not
- **THEN** none of the listed controls is present

#### Scenario: The import endpoint still answers

- **WHEN** an administrator posts a model to the import endpoint
- **THEN** it is imported as before

### Requirement: The agent list shows the latest answer and counts only the unfiltered list

The agent center SHALL show the answer to the latest list request it sent and SHALL ignore an earlier request's answer that arrives later. It SHALL write the Workspace tab count 智能体 only from an unfiltered list: no search query, the view 全部.

#### Scenario: A late unfiltered answer does not replace a search

- **WHEN** the page's first, unfiltered list answer arrives after the answer to a search typed in the meantime
- **THEN** the page keeps the search's rows

#### Scenario: The tab count stays while the employee narrows the list

- **WHEN** the employee clicks 我的 or types a search
- **THEN** the Workspace tab 智能体 keeps the count of the unfiltered list

### Requirement: A failed enable toggle is shown and undone

When the agent center's enable switch is changed and the server refuses or cannot be reached, the agent center SHALL show the error and SHALL undo the change the card showed for that request, unless a list answer applied since the click already shows the stored state; with no other toggle of the agent pending, the card then shows the stored state. After the request has settled it SHALL refresh the model list.

#### Scenario: The toggle request fails

- **WHEN** a writer switches an agent off and the toggle request fails
- **THEN** a toast shows the error, the card no longer reads 已禁用, its switch reads on again, and 召唤 is shown again

#### Scenario: A failed toggle after the list was read again

- **WHEN** a writer switches an agent off, a list answer is applied while the request is pending, and the request then fails
- **THEN** a toast shows the error, and the card shows the agent as enabled: no 已禁用, the switch on, and 召唤 shown

### Requirement: A failed agent save is shown and the editor can be used again

When saving an agent on the edit or create page fails for a reason other than the two refusals the publish flow handles, the page SHALL show the server's message, or the error's own message (a network error's, or the parser's for a non-JSON answer), and SHALL leave the editor usable with the input kept. A validation answer SHALL show its `msg` texts instead of a connection failure. The publish refusal, and the dependents refusal before it was confirmed, SHALL still reach the publish flow unchanged.

#### Scenario: The edit page's save fails

- **WHEN** a writer saves an agent and the server answers an error that the publish flow does not handle, or the network fails
- **THEN** a toast shows the message, the save button is no longer busy, and the page stays on the editor

#### Scenario: The create page's error is readable

- **WHEN** creating an agent fails with an object detail or a network error
- **THEN** the toast shows its message, never `[object Object]` and never nothing

### Requirement: The enable switch is named

The agent card's enable switch SHALL carry an accessible name, the translation of `Enabled`, so that it is told apart from the 发布 switch beside it.

#### Scenario: A screen reader reaches the enable switch

- **WHEN** a writer's card shows its two switches
- **THEN** one is named 发布 and the other 已启用

### Requirement: Agent bindings follow the publish rule's reading

The chat page SHALL read an agent's `meta.skillIds` as the publish rule reads it: only an array counts, and only its distinct non-empty string entries, before it filters them against the reader's active Skills. The default-metadata merge SHALL NOT fill `skillIds`, `ocuSkills`, `knowledge`, `team` or `hidden` into an agent entry; other defaults keep applying.

#### Scenario: A malformed stored skillIds

- **WHEN** a reader opens a chat with an agent whose `meta.skillIds` is a string, an object or a number
- **THEN** no Skill is preselected and the chat page's defaults do not throw

#### Scenario: Defaults hold bindings

- **WHEN** the model defaults hold `skillIds`, `knowledge` and `hidden`
- **THEN** an agent entry in the model list carries none of them, and an LLM entry still gets them
