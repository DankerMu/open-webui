## Why

#712 added `$DEPLOY_ROOT/prompts/system-prompt.md`, an operator-written, single-copy file that shapes every chat. `recovery.py backup` does not capture it, and restore (`bind_selected_runtime`, deploy/recovery_resources.py:988-999) does not rebind `OCU_PROMPTS_DIR` (#715). Restoring to a new root on the same host silently keeps reading the old root's file. A disaster restore on a new host refuses at `up.sh` and the company prompt is lost. The #208 review also left open whether activating a pre-#712 delivery with the new `recovery.py` is refused because the new `SOURCE_BIND_PATHS` lists `org_prompt_filter.py` (the same question applies to `video_production_filter.py`).

## What Changes

- The cold backup captures `prompts/system-prompt.md` as a component, with checksums and manifest like the other components.
- Restore writes it under the new root and rebinds `OCU_PROMPTS_DIR` to `<new root>/prompts` together with the other data roots.
- Restoring a backup made before #712 (no prompts component, no `OCU_PROMPTS_DIR`): restore succeeds, creates an empty file, and writes `OCU_PROMPTS_DIR`. It says plainly that the backup had no company prompt and the file is empty. This is a stated outcome, not a silent skip.
- Activate/rollback to a pre-#712 delivery: verify. If the new `recovery.py` refuses because of bind paths the old release does not have, fix it so the check uses the selected release's own bind list. Otherwise, document which checkout's `recovery.py` to use. The same check covers `video_production_filter.py`.
- BACKUP-RESTORE.md is updated; the #712 caveats there become the new behavior.

## Capabilities

### New Capabilities

- `ocu-backup-org-prompt`

## Impact

OCU: `deploy/recovery.py`, `deploy/recovery_resources.py` (and helpers), tests, BACKUP-RESTORE.md, CHANGELOG. No image change.
