# Tasks

## 1. Fixture

- [x] 1.1 Proposal, tasks and the spec delta; `openspec validate ci-diff-size-openspec-prose --strict --no-interactive` passes.

## 2. Guard

- [x] 2.1 Tests first: OpenSpec change prose, active and archived, is outside the total (red before the change); living specs under `openspec/specs/` still count (green before and after).
- [x] 2.2 `ci.yml` excludes `openspec/changes/**`; `make test-diff-size-guard` green.

## 3. Delivery

- [x] 3.1 Decision record, the `pr_diff_scope` ledger entry in `constraints.yaml`, AGENTS.md and the PR template.
