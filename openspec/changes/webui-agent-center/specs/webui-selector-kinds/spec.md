## MODIFIED Requirements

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
