# ocu-uploaded-skill-preferences Specification

## Purpose

Give each user a list of the uploaded skills they are granted and a persistent per-user switch, which together define the user's enabled set used everywhere else.

## Requirements

### Requirement: Granted list with enabled state

`GET /api/v1/ocu/skills/` SHALL list every live uploaded skill the caller owns, holds read access to by grant, or can read through `BYPASS_ADMIN_ACCESS_CONTROL` as an administrator. It SHALL omit unreadable skills. Each item SHALL contain only `{name, description, display_name, enabled}`, with a null display name when unset. The query SHALL NOT load ZIP bytes. The list and toggle SHALL require a verified session (401 otherwise), remain available without `workspace.skills`, and return 404 when `ENABLE_OCU_WORKSPACE` is not `true`.

For each readable package, `enabled` SHALL be true exactly when the caller has not personally disabled it and at least one of these conditions holds:

- the caller owns it
- its current owner is an administrator and its grants include `user:*:read`
- the caller has explicitly added this uploaded skill

The caller's own role SHALL NOT confer automatic enablement of another owner's package. An absent owner account SHALL NOT count as an administrator. The same rule SHALL determine the uploaded item's `enabled` field in the skill center and its inclusion in new registry responses.

#### Scenario: Group-narrowed skill hidden

- **WHEN** a package owned by A is granted only to group G and an ordinary non-member other than A requests the list
- **THEN** the package is absent, even if the caller previously added it

#### Scenario: Owner and colleagues

- **WHEN** an employee publishes a package that nobody has disabled
- **THEN** the employee sees it enabled, another employee sees it disabled until adding it, and the colleague's addition changes only the colleague's result

#### Scenario: Default-open skill listed enabled

- **WHEN** an administrator makes a freshly uploaded package public and an ordinary colleague has neither added nor disabled it
- **THEN** the colleague sees the package with `enabled: true`

#### Scenario: Administrator public and directed packages

- **WHEN** an administrator publishes A and grants B only to a particular colleague who has added and disabled neither
- **THEN** the colleague sees A enabled and B disabled
- **AND** adding B makes it enabled

#### Scenario: Owner role changes

- **WHEN** an administrator who owns a public package becomes an employee
- **THEN** a reader with no addition loses default enablement, a reader who added it keeps that addition, and a personal disable still applies
- **AND** promoting the owner again restores default eligibility without changing either personal record

#### Scenario: Permission restored

- **WHEN** an employee adds a colleague's package, loses all read access, then regains it
- **THEN** it disappears from the next list while unreadable and reappears with the original addition and any personal disable intact

#### Scenario: A deleted package returns under the same name

- **WHEN** U had added and disabled another employee's package and that employee deletes it, recreates it privately and later publishes it again
- **THEN** it disappears from U's fresh personal list while private and reappears with neither an addition nor a personal disable
- **AND** U must add the recreated employee-owned package to make it available, and the next registry response for U then identifies only the new generation

#### Scenario: Display name listed

- **WHEN** `invoice-builder` has display name `发票生成`, `pdf-tools` has none and a reader requests the list
- **THEN** the items report `display_name: "发票生成"` and `display_name: null` respectively, including when disabled

#### Scenario: Toggle response carries the display name

- **WHEN** a user toggles `invoice-builder`, whose display name is `发票生成`
- **THEN** the response carries `display_name: "发票生成"` and the same fields as its list item

### Requirement: Persistent per-user toggle

`POST /api/v1/ocu/skills/{name}/toggle` SHALL accept a required boolean `enabled`. A verified reader can set a personal disable with `false` or clear it with `true`. These operations SHALL persist across sessions, be idempotent, and affect only that reader's disable state for the uploaded package. Neither operation SHALL add or remove an installation. The response SHALL return the current personal item with effective `enabled`. Missing or unreadable skills SHALL return 404 without any state change.

#### Scenario: Disable affects only the caller

- **WHEN** U and V both have the same enabled package and U disables it twice, then signs in again
- **THEN** U's list shows `enabled: false`, V's shows `enabled: true`, and a fresh internal user-config omits it for U and includes it for V

#### Scenario: Clearing the switch does not add an employee package

- **WHEN** a colleague clears their personal disable for a readable employee-owned package they have not added
- **THEN** the operation succeeds but returns `enabled: false`, and the package stays outside the colleague's enabled set until added

#### Scenario: Personal disable survives removal

- **WHEN** a colleague disables an added employee-owned package, removes it from their additions, and adds it again
- **THEN** it remains disabled until the colleague clears the disable

#### Scenario: Ungranted toggle refused

- **WHEN** a user without read access attempts to toggle `invoice-builder`
- **THEN** the response is 404 and neither the disable state nor the installation changes

#### Scenario: Toggle input validation

- **WHEN** a reader omits `enabled` or sends a string, number or null instead of a boolean
- **THEN** the response is 422 and the caller's state is unchanged
