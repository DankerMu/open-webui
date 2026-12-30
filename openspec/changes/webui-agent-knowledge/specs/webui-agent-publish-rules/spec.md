## MODIFIED Requirements

### Requirement: A published agent's dependencies are readable by everyone

A write that leaves an agent published SHALL be refused unless all of the following hold for the values the write would store:

- every model on the agent's `base_model_id` chain has a row with `user:*:read`;
- when `meta.team.members` is a list, every entry names an existing agent that is published, and no entry is the agent's own id;
- every id in `meta.skillIds` names a native Skill with `user:*:read`;
- every name in `meta.ocuSkills` names an uploaded Skill with `user:*:read`;
- in bundled mode, every item of `meta.knowledge` whose type is `collection` names a knowledge base with `user:*:read`.

Items of `meta.knowledge` of another type SHALL NOT be checked. Only an agent whose own `meta.knowledgeMode` is exactly the string `user` SHALL be exempt from the public knowledge-base check, and only once the runtime enforces personal scope. All other values, including a missing mode, SHALL count as bundled. Personal choices SHALL NOT be published, listed as missing or offered for co-publication. A `meta.team` whose `members` is not a list SHALL be treated as no member list.

Every hop of the chain SHALL be reported with kind `llm`, whatever the row is, and the walk SHALL stop at an id it has already visited. A member entry that names a row without `base_model_id` SHALL be refused with reason `not_found`. A `skillIds`, `ocuSkills` or `knowledge` value that is not a list SHALL be treated as empty. An entry that is not a non-empty string, and a `collection` item without a string `id`, names nothing and SHALL be ignored.

#### Scenario: All dependencies are public

- **WHEN** an employee saves an agent as published whose LLM, one native Skill and one knowledge base each hold `user:*:read`
- **THEN** the save succeeds and the agent is published

#### Scenario: A private native Skill

- **WHEN** an agent is saved as published and `meta.skillIds` holds a Skill without `user:*:read`
- **THEN** the save is refused and the refusal names that Skill with kind `skill` and reason `unpublished`

#### Scenario: A private uploaded Skill

- **WHEN** an agent is saved as published and `meta.ocuSkills` holds the name of an uploaded Skill without `user:*:read`
- **THEN** the save is refused and the refusal names it with kind `uploaded_skill` and reason `unpublished`

#### Scenario: An unknown dependency

- **WHEN** an agent is saved as published and `meta.ocuSkills` holds a name no uploaded Skill has
- **THEN** the save is refused and the refusal names it with reason `not_found`

#### Scenario: An unpublished member

- **WHEN** an agent is saved as published and `meta.team.members` holds the id of an agent that is not published
- **THEN** the save is refused and the refusal names that agent with kind `agent` and reason `unpublished`

#### Scenario: The agent lists itself

- **WHEN** an agent is saved as published and `meta.team.members` holds its own id
- **THEN** the save is refused and the refusal names it with kind `agent` and reason `self`

#### Scenario: A private knowledge base

- **WHEN** a bundled agent is saved as published and `meta.knowledge` holds a `collection` item whose knowledge base lacks `user:*:read`
- **THEN** the save is refused and the refusal names it with kind `knowledge` and reason `unpublished`

#### Scenario: The knowledge mode does not exempt

- **WHEN** 发布携带私有知识库的智能体，模式缺省、为 `bundled`、`USER` 或非字符串
- **THEN** 仍返回原有知识库拒绝

#### Scenario: Only the exact personal mode exempts knowledge

- **WHEN** 同一智能体以 `user` 保存为公开，仍携带旧私有知识库，其他依赖均公开
- **THEN** 保存成功，旧绑定已解除，任何使用者的个人资料都不会出现在发布依赖里

#### Scenario: Other dependencies still block publication

- **WHEN** 发布自配智能体时使用了未公开的大模型、成员、说明型技能和脚本包
- **THEN** 仍返回结构化 400，列出这四类缺失依赖，不列出个人资料

#### Scenario: A file item is not checked

- **WHEN** an agent is saved as published and `meta.knowledge` holds only an item of type `file` that the saver may read
- **THEN** the knowledge rule refuses nothing

#### Scenario: An LLM that is not public

- **WHEN** an agent is saved as published and its `base_model_id` names a model whose row has no `user:*:read`
- **THEN** the save is refused and the refusal names that model with kind `llm` and reason `unpublished`

#### Scenario: An LLM without a row

- **WHEN** an agent is saved as published and its `base_model_id` names a model that has no row
- **THEN** the save is refused and the refusal names that model with kind `llm` and reason `not_found`

#### Scenario: A two-hop chain

- **WHEN** an agent is saved as published on a model whose row holds `user:*:read` and whose own `base_model_id` names a model without `user:*:read`
- **THEN** the save is refused and the refusal names the second model with kind `llm`

#### Scenario: A chain that loops

- **WHEN** two published rows name each other as `base_model_id` and an agent is saved as published on one of them
- **THEN** the check ends, and the save succeeds

#### Scenario: A member that is an LLM

- **WHEN** an agent is saved as published and `meta.team.members` holds the id of a public row without `base_model_id`
- **THEN** the save is refused and the refusal names it with kind `agent` and reason `not_found`

#### Scenario: Unknown member, native Skill and knowledge base

- **WHEN** an agent is saved as published with a member id, a `meta.skillIds` id and a `collection` id that no row has
- **THEN** the refusal lists the three with kinds `agent`, `skill` and `knowledge`, each with reason `not_found`

#### Scenario: Members is not a list

- **WHEN** an agent is saved as published with `meta.team.members` set to a string
- **THEN** the member rule refuses nothing

#### Scenario: Malformed bindings

- **WHEN** an agent is saved as published with `meta.skillIds` set to a string and `meta.knowledge` holding a `collection` item without an id
- **THEN** neither is reported and the save succeeds when the other rules hold

#### Scenario: Several dependencies fail

- **WHEN** an agent is saved as published with a private native Skill and a private knowledge base
- **THEN** the refusal lists both

### Requirement: Every write path is guarded

The rules SHALL be checked on each path that stores a model's grants or `meta`: create, update, access update, import and sync. The toggle path stores neither and SHALL NOT be checked. The rules SHALL be checked against the grants and `meta` the write would store, so an update that changes only `meta` of an already published agent is checked, and so is an import that updates a published agent without carrying grants. An import or a sync SHALL check every agent it would leave published before it writes anything.

On create, update, access update and import, the other models a rule looks at (the LLM chain, the members) SHALL be the rows stored before the write; an import that brings a team together with a member that is not yet stored as published is therefore refused, and succeeds when the member is imported first. A sync replaces the whole table, so it SHALL look for the LLM chain and the members among the rows of its own payload. Skills and knowledge bases SHALL always be the stored ones.

#### Scenario: Create

- **WHEN** an agent is created as published on an LLM that is not public
- **THEN** the request is refused and no row exists afterwards

#### Scenario: An update that keeps the grants

- **WHEN** a published agent is updated with the same grants and a `base_model_id` that now names an LLM that is not public
- **THEN** the update is refused and the stored row is unchanged

#### Scenario: Access update

- **WHEN** the access-update endpoint is called with `user:*:read` for a bundled agent that binds a private knowledge base
- **THEN** the request is refused and the stored grants are unchanged

#### Scenario: Import of a new published agent

- **WHEN** an import carries a new agent with `user:*:read` on an LLM that is not public
- **THEN** the import is refused with status 400 and no model of that import is stored

#### Scenario: Import that updates a published agent without grants

- **WHEN** an import carries no grants for an existing published agent and sets its `base_model_id` to an LLM that is not public
- **THEN** the import is refused with status 400 and the stored row is unchanged

#### Scenario: Sync

- **WHEN** an administrator calls sync with a published agent whose member is not published
- **THEN** the sync is refused and no row is changed or removed

#### Scenario: Import of a team with its new member

- **WHEN** one import carries a published team and, as a new row, the published agent it lists as a member
- **THEN** the import is refused with status 400 and names the member with reason `not_found`

#### Scenario: Sync of a team with its member

- **WHEN** an administrator calls sync with a payload that holds a public LLM row, a published agent on it and a published team that lists that agent
- **THEN** the sync succeeds

#### Scenario: Toggle

- **WHEN** the owner disables and enables a published agent whose LLM is not public
- **THEN** both requests succeed

#### Scenario: An existing violator is edited

- **WHEN** an agent that was published before this change on an LLM that is not public is saved again, still published, with only its description changed
- **THEN** the save is refused and the refusal names the LLM

#### Scenario: An existing violator is left alone

- **WHEN** nobody saves that agent, whose only violation is the LLM that is not public
- **THEN** it stays published and answers as it did before this change

#### Scenario: Access update of an existing personal agent

- **WHEN** 旧自配智能体仍存有私有资料引用，其他依赖全公开，作者仅提交公开授权
- **THEN** 按已存的自配模式发布，不会因这些引用被拒，也不因此获得资料访问权

## ADDED Requirements

### Requirement: Personal mode removes author bindings without sharing resources

服务端 SHALL 在创建、更新、导入的新增和更新分支、同步中，对最终为自配的智能体先移除 `meta.knowledge` 再校验随附文件和发布依赖、存储定义，无论是否发布。旧自配记录的残留绑定及个人配置 SHALL NOT 通过智能体授予文件权限或随智能体对外返回。绑定移除不删除原件，不改资料授权。切换失败保留原有定义和授权。

#### Scenario: A stale payload on each metadata write

- **WHEN** 任何上述写入带有自配模式和原作者的知识库、文件或笔记条目，其余字段和依赖有效
- **THEN** 写入成功，读回不含随附条目，其他绑定保留，原件和资料授权不变

#### Scenario: An existing reference does not confer file access

- **WHEN** 读者只能通过旧自配智能体的残留绑定接触文件 F，或 F 由另一位使用者自配
- **THEN** 模型列表、详情和导出均不暴露 F，读者不能凭该智能体取得 F 的读写权限

#### Scenario: An unsuccessful transition

- **WHEN** 作者把已公开的随附智能体改为自配，但另一项发布依赖不合规，或写入发生错误
- **THEN** 原有模式、随附绑定、授权和个人配置均保持原状
