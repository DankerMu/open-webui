---
id: 2026-12-14-jscpd-flags-only
title: The duplicate-code gate is configured by its jscpd flags alone, and test files count
kind: testing
status: implemented
date: 2026-12-14
supersedes: none
references: issue-1145
---

# The duplicate-code gate is configured by its jscpd flags alone, and test files count

## Problem

`AGENTS.md` (Enforcement Index) and `docs/agents/enforcement-notes.md` named `jscpd.json` as the configuration of the duplicate-code gate (#1145). jscpd 4.3.0 never read that file:

- It reads `--config` when given. Otherwise it reads `.jscpd.json` in the working directory, plus a `jscpd` key in `package.json`.
- `scripts/anti-drift.sh` passes no `--config`, and neither of the other two sources exists.

As a result, the file's ignore list had never applied, and its `threshold` was a dead copy of `constraints.yaml`. An entry in the Enforcement Index pointed at a file that did not run. Deciding whether to wire the file in was also a policy choice: its ignore list excluded `**/*.test.*` and `**/*.spec.*`.

## Decision

- `jscpd.json` is deleted, and the gate's behaviour does not change.
- The threshold comes from `constraints.yaml` `anti_drift.duplicate_code_threshold_percent`.
- Every other setting is a flag of the jscpd command in `scripts/anti-drift.sh`. Any future ignore goes there as an `--ignore` flag, so the gate's configuration stays in one place.
- Test files count toward the gate like any other scoped file. The canonicality rule, one implementation per piece of logic, applies to tests too.
- `make test-guardrails` case 14 proves the policy through the real gate. It adds two identical, untracked `*.test.ts` files to the scope and requires the clone count reported by the gate's jscpd step to rise by exactly one. Two changes to the jscpd command turn the case red: adding `--config jscpd.json` while the file existed, and adding `--ignore '**/*.test.*'`.

## Alternatives considered

- **Pass `--config jscpd.json` and reduce the file to its ignore list** (option 2 in #1145). This honours the bootstrap's apparent intent, but it loosens the gate. Measured by #1145 at `f6342f17a3`, it drops 197 clones at 2.14% to 81 clones at 1.26%, mostly test-to-test clones in frontend tests. The `**/*.test.*` pattern matches no backend `test_*.py` or `e2e/*.e2e.ts` file, so test duplication would count on one side only.
- **Rename the file to `.jscpd.json`** (option 3). It behaves like option 2, but jscpd picks the file up implicitly on every run from the root. It keeps the duplicated threshold, and the script no longer shows it.

## Consequences

- On the current scope, `make anti-drift` reports the same clone count, percentage and verdict before and after the deletion. Test-to-test duplication keeps counting toward the 3% aggregate.
- jscpd still picks up a `.jscpd.json` in the repository root, or a `jscpd` key in `package.json`, without any flag. Adding either would bring back a configuration source outside the script. Case 14 fails if that source ignores test files.
