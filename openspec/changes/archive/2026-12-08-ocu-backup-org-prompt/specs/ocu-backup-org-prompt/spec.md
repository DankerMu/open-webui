## ADDED Requirements

### Requirement: Backups carry the company system prompt

`recovery.py backup` SHALL capture `prompts/system-prompt.md`, and restore SHALL put it under the restored root and point `OCU_PROMPTS_DIR` there. Restoring a backup without it SHALL create an empty file, set the key, and say so.

#### Scenario: Restore to a new root

- **WHEN** a deployment with a company prompt is backed up and restored to a different root
- **THEN** `<new root>/prompts/system-prompt.md` has the same bytes, and the restored runtime.env has `OCU_PROMPTS_DIR=<new root>/prompts`

#### Scenario: Pre-#712 backup

- **WHEN** a backup made before #712 is restored
- **THEN** restore succeeds, `<new root>/prompts/system-prompt.md` exists and is empty, `OCU_PROMPTS_DIR` is set, and the output says the backup had no company prompt

#### Scenario: Rollback to an older release

- **WHEN** an operator activates a retained pre-#712 release
- **THEN** activation is not refused over bind paths that only newer releases have
