# webui-selector-kinds Specification

## Purpose

Let a user tell LLMs, agents and agent teams apart in the chat model selector, and narrow the list to one kind.

## Requirements

### Requirement: Every selector entry has exactly one kind

Each entry of the model list SHALL be classified as one of `team`, `agent` or `llm`, from the entry's `preset` flag and its `info.meta.team.members`:

- `team` — a preset whose `info.meta.team.members` is an array with at least one element;
- `agent` — any other preset;
- `llm` — every entry that is not a preset, including connection models, arena models, function models and direct-connection models.

A `team` value that is not an object, a missing `members`, a `members` that is not an array, and an empty array SHALL NOT make an entry a team.

#### Scenario: A custom model without members

- **WHEN** an entry is a preset and its `info.meta` has no `team`
- **THEN** its kind is `agent`

#### Scenario: A custom model with members

- **WHEN** an entry is a preset and `info.meta.team.members` is an array holding at least one id
- **THEN** its kind is `team`

#### Scenario: Malformed team data

- **WHEN** an entry is a preset and `info.meta.team` is not an object, or has no `members`, or `members` is an empty array, or `members` is a non-empty string
- **THEN** its kind is `agent` in each case

#### Scenario: A base model

- **WHEN** an entry is not a preset
- **THEN** its kind is `llm`, whatever its `info.meta` holds

#### Scenario: Team data at the wrong level

- **WHEN** an entry is a preset whose `team.members` sits beside `info` instead of under `info.meta`
- **THEN** its kind is `agent`

### Requirement: Agents and teams carry a kind badge in the chat selector

In the chat model selector, an entry of kind `agent` SHALL show a badge with the interface key `Agent` (zh-CN 智能体), and an entry of kind `team` SHALL show a badge with the key `Team` (zh-CN 团队). An entry of kind `llm` SHALL show no kind badge. The badge SHALL NOT change what selecting the entry does.

#### Scenario: Badges in a mixed list

- **WHEN** the chat selector lists one LLM, one agent and one team in the zh-CN locale
- **THEN** the agent shows 智能体, the team shows 团队, and the LLM shows neither

#### Scenario: Selecting a badged entry

- **WHEN** a user selects an entry that shows a badge
- **THEN** the chat's selected model becomes that entry's id, as it did before this change

### Requirement: The chat selector offers a kind filter

The filter row of the chat model selector SHALL offer kind options before the connection and tag options, in the order `LLM` (zh-CN 大模型), `Agent`, `Team`. The `LLM` and `Agent` options SHALL always be offered. The `Team` option SHALL be offered only when the model list holds at least one team. Whether a team exists SHALL be judged on the whole model list without hidden entries; the search term and the active filter SHALL NOT change which kind options are offered. Choosing a kind option SHALL show only entries of that kind. The server no longer marks an agent or a team as hidden (`webui-agent-visibility`); the selector SHALL still leave out any entry that carries the mark.

#### Scenario: Filtering to LLMs

- **WHEN** the list holds LLMs and agents and the user chooses 大模型
- **THEN** only entries of kind `llm` are listed

#### Scenario: No team exists

- **WHEN** no entry of the model list is of kind `team`
- **THEN** the filter row offers 大模型 and 智能体 and no 团队 option

#### Scenario: Only LLMs exist

- **WHEN** every entry of the model list is of kind `llm`
- **THEN** the filter row still offers 大模型 and 智能体, and choosing 智能体 lists nothing

#### Scenario: The only team is hidden

- **WHEN** the filter options are built from a list whose single team entry carries the hidden mark, and hidden entries are not included
- **THEN** the filter row has no 团队 option

#### Scenario: Options stay while a kind is active

- **WHEN** the list holds LLMs, agents and a team, and 智能体 is active
- **THEN** the filter row still offers 大模型, 智能体 and 团队

#### Scenario: Option order

- **WHEN** the list holds a team, a local model and a tagged model
- **THEN** the kind options come first, in the order 大模型, 智能体, 团队, followed by the connection options and then the tag options

### Requirement: One filter is active at a time, as before

The kind options SHALL join the existing single-choice filter: choosing a kind option clears a chosen connection or tag option, and choosing a connection or tag option clears a chosen kind. Choosing the "all" option SHALL clear the kind filter. The search box SHALL combine with a kind filter the way it combines with a connection or tag filter. A change of the kind filter SHALL reset the keyboard highlight and the scroll position the way a change of the tag or connection filter does.

#### Scenario: Switching from a tag to a kind

- **WHEN** a tag option is active and the user chooses 智能体
- **THEN** the tag filter is cleared and only agents are listed

#### Scenario: Switching from a kind to a connection

- **WHEN** 智能体 is active and the user chooses the external connection option
- **THEN** the kind filter is cleared and the external entries of every kind are listed

#### Scenario: Choosing all

- **WHEN** 大模型 is active and the user chooses the "all" option
- **THEN** entries of every kind are listed

#### Scenario: Search within a kind

- **WHEN** 智能体 is active and the user types a search term
- **THEN** only agents that match the term are listed

#### Scenario: Highlight after a kind change

- **WHEN** the user chooses a kind option while another entry was highlighted
- **THEN** the highlight is on the selected model if the filtered list holds it, and on the first listed entry otherwise

### Requirement: Other uses of the selector show no kind badge and no kind filter

Where the selector component is used to pick a model in selection-only mode, as the agent editor does for the base model, it SHALL show no kind badge and no kind option. Its connection and tag options SHALL be as before.

#### Scenario: The base-model picker of the agent editor

- **WHEN** a user opens the base-model picker of the agent editor on a stack that holds an LLM and an agent
- **THEN** no entry shows a kind badge and the filter row has no kind option

### Requirement: Existing filters, order and hidden entries are preserved

This change SHALL NOT alter the order of the list, the behaviour of the connection options (local, external, direct), the behaviour of tag options, or the rule that leaves hidden entries out of the list.

#### Scenario: Connection filter behaves as before

- **WHEN** the user chooses the external connection option
- **THEN** the listed entries are the ones that option listed before this change

#### Scenario: Tag filter behaves as before

- **WHEN** the user chooses a tag option
- **THEN** the listed entries are the ones whose tags hold that tag, compared without regard to case

#### Scenario: A hidden entry under a kind filter

- **WHEN** a hidden LLM exists, hidden entries are not included, and the user chooses 大模型
- **THEN** the hidden LLM is not listed

#### Scenario: Order without a filter

- **WHEN** no filter and no search term is active
- **THEN** the entries appear in the order they had before this change
