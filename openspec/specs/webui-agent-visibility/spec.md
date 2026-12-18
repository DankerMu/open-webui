# webui-agent-visibility Specification

## Purpose

Who can list and use a private agent, a published agent and an LLM once the deployment no longer bypasses model access control, the operator's step of making each LLM public, and agents having no hidden state (Plan 3 WP2, #1059, #1064).

## Requirements

### Requirement: Without the access bypass, grants decide who lists and uses a model

With `BYPASS_MODEL_ACCESS_CONTROL` unset, an ordinary user SHALL be offered a model, and SHALL be able to chat with it, only when the user owns its row or holds a read grant on it, directly, through a group or through the user wildcard; and to chat with an agent the same SHALL hold for every model on its `base_model_id` chain. A model without a row SHALL be offered to administrators only; arena models, which carry their own grants, are outside this requirement.

#### Scenario: Another employee's private agent

- **WHEN** employee A owns an agent without grants and employee B asks for the model list
- **THEN** the agent is not in B's list, and a chat request from B for it is refused

#### Scenario: The owner's own private agent

- **WHEN** A asks for the model list and sends a chat request for A's own agent without grants, based on a public LLM
- **THEN** the agent is in A's list and the request is accepted

#### Scenario: A published agent on a public LLM

- **WHEN** A's agent holds `user:*:read` and its LLM's row holds `user:*:read`
- **THEN** the agent is in B's list and B's chat request for it is accepted

#### Scenario: An agent granted to one employee

- **WHEN** A's agent, based on a public LLM, holds a read grant for B only
- **THEN** it is in B's list, B's chat request for it is accepted, and it is not in the list of a third employee

#### Scenario: An agent granted to a group

- **WHEN** A's agent holds a read grant for a group B belongs to
- **THEN** it is in B's list and not in the list of an employee outside the group

#### Scenario: LLM rows

- **WHEN** one LLM has a row with `user:*:read`, a second has a row without grants and a third has no row
- **THEN** B's list holds the first only, and an administrator's list holds all three

#### Scenario: A legacy published agent on a non-public LLM

- **WHEN** an agent published before this change is based on an LLM without `user:*:read`
- **THEN** it is in B's list and B's chat request for it is refused

### Requirement: The deployment does not bypass model access control

The `[ocu]` deployment overlay SHALL NOT set `BYPASS_MODEL_ACCESS_CONTROL`, and its structure test SHALL assert that. The harness SHALL NOT set it.

#### Scenario: Overlay structure

- **WHEN** the overlay structure test runs
- **THEN** it passes only if the Open WebUI service's environment has no `BYPASS_MODEL_ACCESS_CONTROL` entry

#### Scenario: The test process

- **WHEN** the backend access test starts
- **THEN** it asserts that the variable is unset in its process

### Requirement: The operator is told to make each LLM public

`docs/agent-platform-permissions.md` SHALL state: that the deployment no longer bypasses model access control; that an administrator makes each LLM public in the admin panel's model settings, and does so again for every LLM added later; that an LLM left out is not offered to employees and that an agent based on it cannot be published; that an agent published earlier on an LLM that is not public is listed but refuses employees' chat requests until the administrator makes that LLM public; that an agent published earlier that breaks another publish rule keeps working and is refused at its next save; and the check, done with an ordinary user who belongs to no group: the user is offered every LLM in the chat selector and is not offered another user's unpublished agent. The document SHALL no longer say that a private agent is visible to every employee.

#### Scenario: The document covers the step and the check

- **WHEN** an operator reads the document
- **THEN** it names the manual step, its repetition for new LLMs, the two consequences of a missed LLM, what happens to an earlier published agent on a non-public LLM, the next-save rule for earlier published agents that break another rule, and the check with its no-group condition

#### Scenario: The old statement is gone

- **WHEN** the document is searched for the section that says private agents are visible to every employee
- **THEN** there is none

### Requirement: An agent has no hidden state

The chat model list (`GET /api/models`), which is what every hidden filter of the interface reads, SHALL NOT carry `meta.hidden` for an agent, whatever its row holds. Every write that stores an agent's `meta` (create, update, import, sync) SHALL store it without the `hidden` key. Access update stores no `meta` and leaves the row's `meta` untouched. The Workspace list, the single-model read and the export return rows as stored and MAY carry the key for a row not saved since; the agent center does not read it. Rows without `base_model_id` SHALL keep the key and its effect.

#### Scenario: An agent hidden before this change

- **WHEN** an agent's row holds `meta.hidden` true and a client asks for `GET /api/models`
- **THEN** the agent's entry has no `hidden` key

#### Scenario: Saving drops the key

- **WHEN** an agent is updated with `meta.hidden` true
- **THEN** the stored `meta` has no `hidden` key

#### Scenario: Import and sync drop the key

- **WHEN** an import, and a sync, each carry an agent with `meta.hidden` true
- **THEN** each stored `meta` has no `hidden` key

#### Scenario: A hidden LLM stays hidden

- **WHEN** an LLM's row holds `meta.hidden` true
- **THEN** its entry in the model list carries `hidden` true, and an update of that row keeps the key
