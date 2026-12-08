## Why

`recovery.py retarget` names its backup `runtime.env.before-<ocu_source_sha[:12]>` (deploy/recovery.py:550). A release that changes only WebUI keeps the OCU commit, so the second retarget onto it is refused with `already exists; move it aside`. This happened on the acceptance VPS for OCU 3d13274 + WebUI 30a1cea (#711).

## What Changes

- The backup name carries both commits of the target release: `runtime.env.before-<ocu_source_sha[:12]>-<webui_source_sha[:12]>`.
- Retargeting to the same release again is still refused, with the same message.
- Existing backups with the old name are left alone.
- NETWORK-HARDENING and any other doc or script that names the backup are updated.

## Capabilities

### New Capabilities

- `ocu-retarget-backup-name`

## Impact

OCU: `deploy/recovery.py`, its tests, docs. No image change (deploy source only).
