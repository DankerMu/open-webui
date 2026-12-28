## REMOVED Requirements

### Requirement: The uploaded-skill entry is left for the Skill work package

**Reason**: The WP1 restriction expires with the introduction of employee uploads in WP3.
**Migration**: Update the existing 上传 skill entry in place under the requirement below. Retain the distinction between 工作空间 and a chat's 工作区.

## ADDED Requirements

### Requirement: Skill terminology identifies the owner and the user's choice

The glossary SHALL distinguish the WebUI native skill (说明型, identified by native ID), the uploaded skill (脚本包, identified by the ZIP's English skill name) and built-in OCU skills. It SHALL describe the 技能中心 under 工作空间, employee uploads with management permission, ownership by `created_by`, private first upload and the read-only mount at `/mnt/skills/user/{name}`. It SHALL distinguish 发布 (a public read grant), 添加 (one user's recorded choice), and personal availability.

#### Scenario: An employee publishes a script package

- **WHEN** a reader looks up 上传 skill after an employee publishes a package
- **THEN** the entry explains that another employee can read and download it before adding it, and that a package they have switched off remains unavailable after adding it

#### Scenario: An administrator owns the skill

- **WHEN** a reader compares a publicly readable skill owned by a current administrator with one shared privately to a group by the same administrator
- **THEN** the glossary explains that only the public one qualifies by default for another group member, subject to global native activation or the personal package switch
