# harness-lint-scoped-eslint-crash Specification

## Purpose

The scoped lint gate never reports a file as conforming when eslint could not check it, except under a documented, expiring crash exemption (#1218).

## Requirements

### Requirement: The scoped lint gate never passes a file eslint could not check

When eslint crashes on a file in the change scope, or on that file's baseline version, the scoped lint gate SHALL fail that file with a message naming it. The only exception is a path listed in the documented eslint crash exemptions, with a reason and an exit condition; the gate SHALL then say the check is waived and still enforce the file's line limit. A listed path on which eslint ran to completion on both sides without crashing, or that matches no file the gate checks with eslint, SHALL fail the gate until its entry is removed. A listed path on which eslint did not run to completion on either side is a tool failure, not a stale exemption.

#### Scenario: A modified file whose baseline also crashes

- **WHEN** eslint crashes on both the current and the baseline version of a modified file that has no crash exemption
- **THEN** the gate fails and names the file as one eslint crashed on

#### Scenario: An exempted crash

- **WHEN** eslint crashes on a file listed in the crash exemptions, and on each side of the file eslint either crashed or ran to completion
- **THEN** the gate passes that file's lint check, says it was waived, and still enforces the file's line limit

#### Scenario: Only the baseline crashes

- **WHEN** eslint crashes on the baseline version of a modified file but not on its current version, and the file has no crash exemption
- **THEN** the gate fails and names the file's baseline as one eslint crashed on

#### Scenario: A stale exemption

- **WHEN** a file listed in the crash exemptions is checked by eslint to completion, without a crash, on both its current and its baseline version, or matches no file the gate checks with eslint
- **THEN** the gate fails and asks for the entry to be removed

#### Scenario: A fork-added file crashes

- **WHEN** eslint crashes on a file the fork added
- **THEN** the gate fails
