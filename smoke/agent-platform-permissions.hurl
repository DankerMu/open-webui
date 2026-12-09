# smoke/agent-platform-permissions.hurl — employee workspace permissions (AGENTS.md
# ## Verification Matrix; openspec/changes/archive/2026-12-09-webui-agent-platform-foundation, task 7.1).
# The seeded admin creates a role-`user` account under a generated address, which belongs to no
# group (the harness sets no default group). That account reads its own effective permissions:
# the nine variables exported by scripts/dev-env.sh are on, workspace.tools and workspace.prompts
# stay off and the two access-grants keys keep their code default, on. The admin then deletes the
# account. The file saves no default permissions; the stored record comes from the first start of
# .run/data, so a database created before the nine exports needs `make db-reset` once.
# A failed assertion stops the file before the delete and leaves that run's generated account;
# the next run creates another address and is unaffected.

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
  "name": "Agent Platform Permissions Smoke",
  "email": "agent-platform-permissions-{{newUuid}}@harness.local",
  "password": "agent-platform-permissions-pw",
  "role": "user"
}

HTTP 200
[Captures]
user_id: jsonpath "$.id"
user_email: jsonpath "$.email"
[Asserts]
jsonpath "$.role" == "user"

POST {{base_url}}/api/v1/auths/signin
Content-Type: application/json
{
  "email": "{{user_email}}",
  "password": "agent-platform-permissions-pw"
}

HTTP 200
[Captures]
user_token: jsonpath "$.token"
[Asserts]
jsonpath "$.id" == "{{user_id}}"
jsonpath "$.role" == "user"

GET {{base_url}}/api/v1/users/permissions
Authorization: Bearer {{user_token}}

HTTP 200
[Asserts]
jsonpath "$.workspace.models" == true
jsonpath "$.workspace.knowledge" == true
jsonpath "$.workspace.skills" == true
jsonpath "$.sharing.models" == true
jsonpath "$.sharing.knowledge" == true
jsonpath "$.sharing.skills" == true
jsonpath "$.sharing.public_models" == true
jsonpath "$.sharing.public_knowledge" == true
jsonpath "$.sharing.public_skills" == true
jsonpath "$.workspace.tools" == false
jsonpath "$.workspace.prompts" == false
jsonpath "$.access_grants.allow_users" == true
jsonpath "$.access_grants.allow_groups" == true

DELETE {{base_url}}/api/v1/users/{{user_id}}
Authorization: Bearer {{admin_token}}

HTTP 200
[Asserts]
jsonpath "$" == true

# The account is gone: the admin lookup answers 400 USER_NOT_FOUND (routers/users.py).
GET {{base_url}}/api/v1/users/{{user_id}}
Authorization: Bearer {{admin_token}}

HTTP 400
