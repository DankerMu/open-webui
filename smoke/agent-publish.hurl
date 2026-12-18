# smoke/agent-publish.hurl — agent publish rules (AGENTS.md ## Verification Matrix;
# openspec/changes/archive/2026-12-18-webui-agent-center, task 10.1). The seeded admin adds a role-`user` account
# under a generated address and makes the run's own LLM row L public. The user creates a private
# native Skill S; a published agent A that binds S is refused (400, agent_publish_blocked); after S
# is published, A is created published under the same id, and a published team B lists A as a
# member. Unpublishing A is refused (409, agent_has_dependents) until the request confirms it.
# The user deletes B, A and S; the admin deletes the user and L, then proves every row is gone.
# The ids of L, S, A and B and the name of S (skill.name is unique) are built from the run's user
# id, so a second run does not collide.
# Precondition: the account, in no group, gets workspace.models, workspace.skills,
# sharing.public_models and sharing.public_skills from the exports of scripts/dev-env.sh; the
# stored record comes from the first start of .run/data, so a database created before those
# exports needs `make db-reset` once.
# A failed assertion stops the file and leaves that run's user, Skill, agents and public LLM row
# behind; the next run uses new ids and is unaffected.

POST {{base_url}}/api/v1/auths/signin
Content-Type: application/json
{
  "email": "{{seed_email}}",
  "password": "{{seed_password}}"
}

HTTP 200
[Captures]
admin_token: jsonpath "$.token"
[Asserts]
jsonpath "$.role" == "admin"

POST {{base_url}}/api/v1/auths/add
Authorization: Bearer {{admin_token}}
Content-Type: application/json
{
  "name": "Agent Publish Smoke",
  "email": "agent-publish-{{newUuid}}@harness.local",
  "password": "agent-publish-pw",
  "role": "user"
}

HTTP 200
[Captures]
user_id: jsonpath "$.id"
user_email: jsonpath "$.email"
[Asserts]
jsonpath "$.role" == "user"

# L: for an id without a row, access update inserts a row without base_model_id and stores the
# wildcard grant (routers/models.py, update_model_access_by_id), as the admin settings page does.
POST {{base_url}}/api/v1/models/model/access/update
Authorization: Bearer {{admin_token}}
Content-Type: application/json
{
  "id": "smoke-llm-{{user_id}}",
  "name": "Smoke LLM",
  "access_grants": [{"principal_type": "user", "principal_id": "*", "permission": "read"}]
}

HTTP 200
[Asserts]
jsonpath "$.id" == "smoke-llm-{{user_id}}"
jsonpath "$.base_model_id" == null
jsonpath "$.access_grants" count == 1
jsonpath "$.access_grants[0].principal_type" == "user"
jsonpath "$.access_grants[0].principal_id" == "*"
jsonpath "$.access_grants[0].permission" == "read"

POST {{base_url}}/api/v1/auths/signin
Content-Type: application/json
{
  "email": "{{user_email}}",
  "password": "agent-publish-pw"
}

HTTP 200
[Captures]
user_token: jsonpath "$.token"
[Asserts]
jsonpath "$.id" == "{{user_id}}"
jsonpath "$.role" == "user"

# S: a private native Skill. The server lowercases the id, so later requests use the capture; its
# name is unique in the skill table, so it carries the user id as well.
POST {{base_url}}/api/v1/skills/create
Authorization: Bearer {{user_token}}
Content-Type: application/json
{
  "id": "smoke-skill-{{user_id}}",
  "name": "Smoke Skill {{user_id}}",
  "content": "Agent publish smoke skill."
}

HTTP 200
[Captures]
skill_id: jsonpath "$.id"
skill_name: jsonpath "$.name"
[Asserts]
jsonpath "$.name" == "Smoke Skill {{user_id}}"
jsonpath "$.access_grants" count == 0

# A published on the private S is refused with exactly one missing entry: the Skill. Exactly one
# also shows that L is public, since a private L would add an `llm` entry.
POST {{base_url}}/api/v1/models/create
Authorization: Bearer {{user_token}}
Content-Type: application/json
{
  "id": "smoke-agent-{{user_id}}",
  "base_model_id": "smoke-llm-{{user_id}}",
  "name": "Smoke Agent",
  "meta": {"skillIds": ["{{skill_id}}"]},
  "params": {},
  "access_grants": [{"principal_type": "user", "principal_id": "*", "permission": "read"}]
}

HTTP 400
[Asserts]
jsonpath "$.detail.code" == "agent_publish_blocked"
jsonpath "$.detail.missing" count == 1
jsonpath "$.detail.missing[0].*" count == 6
jsonpath "$.detail.missing[0].agent_id" == "smoke-agent-{{user_id}}"
jsonpath "$.detail.missing[0].kind" == "skill"
jsonpath "$.detail.missing[0].id" == "{{skill_id}}"
jsonpath "$.detail.missing[0].reason" == "unpublished"
jsonpath "$.detail.missing[0].owned" == true
jsonpath "$.detail.missing[0].name" == "{{skill_name}}"

POST {{base_url}}/api/v1/skills/id/{{skill_id}}/access/update
Authorization: Bearer {{user_token}}
Content-Type: application/json
{
  "access_grants": [{"principal_type": "user", "principal_id": "*", "permission": "read"}]
}

HTTP 200
[Asserts]
jsonpath "$.id" == "{{skill_id}}"
jsonpath "$.access_grants" count == 1
jsonpath "$.access_grants[0].principal_type" == "user"
jsonpath "$.access_grants[0].principal_id" == "*"
jsonpath "$.access_grants[0].permission" == "read"

# The same id A: the refusal stored no row, else this create would answer 401 MODEL_ID_TAKEN.
POST {{base_url}}/api/v1/models/create
Authorization: Bearer {{user_token}}
Content-Type: application/json
{
  "id": "smoke-agent-{{user_id}}",
  "base_model_id": "smoke-llm-{{user_id}}",
  "name": "Smoke Agent",
  "meta": {"skillIds": ["{{skill_id}}"]},
  "params": {},
  "access_grants": [{"principal_type": "user", "principal_id": "*", "permission": "read"}]
}

HTTP 200
[Asserts]
jsonpath "$.id" == "smoke-agent-{{user_id}}"
jsonpath "$.access_grants" count == 1
jsonpath "$.access_grants[0].principal_type" == "user"
jsonpath "$.access_grants[0].principal_id" == "*"
jsonpath "$.access_grants[0].permission" == "read"

# B: a published team that lists A as its member.
POST {{base_url}}/api/v1/models/create
Authorization: Bearer {{user_token}}
Content-Type: application/json
{
  "id": "smoke-team-{{user_id}}",
  "base_model_id": "smoke-llm-{{user_id}}",
  "name": "Smoke Team",
  "meta": {"team": {"members": ["smoke-agent-{{user_id}}"]}},
  "params": {},
  "access_grants": [{"principal_type": "user", "principal_id": "*", "permission": "read"}]
}

HTTP 200
[Asserts]
jsonpath "$.id" == "smoke-team-{{user_id}}"
jsonpath "$.access_grants" count == 1
jsonpath "$.access_grants[0].principal_type" == "user"
jsonpath "$.access_grants[0].principal_id" == "*"
jsonpath "$.access_grants[0].permission" == "read"

# Unpublishing A while the published B lists it is refused; `access_grants` is a required field.
POST {{base_url}}/api/v1/models/model/access/update
Authorization: Bearer {{user_token}}
Content-Type: application/json
{
  "id": "smoke-agent-{{user_id}}",
  "access_grants": []
}

HTTP 409
[Asserts]
jsonpath "$.detail.code" == "agent_has_dependents"
jsonpath "$.detail.dependents" count == 1
jsonpath "$.detail.dependents[0].*" count == 2
jsonpath "$.detail.dependents[0].id" == "smoke-team-{{user_id}}"
jsonpath "$.detail.dependents[0].name" == "Smoke Team"

# The refused request changed nothing: A still holds the wildcard grant.
GET {{base_url}}/api/v1/models/model?id=smoke-agent-{{user_id}}
Authorization: Bearer {{user_token}}

HTTP 200
[Asserts]
jsonpath "$.access_grants" count == 1
jsonpath "$.access_grants[0].principal_type" == "user"
jsonpath "$.access_grants[0].principal_id" == "*"
jsonpath "$.access_grants[0].permission" == "read"

POST {{base_url}}/api/v1/models/model/access/update?confirm_dependents=true
Authorization: Bearer {{user_token}}
Content-Type: application/json
{
  "id": "smoke-agent-{{user_id}}",
  "access_grants": []
}

HTTP 200
[Asserts]
jsonpath "$.id" == "smoke-agent-{{user_id}}"
jsonpath "$.access_grants" count == 0

# Cleanup. Deleting the user deletes neither its models nor its Skills, so the user deletes B,
# then A (unpublished by now, so no 409), then S.
POST {{base_url}}/api/v1/models/model/delete
Authorization: Bearer {{user_token}}
Content-Type: application/json
{
  "id": "smoke-team-{{user_id}}"
}

HTTP 200
[Asserts]
jsonpath "$" == true

POST {{base_url}}/api/v1/models/model/delete
Authorization: Bearer {{user_token}}
Content-Type: application/json
{
  "id": "smoke-agent-{{user_id}}"
}

HTTP 200
[Asserts]
jsonpath "$" == true

DELETE {{base_url}}/api/v1/skills/id/{{skill_id}}/delete
Authorization: Bearer {{user_token}}

HTTP 200
[Asserts]
jsonpath "$" == true

DELETE {{base_url}}/api/v1/users/{{user_id}}
Authorization: Bearer {{admin_token}}

HTTP 200
[Asserts]
jsonpath "$" == true

POST {{base_url}}/api/v1/models/model/delete
Authorization: Bearer {{admin_token}}
Content-Type: application/json
{
  "id": "smoke-llm-{{user_id}}"
}

HTTP 200
[Asserts]
jsonpath "$" == true

# The cleanup holds: as the admin, A, B and L answer 404, S answers 404 and the user lookup
# answers 400 USER_NOT_FOUND (routers/users.py).
GET {{base_url}}/api/v1/models/model?id=smoke-agent-{{user_id}}
Authorization: Bearer {{admin_token}}

HTTP 404

GET {{base_url}}/api/v1/models/model?id=smoke-team-{{user_id}}
Authorization: Bearer {{admin_token}}

HTTP 404

GET {{base_url}}/api/v1/models/model?id=smoke-llm-{{user_id}}
Authorization: Bearer {{admin_token}}

HTTP 404

GET {{base_url}}/api/v1/skills/id/{{skill_id}}
Authorization: Bearer {{admin_token}}

HTTP 404

GET {{base_url}}/api/v1/users/{{user_id}}
Authorization: Bearer {{admin_token}}

HTTP 400
