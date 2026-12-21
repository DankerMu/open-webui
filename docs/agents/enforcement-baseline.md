# Legacy violation baseline

Detail for [AGENTS.md § Enforcement Index](../../AGENTS.md#enforcement-index).
The removal trigger and precondition of the baseline stay in `AGENTS.md § Legacy violation baseline (temporary)`; the numbers below are the frozen counts that trigger refers to.

## Frozen counts

| Gate                                       | Baseline (upstream, advisory)            | Next milestone target                                       | Owner            |
| ------------------------------------------ | ---------------------------------------- | ----------------------------------------------------------- | ---------------- |
| Files > 800 lines                          | 75                                       | no fork-touched file grows while over the limit             | fork maintainers |
| Functions with complexity > 15 (ruff C901) | 110                                      | 0 in fork-added files; no increase in touched files         | fork maintainers |
| ruff errors (current config)               | 2594                                     | 0 in fork-added files; no increase in touched files         | fork maintainers |
| Backend line coverage                      | 0% (gap 80)                              | ≥ 80% per fork-added file; modified upstream files advisory | fork maintainers |
| svelte-check errors (repo-wide ceiling)    | `baseline.counts.typecheck_errors`       | never rises; lower the ceiling in the same PR when it drops | fork maintainers |
| Repo-wide eslint                           | crashes on upstream `AskUserCard.svelte` | eslint runs per file on the change scope only               | fork maintainers |
| Scoped eslint crashes                      | 2 files in `eslint_crash_exemptions`     | no entry once eslint lints the file and its baseline        | fork maintainers |
| knip dead exports (scoped)                 | advisory list printed by anti-drift      | 0 in fork-added files and on fork-touched lines             | fork maintainers |
| vulture dead code (scoped)                 | advisory list printed by anti-drift      | 0 in fork-added files and on fork-touched lines             | fork maintainers |

The svelte-check ceiling falls with every fix, so its number lives only in `constraints.yaml`; `make typecheck` prints it.

Both dead-code gates read "fork-touched lines" as the lines `git diff -U0` against the change-scope base reports as added or changed; vulture attributes an unused import to the line of the imported name.
Blind spot: a fork change can make upstream code dead without touching the line the finding is reported on, so the finding stays advisory. Two examples: the fork deletes the last use of an upstream name, or the fork adds an early `return` and vulture reports the now-unreachable code at the next statement, an upstream line. knip has the same limitation for exports; review owns it.
