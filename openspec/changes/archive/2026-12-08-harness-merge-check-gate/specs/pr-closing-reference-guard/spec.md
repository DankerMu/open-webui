## ADDED Requirements

### Requirement: Green checks on the reviewed head gate merge

The guard SHALL read the check rollup of the reviewed head in the same acquisition that reads the closing references, and SHALL refuse in check-only and guarded-merge modes unless that rollup is `SUCCESS`. A head with no check at all SHALL refuse unless the operator states a one-line reason, which the command SHALL print and SHALL write into the merge commit. The stated reason SHALL admit only a head with no checks: pending, expected, failed or errored checks SHALL refuse with or without it, and a reason given for a head that has checks SHALL refuse. A missing, partial or malformed check status, or one that names a commit other than the reviewed head, SHALL refuse.

#### Scenario: No CI ran on the head

- **WHEN** the reviewed head has no check rollup and the operator gives no reason
- **THEN** the command refuses, names the missing checks and the reason option, and performs no mutation

#### Scenario: Operator admits a head without checks

- **WHEN** the reviewed head has no check rollup and the operator states a one-line reason
- **THEN** the command prints that reason and continues to the normal head-bound merge, whose commit message carries the reason

#### Scenario: Checks are unfinished or failed

- **WHEN** the rollup of the reviewed head is pending, expected, failed or errored, with or without a stated reason
- **THEN** the command refuses, names the state and performs no mutation

#### Scenario: Reason given for a head that has checks

- **WHEN** the operator states a reason and the reviewed head has a check rollup
- **THEN** the command refuses and performs no mutation
