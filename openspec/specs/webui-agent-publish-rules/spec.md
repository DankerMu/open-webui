# webui-agent-publish-rules Specification

## Purpose

What "published" means for an agent (a `user:*:read` grant), the rules that a published agent's native Skills, uploaded Skills, members, knowledge bases and LLM chain be readable by everyone, the write paths those rules guard for every caller, the structured 400 refusal, and how a model, knowledge base, Skill or tool is written together with its grants (Plan 3 WP2, #1064).

## Requirements

### Requirement: Published means readable by everyone

An agent is a model row whose `base_model_id` is set. An agent SHALL count as published exactly when its access grants hold a read grant for the user wildcard (`user:*:read`). A grant to a named user or group SHALL NOT make an agent published.

#### Scenario: A wildcard read grant

- **WHEN** an agent is saved with the grants `user:*:read`
- **THEN** it is published

#### Scenario: A grant to a group only

- **WHEN** an agent is saved with a read grant for one group and no wildcard grant
- **THEN** it is not published and no publish rule is checked

### Requirement: A published agent's dependencies are readable by everyone

A write that leaves an agent published SHALL be refused unless all of the following hold for the values the write would store:

- every model on the agent's `base_model_id` chain has a row with `user:*:read`;
- when `meta.team.members` is a list, every entry names an existing agent that is published, and no entry is the agent's own id;
- every id in `meta.skillIds` names a native Skill with `user:*:read`;
- every name in `meta.ocuSkills` names an uploaded Skill with `user:*:read`;
- every item of `meta.knowledge` whose type is `collection` names a knowledge base with `user:*:read`.

Items of `meta.knowledge` of another type SHALL NOT be checked. `meta.knowledgeMode` SHALL NOT change the outcome. A `meta.team` whose `members` is not a list SHALL be treated as no member list.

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

- **WHEN** an agent is saved as published and `meta.knowledge` holds a `collection` item whose knowledge base lacks `user:*:read`
- **THEN** the save is refused and the refusal names it with kind `knowledge` and reason `unpublished`

#### Scenario: The knowledge mode does not exempt

- **WHEN** the same agent is saved as published with `meta.knowledgeMode` set to `user`
- **THEN** the save is refused in the same way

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

### Requirement: The server reads an agent's native Skills as the publish rule does

When the server handles a chat request, it SHALL read the model's stored `meta.skillIds` as the publish rule reads it: a value that is not a list names nothing, and only the entries that are non-empty strings count. A value the publish rule ignores SHALL add no Skill id to the ones the request itself names and SHALL NOT fail the request. The ids a request names in `skill_ids` and in message mentions are outside this requirement; `models.default_metadata` fills no `skillIds` into an agent entry (requirement "Agent bindings follow the publish rule's reading" of `webui-agent-center`). Every Skill is loaded under the reader's own read permission.

#### Scenario: A dict in place of the list

- **WHEN** an agent's `meta.skillIds` is a dict whose key is the id of a Skill the reader may read, and a chat request for the agent does not itself name that id
- **THEN** the server asks for no Skill by that id

#### Scenario: A string in place of the list

- **WHEN** an agent's `meta.skillIds` is a string, a Skill exists whose id is one of its characters, and a chat request for the agent does not itself name that id
- **THEN** the server asks for no Skill by that id

#### Scenario: Entries that are not ids

- **WHEN** an agent's `meta.skillIds` is a list that holds a Skill id together with `null`, a number, an empty string and a nested list
- **THEN** the server asks for that one Skill besides the ones the request names, and the request does not fail

#### Scenario: A list of ids

- **WHEN** an agent's `meta.skillIds` is a list of two Skill ids, one of them named twice
- **THEN** the server asks for the two Skills besides the ones the request names, as before

### Requirement: The rules apply to every caller and only to published agents

The rules SHALL apply to administrators as to every other caller. They SHALL NOT be checked for a write that leaves an agent unpublished, nor for a row without `base_model_id`. The existing permission that lets a caller store a wildcard grant at all (`sharing.public_models`, or the administrator role) SHALL be evaluated first and unchanged: a caller without it has the wildcard grant removed, the agent is saved unpublished and no rule is checked.

#### Scenario: An administrator is bound

- **WHEN** an administrator saves an agent as published on an LLM that is not public
- **THEN** the save is refused

#### Scenario: A private agent with private dependencies

- **WHEN** an employee saves an agent without a wildcard grant whose Skill and knowledge base are private
- **THEN** the save succeeds

#### Scenario: An LLM row is made public

- **WHEN** an administrator stores `user:*:read` on a row without `base_model_id`
- **THEN** the write succeeds and no rule is checked

#### Scenario: A caller without the public-sharing permission

- **WHEN** an ordinary user without `sharing.public_models` saves an agent with `user:*:read` and a private Skill
- **THEN** the save succeeds, the stored grants hold no wildcard grant, and the agent is not published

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

- **WHEN** the access-update endpoint is called with `user:*:read` for an agent that binds a private knowledge base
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

### Requirement: The refusal is a structured 400

A refusal SHALL have status 400 and a `detail` object with `code` equal to `agent_publish_blocked`, a human-readable `message`, and `missing`, a list with one entry per failed dependency. Each entry SHALL carry `agent_id` (the agent being saved), `kind` (`llm`, `agent`, `skill`, `uploaded_skill` or `knowledge`), `id`, `reason` (`unpublished`, `not_found` or `self`) and `owned` (whether the caller owns the dependency). An entry SHALL carry the dependency's `name` only when `owned` is true. An entry with reason `not_found` or `self` SHALL have `owned` false. A refused write SHALL store nothing.

#### Scenario: The caller owns the dependency

- **WHEN** an employee's publish is refused because of a knowledge base the employee owns
- **THEN** the entry has `owned` true and the knowledge base's name

#### Scenario: Someone else owns the dependency

- **WHEN** an employee's publish is refused because of a private Skill another user owns
- **THEN** the entry has `owned` false, the Skill's id, and no name

#### Scenario: An unauthenticated or unauthorised caller

- **WHEN** a caller without a session, or a caller who may not write the agent, sends the same request
- **THEN** the answer is the one that path gave before this change, and no dependency is revealed

### Requirement: An empty base model is no base model

The server SHALL store an empty `base_model_id` as null on every write path: create, update, import and sync. A row sent with an empty `base_model_id` SHALL count as an LLM row for the publish rules and for the model lists alike. A row already stored with an empty `base_model_id` SHALL read as null, and SHALL be stored as null at its next update, import or sync.

#### Scenario: An empty base model on create

- **WHEN** an administrator creates a model row with `"base_model_id": ""` and a read grant for everyone
- **THEN** the stored `base_model_id` is null, no publish rule runs, and the agent list does not show the row

#### Scenario: An empty base model on sync

- **WHEN** an administrator syncs a payload row with `"base_model_id": ""`
- **THEN** the rows handed to the store carry `base_model_id` null

### Requirement: A model row and its grants are written together

The server SHALL write a model row's columns and its access grants in one transaction on create, update and sync. When either write fails, the server SHALL leave the stored row and its grants as they were and SHALL answer with an error, never with success. An import writes through create and update, so each of its rows is written the same way.

#### Scenario: The grant write fails on update

- **WHEN** an administrator updates a model's name and meta with a grant whose principal id the database cannot store
- **THEN** the server answers 500, and the stored name, meta and grants are those from before

#### Scenario: The grant write fails on create

- **WHEN** an administrator creates a model with a grant whose principal id the database cannot store
- **THEN** the server answers 500 and no row is stored

#### Scenario: The grant write fails during a sync

- **WHEN** a sync payload holds a row whose grant the database cannot store
- **THEN** the sync fails, and every stored row and grant is as it was

### Requirement: A knowledge base's, Skill's or tool's columns and grants are written together

The server SHALL write a knowledge base's, a Skill's or a tool's columns and its access grants in one transaction when the resource is created or updated. When either write fails, the server SHALL leave the stored columns and grants as they were and SHALL answer with an error, never with success. A failed tool update SHALL NOT leave the refused code in the server's tool cache.

#### Scenario: The grant write fails on a knowledge update

- **WHEN** a writer updates a knowledge base's name with a grant whose principal id the database cannot store
- **THEN** the server answers with an error, and the stored name and grants are those from before

#### Scenario: The grant write fails on a Skill update

- **WHEN** a writer updates a Skill's name with a grant whose principal id the database cannot store
- **THEN** the server answers with an error, and the stored name and grants are those from before

#### Scenario: The grant write fails on a tool update

- **WHEN** a writer updates a tool's name and code with a grant whose principal id the database cannot store
- **THEN** the server answers with an error, the stored name, code and grants are those from before, and the tool cache does not serve the refused code

#### Scenario: The grant write fails on a knowledge create

- **WHEN** a writer creates a knowledge base with a grant whose principal id the database cannot store
- **THEN** the server answers with an error, and no knowledge base and no grant is stored

#### Scenario: The grant write fails on a Skill create

- **WHEN** a writer creates a Skill with a grant whose principal id the database cannot store
- **THEN** the server answers with an error, no Skill and no grant is stored, and a later create with the same id succeeds

#### Scenario: The grant write fails on a tool create

- **WHEN** a writer creates a tool with a grant whose principal id the database cannot store
- **THEN** the server answers with an error, no tool and no grant is stored, and a later create with the same id succeeds
