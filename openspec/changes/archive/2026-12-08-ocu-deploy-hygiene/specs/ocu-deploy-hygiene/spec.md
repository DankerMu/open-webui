## ADDED Requirements

### Requirement: Release git reads are independent of the caller's git state

`deploy/release.py` SHALL run git with an explicit minimal environment that drops inherited `GIT_*` variables and sets `GIT_NO_REPLACE_OBJECTS=1`, so a commit SHA alone determines the bytes read.

#### Scenario: Replace ref in the operator checkout

- **WHEN** the checkout has a replace ref for a blob of the selected commit
- **THEN** `file_bytes_at_commit` and `checkout_tracked_tree` return the commit's original bytes

### Requirement: Recovery path errors stay one line

Recovery path checks SHALL turn a `RuntimeError` from `Path.resolve()` (symlink loop on Python before 3.13) into a `RecoveryError` naming the variable.

#### Scenario: Symlink loop under the deployment root

- **WHEN** a recovery command resolves a path whose `Path.resolve()` raises `RuntimeError` (a symlink loop on Python 3.11/3.12)
- **THEN** it exits non-zero with one stderr line `recovery: <name> cannot be resolved: …` and no traceback
