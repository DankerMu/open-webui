## Why

Three small deploy defects found during #715 (OCU `main` ad207a1):

- #716: `deploy/release.py` `git()` (~:256) inherits the caller's whole environment. Replace refs in the operator checkout and inherited `GIT_DIR`/`GIT_WORK_TREE`/`GIT_INDEX_FILE`/`GIT_OBJECT_DIRECTORY`/`GIT_CONFIG_*` can change the tree that `verify_tracked_source`, `file_bytes_at_commit`, `checkout_tracked_tree`, `full_commit` and the bundle read, while the inventory still records the SHA. `docker()` (~:239) already pins its environment.
- #717: `deploy/recovery.py:69` `PATH_KEYS` has never had a user.
- #722: `deploy/recovery_resources.py` `_require_root_scoped_path` (~:243) and `_require_prompts_mount` (~:462) catch only `OSError` around `Path.resolve()`; on Python 3.11/3.12 a symlink loop raises `RuntimeError`, so `recovery.py` commands print a traceback instead of `recovery: …` (before any stop).

## What Changes

- `git()` builds an explicit minimal environment, like `docker()`: keep `PATH`, `HOME`, `XDG_CONFIG_HOME`, `LANG`, `LC_*`, `TMPDIR`, `SUDO_UID` (design.md), drop everything else including every `GIT_*`, and set `GIT_NO_REPLACE_OBJECTS=1` and `GIT_TERMINAL_PROMPT=0`. Every `git()` call is local (no fetch, push or remote), so no `SSH_*`, proxy or credential variable is needed; no caller passes its own `env=` today.
- Delete `PATH_KEYS` and the equally unused `release.tracked_paths` (`release.py:2566`, no caller in `deploy/` or `tests/`).
- Both `resolve()` sites catch `(OSError, RuntimeError)` and raise the same `RecoveryError` naming the variable. `release.py`'s unguarded resolves (`confined_relative` `:1389-1391`, the `cmd_*` handlers catching only `ReleaseError`) are a non-goal, filed as a separate follow-up.

## Triage

```text
Issue type: bugfix
Fixture level: expanded
Upstream suggested level: absent
Blast radius: every release build, import and recovery verify reads git through git(); a too-small environment breaks them all
Selected risk packs: Release / packaging; Config / project setup; Error handling; Legacy compatibility; File IO / path safety (error class only)
Evidence floor: tests/deploy green; new tests red first; the orchestrator's release build (tasks.md §3.d) exits 0 with matching SHAs
```

## Capabilities

### New Capabilities

- `ocu-deploy-hygiene`

## Impact

OCU `deploy/release.py`, `deploy/recovery.py`, `deploy/recovery_resources.py`, tests under `tests/deploy/`, `CHANGELOG.md`. No image content change.
