# Tasks

## 1. Fixture

- [x] 1.1 Proposal, tasks and the spec delta; `openspec validate harness-merge-check-gate --strict --no-interactive` passes.

## 2. Gate

- [x] 2.1 Tests first, red: a head with no checks refuses in both modes; a stated reason admits it and is printed; `PENDING`, `EXPECTED`, `FAILURE` and `ERROR` refuse with and without a reason; a reason on a green head refuses; malformed check status refuses; a blank or multi-line reason refuses before any GitHub call.
- [x] 2.2 `scripts/pr-merge.py` reads the rollup in the existing query and applies the verdict after the closing-reference comparison; the Makefile passes `PR_NO_CHECKS_REASON` through the environment.
- [x] 2.3 `make test-pr-merge-guard` green; `make pr-merge-check` against an open WebUI PR with running CI refuses with `checks are PENDING`.

## 3. Delivery

- [x] 3.1 Decision record, AGENTS.md and the PR template state the rule.
