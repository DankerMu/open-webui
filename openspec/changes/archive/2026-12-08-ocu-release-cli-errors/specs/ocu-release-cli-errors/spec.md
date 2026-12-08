## ADDED Requirements

### Requirement: release.py reports operator errors in one line

`deploy/release.py` commands SHALL exit 1 with a single `release: …` line naming the offending argument or path, and no traceback, when a path argument cannot be resolved, an inventory file cannot be read or is not JSON, or a release path cannot be checked for symbolic links.

#### Scenario: Missing inventory

- **WHEN** `release.py verify --mode images --inventory missing.json` runs and the file does not exist
- **THEN** it exits 1 and stderr is one line starting `release: ` that names `missing.json`

#### Scenario: Symlink loop argument

- **WHEN** `--inventory` or `--delivery` points at a symbolic link loop
- **THEN** it exits 1 with one `release: ` line and no traceback

#### Scenario: Inventory is not JSON

- **WHEN** `--inventory` names a file containing `{`
- **THEN** it exits 1 with one `release: ` line naming the file and no traceback

#### Scenario: Symlink check fails

- **WHEN** `relative_archive_path` checks a path and `is_symlink()` raises `OSError`
- **THEN** it raises `ReleaseError` naming the path
