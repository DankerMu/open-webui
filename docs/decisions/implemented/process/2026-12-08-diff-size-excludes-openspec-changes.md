---
id: 2026-12-08-diff-size-excludes-openspec-changes
title: The PR diff-size guard does not count OpenSpec change prose
kind: process
status: implemented
date: 2026-12-08
supersedes: none
references: openspec/specs/ci-diff-size/spec.md; constraints.yaml strictness_profile.downgrades pr_diff_scope
---

# The PR diff-size guard does not count OpenSpec change prose

## Problem

The guard in `.github/workflows/ci.yml` fails a pull request whose diff is over 400 lines, outside lockfiles, snapshots and i18n catalogs, unless the PR carries the label `diff-limit-exempt`. OpenSpec fixtures and archives under `openspec/changes/` are prose, and a single fixture is often longer than the limit.

Since 2026-11-01, 30 merged PRs carried the label. Ten of them fit 400 lines once the lines under `openspec/changes/` are left out, and four of those ten contained nothing else. One PR in six was labelled, and a third of the labels marked documentation. A label used that often for that reason says little on the PRs where it marks a large code change.

## Decision

The guard excludes `openspec/changes/**`, active changes and the archive alike. The limit stays 400. Living specs under `openspec/specs/` still count: they are short, and a large change there is a real change of contract.

The owner confirmed this on 2026-12-08. `constraints.yaml` records it as the downgrade `pr_diff_scope`.

## Alternatives considered

- **Leave the guard alone.** The label keeps working, at the cost above.
- **Exclude all of `openspec/`.** That would also hide rewrites of living specs.
- **Raise the limit.** That loosens the guard for code, which is the thing it exists to bound.

## Consequences

A PR can now carry any amount of OpenSpec change prose without a label. The 20 other labelled PRs since 2026-11-01 were over the limit in code and would still need the label. The fixture review and `openspec validate --strict` remain the checks on that prose; the diff-size guard never read it for quality.

`scripts/ci-diff-size.test.js`, run with `make test-diff-size-guard`, covers the exclusion and the living-spec case against the guard's real run block.
