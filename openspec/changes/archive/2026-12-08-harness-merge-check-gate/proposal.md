## Why

`make pr-merge` is the only supported merge path for WebUI and OCU PRs, and it never looked at CI. On WebUI that is harmless: branch protection requires the check `All checks passed`. OCU `main` has branch protection without required checks, and OCU's GitHub Actions stopped starting on 2026-11-23. OCU PRs 270 to 306, 37 in a row, then merged through the guard with no check on their heads. Nothing in the merge path noticed.

## What Changes

- `scripts/pr-merge.py` reads the check rollup of the reviewed head in the same query that reads the closing references. Both modes refuse unless the rollup is `SUCCESS`.
- A head with no checks at all can still merge when the operator states why: `--no-checks-reason "<one line>"`, `PR_NO_CHECKS_REASON` through make. The command prints the reason and writes it into the merge commit. The option admits nothing else: pending, expected, failed or errored checks refuse with or without it, and it refuses on a head that has checks.
- AGENTS.md, the PR template and a decision record describe the rule.

## Triage

```text
Issue type: harness gate
Fixture level: compact
Blast radius: every merge through make pr-merge, in both repositories
Selected risk packs: Public API / CLI / script entry; Error handling
Evidence floor: make test-pr-merge-guard green with the new cases red first; one read-only run against a real open PR
```
