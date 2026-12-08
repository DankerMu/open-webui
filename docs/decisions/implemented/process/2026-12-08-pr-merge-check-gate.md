---
id: 2026-12-08-pr-merge-check-gate
title: The maintained merge command refuses a head whose checks are not green
kind: process
status: implemented
date: 2026-12-08
supersedes: none
references: 2026-10-19-pr-closing-reference-guard; openspec/specs/pr-closing-reference-guard/spec.md
---

# The maintained merge command refuses a head whose checks are not green

## Problem

[`scripts/pr-merge.py`](../../../../scripts/pr-merge.py) compared closing references and left CI to branch protection. That holds for WebUI, whose `main` requires the check `All checks passed`. It does not hold for OCU: its `main` is protected without required checks, and its GitHub Actions stopped starting on 2026-11-23 with every workflow still listed as active. OCU PRs 270 to 306, 37 in a row, merged through the guard with no check on their heads, and nothing in the merge path said so.

## Decision

The guard reads the check rollup of the reviewed head in the query that already reads the closing references. `make pr-merge-check` and `make pr-merge` refuse unless the rollup is `SUCCESS`.

A head with no check at all is a separate case, because it also describes a repository whose CI is down. It merges only when the operator states why in one line:

```sh
make pr-merge PR_REPO=DankerMu/open-computer-use PR_NUMBER=456 PR_HEAD=<full sha> PR_NO_CHECKS_REASON="OCU Actions down since 2026-11-23; tests run locally"
```

The command prints the reason and writes it into the merge commit message, which is the durable record. The reason reaches the guard as typed, from the make command line or the environment; make does not expand a `$` in it. The reason admits nothing else. Pending, expected, failed or errored checks refuse with or without it, and it refuses on a head that has checks, so it cannot stay in a script after CI returns.

The check is the same in both modes. `pr-merge-check` therefore refuses while CI is still running; it still prints the closing-reference sets first.

## Alternatives considered

- **Required status checks on OCU `main`.** This is the right server-side control and should follow once OCU's Actions run again. Today it would block every OCU merge with no stated-reason path, and OCU has no single aggregate job to require: three of its five PR workflows run only for some paths.
- **Check only in merge mode.** Then `pr-merge-check` could pass on a head that `pr-merge` refuses. One verdict for both modes is simpler to reason about.
- **A boolean override.** A flag with no text records nothing. A stated reason costs one line and leaves evidence in the merge commit.
- **Fix OCU's Actions instead.** That is still needed. It does not remove the hole: the guard would again merge unchecked heads the next time CI stops.

## Consequences

Merging a WebUI PR before CI finishes now fails in the guard rather than in GitHub; the outcome is the same. OCU PRs need `PR_NO_CHECKS_REASON` until OCU's Actions run again; after that the reason is refused and must be dropped.

The rollup is GitHub's summary of check runs and commit statuses on the head. Skipped and neutral runs count as success there, so a rollup of `SUCCESS` proves that nothing failed, not that every expected job ran. On WebUI the aggregate job `All checks passed` covers that; OCU has no such job yet.

As before, the guard covers only merges made through the maintained command, and the acquisition and the merge are separate remote operations. [`scripts/test_pr_merge.py`](../../../../scripts/test_pr_merge.py), run with `make test-pr-merge-guard`, covers every verdict against a synthetic `gh`, and the make recipe that hands the reason to the guard.
