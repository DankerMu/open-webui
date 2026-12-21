---
id: 2026-12-20-lint-scoped-eslint-crash
title: An eslint crash in the scoped lint gate fails the file unless a documented exemption lists it
kind: testing
status: implemented
date: 2026-12-20
supersedes: none
references: issue-1218, openspec change harness-lint-scoped-eslint-crash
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
