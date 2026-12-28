# ocu-uploaded-skills Specification

## Purpose

Let administrators upload, replace, delete and grant access to OCU skills packaged as ZIP files, rejecting archives that could escape their directory, exhaust resources or shadow a built-in skill.

## Requirements

### Requirement: Administrator listing with grants

`GET /api/v1/ocu/skills/admin` SHALL return every live uploaded skill, including those the administrator may only manage, as `{name, description, display_name, zip_sha256, size, created_by, updated_at, access_grants}`, without loading the ZIP bytes. `display_name` SHALL be the stored display name, or `null` when none is set. `access_grants` SHALL list the skill's current read grants as `{principal_type, principal_id, permission}` entries, the same format `POST /{name}/access` accepts and the `AccessControl` component consumes. The everyone grant appears as `user` / `*` / `read`. The administrator responses of `POST /{name}/access` and `POST /{name}/display-name` SHALL use this same item shape.

#### Scenario: Listing shows the current grant set

- **WHEN** skill `a` holds the `user:*` read grant and skill `b`'s only grant is group A read
- **THEN** the listing shows `a` with exactly the `user` / `*` / `read` grant and `b` with exactly the group A read grant, and neither item carries the ZIP bytes

#### Scenario: Listing shows the display name

- **WHEN** skill `a` has display name `发票生成` and skill `b` has none
- **THEN** the listing shows `a` with `display_name: "发票生成"` and `b` with `display_name: null`

#### Scenario: Access response shape

- **WHEN** an administrator updates the access of skill `a`
- **THEN** the response item has exactly the listing's fields, including `display_name`

### Requirement: Skill bytes survive upload-directory resets

Uploaded skills SHALL NOT be stored in the Open WebUI upload directory, so the existing administrator actions that empty it SHALL leave every uploaded skill listed and downloadable.

#### Scenario: Reset uploads keeps skills

- **WHEN** an administrator runs the existing "reset uploads" action and then the "delete all files" action
- **THEN** `invoice-builder` is still listed and its download returns the same bytes and SHA-256 as before

### Requirement: Re-upload replaces in place

For a live package, only an administrator or its owner with `workspace.skills` SHALL be able to replace it by uploading a valid ZIP with its exact frontmatter name. A replacement SHALL update the bytes, SHA-256, size, description and update time together, retaining the owner, creation time, generation, display name, grants, additions and individual disable states. A failed replacement SHALL retain the previous values.

#### Scenario: Replace keeps grants and disables

- **WHEN** A owns `invoice-builder`, has granted group G read access, and user U has added and disabled it, and an administrator uploads a different valid ZIP named `invoice-builder`
- **THEN** the SHA-256 and description reflect the new ZIP, the owner remains A, the grants are still exactly group G read, and U's addition and disable state remain

#### Scenario: Owner replaces a published package

- **WHEN** an eligible employee replaces their public package under its original name
- **THEN** it remains public under the same name, display name, owner, creation time and generation

#### Scenario: Replace commit failure

- **WHEN** the DB commit of a replacement upload of `invoice-builder` fails
- **THEN** the response is an error and the listing, SHA-256, size, description and downloaded bytes equal those before the attempt

### Requirement: ZIP validation

The upload SHALL return 400 with a reason, and SHALL leave skill rows (with their bytes), grants, name reservations, additions and disable rows unchanged, when any of the following holds:

- an entry has an absolute path, a `..` component or a backslash;
- an entry is a symbolic link or is encrypted;
- after stripping the shared top-level directory, an entry path has an empty or `.` segment, or a file entry's path lies under another file entry's path (OCU could not write both);
- the archive has more than 2000 entries;
- an entry uses a compression method other than stored or deflated, or is not a regular file or directory;
- the declared uncompressed total exceeds 200 MB; every entry is read and CRC-checked against its declared size, so a forged size cannot hide more data;
- after stripping a single shared top-level directory, there is no root `SKILL.md`, or its frontmatter lacks a `name` matching `^[a-z0-9][a-z0-9-]{0,63}$` or a non-empty string `description`;
- the root `SKILL.md` is larger than 1 MB or is not UTF-8;
- the body is not a ZIP.

A body larger than 50 MB SHALL return 413 with the same no-change guarantee. The server SHALL enforce this cap as the raw body arrives. Every other ZIP validation failure SHALL return 400. Authentication, permission and name conflicts are separate checks.

#### Scenario: Path traversal rejected

- **WHEN** an administrator uploads a ZIP containing a valid `SKILL.md` and an entry `../../evil.sh`
- **THEN** the response is 400 and the skill list and grants are unchanged

#### Scenario: Zip bomb rejected

- **WHEN** an administrator uploads a 300 KB ZIP whose entries decompress to more than 200 MB
- **THEN** the response is 400 and the skill list is unchanged

#### Scenario: Oversized body rejected

- **WHEN** an administrator uploads a 51 MB body
- **THEN** the response is 413 and the skill list is unchanged

#### Scenario: Wrapped directory accepted

- **WHEN** every entry sits under `invoice-builder/` and `invoice-builder/SKILL.md` has valid frontmatter
- **THEN** the upload succeeds as if the files were at the root

#### Scenario: Missing description rejected

- **WHEN** `SKILL.md` frontmatter has a valid `name` and no `description`
- **THEN** the response is 400 and the skill list is unchanged

### Requirement: Reserved built-in names

An upload whose frontmatter name equals a reserved built-in name SHALL return 400 and change nothing. The reserved list is hardcoded and SHALL contain every directory name under OCU `skills/public/` at the pinned OCU revision, `remotion`, and every key of `NATIVE_PROMPT_DESCRIPTIONS` in the pinned `computer-use-server/skill_manager.py` (OCU overrides those descriptions by name whatever the category). The reserved check SHALL ship with the upload route. A drift test SHALL fail when the list does not cover the directory set, `remotion` and the parsed `NATIVE_PROMPT_DESCRIPTIONS` keys. The test locates OCU through `OCU_CHECKOUT`, which defaults to `<repo root>/../open-computer-use` resolved from the repository root, not from the pytest working directory. The test SHALL also fail, rather than skip, when the OCU checkout is absent.

#### Scenario: Built-in name rejected

- **WHEN** an administrator uploads a valid ZIP whose frontmatter name is `docx`
- **THEN** the response is 400 and the built-in `docx` remains the only `docx` OCU lists

#### Scenario: Native description name rejected

- **WHEN** an administrator uploads a valid ZIP whose frontmatter name is `internal-comms`, a `NATIVE_PROMPT_DESCRIPTIONS` key with no `skills/public/` directory
- **THEN** the response is 400 and no `internal-comms` skill is created

#### Scenario: Drift detected

- **WHEN** the pinned OCU checkout contains a `skills/public/` directory or a `NATIVE_PROMPT_DESCRIPTIONS` key missing from the reserved list
- **THEN** the drift test fails naming that name

#### Scenario: Missing checkout fails

- **WHEN** no OCU checkout exists at `OCU_CHECKOUT` or its default
- **THEN** the drift test fails with a message asking for the OCU checkout, and is not skipped

### Requirement: Access update

An administrator SHALL be able to replace a skill's read grants with any set of users, groups and the `user:*` wildcard, using the same grant format as other access-controlled resources. Updating the access of an unknown skill SHALL return 404. A grant whose permission is not `read`, whose principal type is not `user` or `group`, or whose principal id is empty SHALL be rejected with 422 and SHALL leave the stored grants unchanged.

#### Scenario: Narrow to a group

- **WHEN** an administrator replaces `invoice-builder` grants with group A read only
- **THEN** a member of group A holds read access, the owner retains read access and an ordinary non-member other than the owner has none

#### Scenario: Write grant rejected

- **WHEN** an administrator replaces `invoice-builder` grants with a list containing a group A `write` grant
- **THEN** the response is 422 and the stored grants of `invoice-builder` equal those before the call

### Requirement: Hard delete

`DELETE /api/v1/ocu/skills/{name}` SHALL remove the live package, ZIP, display name, grants and every user's uploaded-kind addition and disable state in one transaction. It SHALL retain the English name, owner ID and last generation in the reservation. The reservation SHALL NOT be returned as a live package or authorize an internal download. It SHALL return 200 with `true` on success and 404 for an absent package, including a reserved name with no live row. It SHALL leave same-key native skills, their preferences and stored agent references alone. Management, grant and preference writes racing deletion SHALL either precede cleanup or fail against the absent package, never recreate orphan state.

#### Scenario: Delete removes everything

- **WHEN** an eligible owner or an administrator deletes `invoice-builder` with grants, additions and disable rows
- **THEN** it is absent from every listing and fresh user-config, both authorized download paths return 404, and no grants, additions, disable rows or ZIP remain for that package
- **AND** the owner reservation retains the last generation and a native addition with key `invoice-builder` survives

#### Scenario: Repeated deletion

- **WHEN** the owner deletes the same name again while it is reserved and no live package exists
- **THEN** the request returns 404 and the reservation survives

#### Scenario: Delete fails

- **WHEN** the delete transaction fails after removing some state
- **THEN** the original generation, ZIP, label, owner, grants, additions and switches all survive

#### Scenario: A write overlaps deletion

- **WHEN** a toggle, installation, grant update, display-name edit or publish request races a successful deletion with no subsequent recreation
- **THEN** no write leaves a grant, installation, label or disable record behind, and the reservation still names the original owner

### Requirement: Uploaded package management authority

The browser-facing routes under `/api/v1/ocu/skills` SHALL require a verified user. Administrators SHALL be able to manage every package, independent of personal read bypass. Employees SHALL require `workspace.skills` for upload and management, and ownership for management of a live package. Named read grants SHALL confer no management rights. Anonymous and unverified callers SHALL receive 401. Every route of this capability SHALL return 404 when `ENABLE_OCU_WORKSPACE` is not `true`. A refusal SHALL leave all stored state unchanged.

#### Scenario: Upload permission before processing bytes

- **WHEN** an employee without `workspace.skills` posts a ZIP, including an oversized or conflicting ZIP
- **THEN** the server returns 403 before consuming the body, even if the employee has native import permission

#### Scenario: Private and readable package management

- **WHEN** an employee requests a display-name change, publication change or deletion on another owner's package
- **THEN** an unreadable or missing package returns 404 and a readable package returns 403
- **AND** an employee owner who has lost `workspace.skills` receives 403 on their own package

#### Scenario: Full listing and directed grants

- **WHEN** an employee, including an owner, calls `GET /admin` or `POST /{name}/access`
- **THEN** the response is 401 and no grant list is exposed

#### Scenario: Workspace disabled

- **WHEN** `ENABLE_OCU_WORKSPACE` is false and an administrator attempts upload, listing, access update, label change, publish, download or delete
- **THEN** every request returns 404

### Requirement: A package starts private and its name remains with its owner

`POST /api/v1/ocu/skills/upload` SHALL accept the raw ZIP. A valid first upload SHALL atomically reserve its frontmatter `name` for the caller's user ID, store `created_by` as that ID, save the frontmatter description, bytes in `ocu_skill.data`, SHA-256 and size, and start with no grants, display name, additions or disables. The name SHALL be unique across uploaded packages. Built-in name restrictions remain in force. An eligible employee submitting a live or reserved name belonging to another account SHALL receive 409 regardless of read access. A reservation SHALL survive package or account deletion and convey no read access to a nonexistent package.

The reservation SHALL hold a non-null `generation`, a random UUID encoded as 32 lowercase hexadecimal characters. Every successful first creation or recreation SHALL commit a fresh generation together with the owner and ZIP, including when the bytes are identical to those of a deleted package. A failed transaction SHALL NOT change the reservation. Replacing an existing ZIP, renaming its display label or editing grants or preferences SHALL NOT rotate the generation. The browser and agent binding key remains the English name.

#### Scenario: First upload

- **WHEN** an administrator or eligible employee uploads a valid ZIP with fresh name `invoice-builder`
- **THEN** the response is 200 with `{name, description, zip_sha256, size}` matching that ZIP, the owner can read it, and an ordinary colleague cannot read it

#### Scenario: Existing package migration

- **WHEN** WP3 takes effect for an existing package
- **THEN** the migration reserves its name for its existing `created_by`, assigns it a distinct generation and retains its ZIP, label, grants and switches
- **AND** a live package written without a reservation during the upgrade must acquire a generation under its recorded owner before registry exposure, management or deletion

#### Scenario: First-upload commit failure

- **WHEN** the first upload of a new name fails at commit
- **THEN** no reservation, skill or grant is created, its download returns 404, and a later eligible uploader may claim that name

#### Scenario: Concurrent first uploads

- **WHEN** two eligible employees race to claim one free name
- **THEN** exactly one succeeds and the other receives 409, with owner, generation and bytes from the winner only

#### Scenario: A colleague tries to replace a live package

- **WHEN** another employee with upload permission posts a valid ZIP under an existing owner's name, whether they can read that package or not
- **THEN** the server returns 409 with no owner details, and the package, reservation and preferences are unchanged

#### Scenario: Recreate a deleted package

- **WHEN** the eligible original owner or an administrator recreates a deleted package whose owner account exists
- **THEN** the new package is private, has a fresh generation, still belongs to that original account and starts without a label, addition, grant or disable state
- **AND** another eligible employee cannot recreate it, even if previously granted access

#### Scenario: Recreating identical bytes

- **WHEN** a package is deleted and its original owner re-uploads the very same ZIP
- **THEN** the new registry item has the previous SHA-256 but a different generation
- **AND** a later in-place replacement keeps that new generation

#### Scenario: The owner account is gone

- **WHEN** the original account no longer exists and an administrator recreates the reserved package
- **THEN** the reservation and new private package belong to that administrator with a fresh generation
- **AND** an employee reusing the former owner's email cannot acquire that reservation

#### Scenario: Failed recreation

- **WHEN** recreation fails after a proposed ownership transfer
- **THEN** the previous reservation, including its last generation, survives unchanged and there is no live package

### Requirement: Publish an uploaded package

`POST /api/v1/ocu/skills/{name}/publish` SHALL accept a required JSON boolean `published`. Turning it on SHALL require management authority plus both `sharing.skills` and `sharing.public_skills` for employees. An administrator or an employee with management authority SHALL be able to withdraw publication even after losing sharing permissions. The change SHALL atomically add `user:*:read` on publish or remove public wildcard grants on withdrawal. Named grants, package contents, ownership and preferences SHALL survive either operation. Repeating a permitted request SHALL be idempotent. Success SHALL return 200 with `{name, published}` reflecting the stored grant state.

#### Scenario: Publish then withdraw

- **WHEN** an eligible owner publishes a group-shared package twice and then withdraws publication
- **THEN** there is one wildcard read grant after the second publish and only the original group grant after withdrawal

#### Scenario: Missing sharing permission

- **WHEN** a managing employee lacks either sharing permission
- **THEN** withdrawal succeeds, a subsequent publish attempt returns 403 and the package stays unpublished

#### Scenario: Invalid publication body

- **WHEN** a manager submits an absent `published` field, a number, a string or null
- **THEN** the response is 422 and the grant set is unchanged

#### Scenario: Failed publication commit

- **WHEN** the server cannot commit a publish or withdrawal
- **THEN** the request fails and no grant changes remain

### Requirement: Download a readable uploaded package

`GET /api/v1/ocu/skills/{name}/download` SHALL check the signed-in user's current personal read access and return the exact ZIP bytes as `application/zip` with an attachment filename of `{name}.zip`. No installation, personal enablement, management permission or internal key SHALL be required. Missing and unreadable packages SHALL both return 404 without file content. A download SHALL change no state.

#### Scenario: A colleague can download before adding or while disabled

- **WHEN** a reader without `workspace.skills` downloads a readable package before adding it, or after personally disabling it
- **THEN** both responses contain the exact stored bytes with the validated English filename, even when a display name exists

#### Scenario: No browser read authority

- **WHEN** a reader loses access or requests an unknown name
- **THEN** the download returns 404
- **AND** an internal key alone on the browser endpoint returns 401 for a caller without a session

### Requirement: Owner and administrator display name

An administrator or an employee who owns the package and holds `workspace.skills` SHALL be able to set, change and clear its optional display name, through `POST /api/v1/ocu/skills/{name}/display-name`.

Request body:

- The body SHALL be a JSON object whose `display_name` key is present and is a string or `null`.
- A missing key, any other type, or a body that is not such an object SHALL return 422 and change nothing.

Stored value:

- The server SHALL trim surrounding whitespace.
- An empty string after trimming, or `null`, SHALL clear the name.
- A stored name SHALL be at most 32 characters.
- A stored name SHALL contain no `<`, no `>`, no control character (Unicode `Cc`), no surrogate (`Cs`) and no format character (`Cf`, which includes bidi controls and zero-width characters). `|` is allowed.
- A stored name SHALL contain at least one letter, digit, punctuation mark or symbol (Unicode category class `L`, `N`, `P` or `S`).
- Display names need not be unique.

Lifecycle:

- A ZIP replace SHALL keep the display name.
- A hard delete SHALL remove the display name with the skill, so a later upload of the same name starts without one.

Display-name changes SHALL preserve the English name and generation. The internal registry SHALL omit display names.

#### Scenario: Set and list

- **WHEN** an administrator sets the display name of `invoice-builder` to ` 发票生成`
- **THEN** the response and `GET /admin` show `display_name: "发票生成"`

#### Scenario: Boundary length accepted

- **WHEN** an administrator sets a 32-character display name, or one containing `|`
- **THEN** it is stored as given

#### Scenario: Clear

- **WHEN** an administrator sets the display name to `""`, to `"   "` or to `null`
- **THEN** `GET /admin` shows `display_name: null`

#### Scenario: Rule violations

- **WHEN** an administrator submits a 33-character name, a name containing `<`, a name containing `>`, a name containing a line break, a name containing a tab, a name containing a lone surrogate, a name containing a bidi control such as `U+202E`, a name containing a zero-width space, or a name made only of combining marks
- **THEN** each response is 400 with the reason as its detail string, and the stored name is unchanged

#### Scenario: Malformed body

- **WHEN** an administrator sends `{}`, `{"display_name": 123}` or `{"display_name": true}`
- **THEN** each response is 422 and the stored name is unchanged

#### Scenario: Unknown skill

- **WHEN** an administrator sets the display name of a name that is not uploaded
- **THEN** the response is 404

#### Scenario: Employee owner updates a display name

- **WHEN** the employee owner with `workspace.skills` sets a valid name
- **THEN** the server returns 200 with the updated personal item `{name, description, display_name, enabled}` and no grant list
- **AND** the ZIP, hash, ownership, grants, additions and individual preferences do not change

#### Scenario: Display-name change refused

- **WHEN** an employee who only has read access, or a caller without a session, sets a display name
- **THEN** the response is 403 for the reader and 401 for the anonymous caller, and the stored name is unchanged

#### Scenario: Workspace disabled

- **WHEN** `ENABLE_OCU_WORKSPACE` is not `true` and an administrator calls the route
- **THEN** the response is 404

#### Scenario: Replace keeps the name

- **WHEN** `invoice-builder` has display name `发票生成` and an administrator uploads a new ZIP with the same name
- **THEN** `GET /admin` still shows `发票生成`

#### Scenario: Delete removes the name

- **WHEN** an administrator deletes `invoice-builder` and later uploads a skill named `invoice-builder` again
- **THEN** `GET /admin` shows `display_name: null` for it

#### Scenario: Internal registry excludes display labels

- **WHEN** OCU requests the internal user-config for a user whose enabled skill has a display name
- **THEN** the entry includes the same English name, generation and ZIP digest as before the label change, without the display name
