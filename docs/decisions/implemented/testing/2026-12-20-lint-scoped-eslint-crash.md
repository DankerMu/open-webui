---
id: 2026-12-20-lint-scoped-eslint-crash
title: An eslint crash in the scoped lint gate fails the file unless a documented exemption lists it
kind: testing
status: implemented
date: 2026-12-20
supersedes: none
references: issue-1218, issue-1227, openspec changes harness-lint-scoped-eslint-crash and harness-lint-scoped-tool-failure
---

# An eslint crash in the scoped lint gate fails the file unless a documented exemption lists it

## Problem

`scripts/lint-scoped.sh` turned an eslint crash into the violation count `999999`. A fork-added file then failed, because its count must be 0. A file the fork modified passed, because the gate also lints the upstream baseline copy, and when that copy crashes too, `999999 -gt 999999` is false. The file got no eslint check at all, the complexity rule included, while the gate printed "all conform".

Two scoped files are in that state: `src/lib/components/chat/MessageInput.svelte` and `src/lib/components/chat/Messages/Markdown/ConsecutiveDetailsGroup.svelte`. On both, and on their baselines, `@typescript-eslint/no-unused-vars` throws `TypeError: Cannot read properties of undefined (reading 'type')` on Svelte `$:` declarations (#1218).

## Decision

- **A crash is its own verdict.** `count_violations` prints the marker `crashed` instead of a number. For eslint files, `check_file` checks for the marker after it computes the counts and before any numeric comparison. The old stderr banner is gone, so the verdict comes from `check_file` alone.
- **A crash on either side needs an exemption** (owner decision, 2026-12-20). A crash on the current version fails with `eslint crashed on <path> — add a documented eslint_crash_exemptions entry or fix the crash`. A crash on the baseline copy fails with `eslint crashed on the baseline of <path> — …`. A crashing baseline leaves no count for the ratchet to compare against, so a current version that lints is not enough to pass.
- **A listed path is waived, not skipped.** `size_limits.eslint_crash_exemptions` holds `path`, `reason` and `exit_condition` for each entry. A listed file that crashes gets no violation verdict, and a note line says the eslint check was waived. The line ratchet still runs. The node/yaml step that already parses `bounded_overrides` validates the list with the same checks, and a malformed or duplicate entry exits 2.
- **Entries cannot outlive their cause.** An entry whose file lints on both sides fails as a stale exemption. After the workers finish, the parent process fails an entry that matches no file the gate linted with eslint. That covers a file deleted or reverted to upstream, a suffix eslint does not check, and a path under `exemptions`.
- The two files above are listed. Each entry's exit condition is to remove it when eslint no longer crashes on either the file or its upstream baseline. The stale check then forces the removal.

`scripts/test-guardrails.sh` proves each verdict in the section 9 fixture, using a real `$:` sample. A probe first confirms that eslint still crashes on the sample, so a plugin upgrade cannot leave the cases passing without testing anything.

## Alternatives considered

- **A crash on either side needs an exemption** (chosen): no file passes unlinted without a reviewed entry, and the gate removes the entry once it is no longer needed.
- **Skip the ratchet with a warning**: rejected. A warning in a long log is still a pass, which is the hole this change closes.
- **Hold the file to 0 violations**: rejected. eslint produces no count for a crashed file, so there is nothing to compare with 0. A modified upstream file would also fail for violations it inherited.
- **Upgrade the eslint plugin**: rejected here. A dependency upgrade needs explicit confirmation and can change verdicts on every file. The exit condition records when an upgrade removes the entries.
- **Override the rule for the two files** in `.eslintrc.cjs`: rejected. Turning off `no-unused-vars` would hide the switch in the lint config, not in a list that names a reason and an exit condition, and nothing would ever fail it as stale.

## Extension: a linter that did not finish (2026-12-21, #1227)

### Problem

`count_violations` threw away the linter's exit code. When eslint printed no Oops banner and no `path:line:col:` line, the count was 0. That covered an `npx --no-install` npm error when eslint is missing, a killed process and a Node fatal error. The ruff branch dropped stderr and counted `:` lines, so a failing `uv` or ruff also gave 0. With an `npx` shim that exits 1, the gate printed "all conform" for a file with real eslint errors. On the real tree, the same shim made the two crash-exempt files fail as stale exemptions, and no message named the files eslint never checked.

### Decision

The decision above widens from "eslint crashed" to "a linter did not run to completion". A file conforms only when its linter checked it, on the current version and on the baseline copy.

| Tool                            | Exit                                                         | Output                                | Result              |
| ------------------------------- | ------------------------------------------------------------ | ------------------------------------- | ------------------- |
| eslint (`-f unix`)              | any                                                          | contains `Oops! Something went wrong` | `crashed`, as above |
| eslint                          | 0                                                            | any number of `path:line:col:` lines  | count               |
| eslint                          | 1                                                            | 1 or more `path:line:col:` lines      | count               |
| eslint                          | 1 with no such line, 2 without the banner, or any other code | —                                     | tool failure        |
| ruff (`uv run`, stderr dropped) | 0                                                            | no finding line                       | 0                   |
| ruff                            | 1                                                            | 1 or more finding lines               | count               |
| ruff                            | 0 with a finding line, 1 with none, 2, or any other code     | —                                     | tool failure        |

- **A tool failure is its own verdict.** `count_violations` prints `failed:<exit>`. `check_file` checks for it before `crash_verdict` and before any numeric comparison, on both the fork-added and the modified path. The current version fails with `<tool> did not run to completion on <path> (exit <n>) — check the toolchain`, and the baseline copy with `… on the baseline of <path> …`. The violation comparison is skipped and the line limit still runs. A value that is neither a count nor `crashed`, an empty one included, takes the same branch, so the old `${cur_v:-0}` default is gone.
- **It is never waived.** When either side failed, `crash_verdict` does not run. A crash-exempt path is then neither waived nor reported stale, because the gate cannot tell whether the file still crashes. A crash on one side and a failure on the other gives the failure, not a waived note.
- `scripts/test-guardrails.sh` section 9 proves each verdict with `npx` and `uv` shims placed first on `PATH` for one gate run in a subshell, the eslint tool failure on both a modified and a fork-added file. `lint-scoped.sh` has no test hook.

### Alternatives considered

- **The exit code with `-f unix`** (chosen): it gives the verdicts in the table with no parser change, and the crash detection stays as it was.
- **`-f json`**, which the issue recommended: rejected. For every row of the table it gives the same verdict as the exit code with `-f unix`, and it needs a JSON parser in every worker. Its one gain is the blind spot below.
- **A preflight `npx --no-install eslint --version`** that exits 2: rejected. It does not cover an eslint run killed partway through for one file under the parallel workers.

### Consequences

- A broken toolchain now fails every scoped file by name instead of passing them or blaming the crash exemptions.
- Remaining blind spot: under `-f unix`, a linter that exits 0 with no output looks the same as a clean file. A format that lists every checked file, such as eslint's `-f json`, would tell them apart.
