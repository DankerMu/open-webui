## Why

The PR diff-size guard counts every changed line outside lockfiles, snapshots and i18n catalogs against a 400-line limit. OpenSpec fixtures and archives under `openspec/changes/` are prose, and one fixture is often longer than the limit. Since 2026-11-01, 30 merged PRs carried the `diff-limit-exempt` label. Ten of them fit 400 lines once the lines under `openspec/changes/` are left out, and four of those were nothing but OpenSpec prose. The label was absorbing documentation, which makes it a weaker signal on the PRs where it marks a large code change.

## What Changes

- The guard's `git diff` gains one exclusion: `openspec/changes/**`. Living specs under `openspec/specs/` still count, and the limit stays 400.
- `constraints.yaml` records the scope as a confirmed downgrade (`pr_diff_scope`); AGENTS.md and the PR template name the exclusion.

## Triage

```text
Issue type: harness gate scope
Fixture level: compact
Blast radius: the diff-size verdict of every pull request
Selected risk packs: Config / project setup
Evidence floor: make test-diff-size-guard, with the new exclusion case red first
```
