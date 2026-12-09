# Spec Delta

## Purpose

Let a user tell LLMs, agents and agent teams apart in the chat model selector, and narrow the list to one kind.

## ADDED Requirements

### Requirement: Every selector entry has exactly one kind

Each entry of the chat model selector SHALL be classified as one of `team`, `agent` or `llm`:

- `team` — a custom model whose `meta.team.members` is a non-empty list;
- `agent` — any other custom model, that is an entry the server marks as a preset;
- `llm` — every other entry, including connection models, arena models, function models and direct-connection models.

A malformed `meta.team`, a missing `members` or an empty list SHALL NOT make an entry a team.

#### Scenario: A custom model without members

- **WHEN** an entry is a preset and has no `meta.team`
- **THEN** its kind is `agent`

#### Scenario: A custom model with members

- **WHEN** an entry is a preset and `meta.team.members` holds at least one id
- **THEN** its kind is `team`

#### Scenario: An empty or malformed member list

- **WHEN** an entry is a preset and `meta.team.members` is an empty list, or `meta.team` is not an object
- **THEN** its kind is `agent`

#### Scenario: A base model

- **WHEN** an entry is not a preset
- **THEN** its kind is `llm`, whatever its `meta` holds

### Requirement: Agents and teams carry a kind badge

A selector entry of kind `agent` SHALL show a badge with the interface key `Agent` (zh-CN 智能体). An entry of kind `team` SHALL show a badge with the key `Team` (zh-CN 团队). An entry of kind `llm` SHALL show no kind badge. The badge SHALL NOT change what selecting the entry does.

#### Scenario: Badges in a mixed list

- **WHEN** the selector lists one LLM, one agent and one team in the zh-CN locale
- **THEN** the agent shows 智能体, the team shows 团队, and the LLM shows neither

#### Scenario: Selecting a badged entry

- **WHEN** a user selects an entry that shows a badge
- **THEN** the chat's selected model becomes that entry's id, as it did before this change

### Requirement: The selector offers a kind filter

The selector's filter row SHALL offer one option per kind that is present in the list, with the keys `LLM` (zh-CN 大模型), `Agent` and `Team`, placed before the connection and tag options. Choosing a kind option SHALL show only entries of that kind. A kind that no listed entry has SHALL have no option.

#### Scenario: Filtering to LLMs

- **WHEN** the list holds LLMs and agents and the user chooses 大模型
- **THEN** only entries of kind `llm` are listed

#### Scenario: No team exists

- **WHEN** no listed entry is of kind `team`
- **THEN** the filter row has no 团队 option

#### Scenario: Only LLMs exist

- **WHEN** every listed entry is of kind `llm`
- **THEN** the filter row offers 大模型 and no other kind option

### Requirement: One filter is active at a time, as before

The kind options SHALL join the existing single-choice filter: choosing a kind option clears a chosen connection or tag option, and the reverse. Choosing the "all" option SHALL clear the kind filter. The search box SHALL combine with a kind filter the way it combines with a connection or tag filter.

#### Scenario: Switching from a tag to a kind

- **WHEN** a tag option is active and the user chooses 智能体
- **THEN** the tag filter is cleared and only agents are listed

#### Scenario: Search within a kind

- **WHEN** 智能体 is active and the user types a search term
- **THEN** only agents that match the term are listed

### Requirement: Existing filters, order and hidden entries are preserved

This change SHALL NOT alter the order of the list, the behaviour of the connection options (local, external, direct), the behaviour of tag options, or the rule that hides entries marked hidden.

#### Scenario: Connection filter behaves as before

- **WHEN** the user chooses the external connection option
- **THEN** the listed entries are the ones that option listed before this change

#### Scenario: Order without a filter

- **WHEN** no filter and no search term is active
- **THEN** the entries appear in the order they had before this change
