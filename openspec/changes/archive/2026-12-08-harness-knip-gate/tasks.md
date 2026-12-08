## 1. Fixture

- [x] 1.1 Proposal, tasks, spec.

## 2. Risk packs

- Config / project setup: selected. The gate fails on in-scope dead exports and on an unreadable knip report, and passes on out-of-scope findings. `--only` accepts only `knip`. Evidence a, b.
- Legacy compatibility: selected.
  - `make anti-drift` (no argument) on main is green after the export cleanup.
  - jscpd and vulture verdicts are unchanged on the same tree.
  - The removed `export` keywords break no importer (typecheck and tests).
  - Evidence c.
- Others: not selected (no runtime, schema, auth or deploy change).

## 3. Evidence

`$wt`'s `src/` comes from HEAD (`test-guardrails.sh:26-31` copies only `scripts/`, `docs/` and config files from the working tree). The red/green order is therefore:

1. Add the `--only knip` switch and case 12 with the old data path unchanged. `bash scripts/test-guardrails.sh` reports case 12's probe and broken-knip lines as `FAIL … phantom enforcement`. This is the red run.
2. Fix the data path and the fail-loud handling.
3. Clean up the exports. The orchestrator makes a checkpoint commit on the branch. Then every case-12 line passes and the whole script exits 0, with cases 0–11 unchanged. Report case 12's run time.

- a. **Guardrail case 12**, run in the order above.
- b. **Direct gate runs on this checkout:**
  - (i) `make anti-drift` exits 0 after the cleanup.
  - (ii) With the probe pair from the proposal added untracked, `bash scripts/anti-drift.sh --only knip` exits non-zero and prints `src/lib/knip-probe.ts  unused export: dead`. Remove the probe pair afterwards.
  - (iii) With a stand-in `npx` first on `PATH` that prints garbage for knip, `bash scripts/anti-drift.sh --only knip` exits non-zero and prints `anti-drift: knip report unreadable`. A knip that is not installed (`npx --no-install` exits 1 with empty stdout) takes the same path as the empty-output case; state this in the PR, or run once with a stand-in that only writes stderr and exits 1.
  - (iv) knip's raw report has out-of-scope findings (unused files, dependencies), yet the gate passes.
  - (v) `bash scripts/anti-drift.sh --only jscpd` and `bash scripts/anti-drift.sh --bogus` both exit 2 and name the argument.
  - (vi) A/M rule. The `src/lib/stores/index.ts` findings print as advisory, and the gate passes. A temporary untracked edit that adds `export const knipProbeDead = 1;` to `src/lib/stores/index.ts` (an `M` file) is rejected and named. Revert the edit afterwards with `git diff` and show the file is back to HEAD. Do not use `git checkout` on any path.
- c. **Export cleanup.** Re-run knip at the current main and paste the in-scope list. For each symbol, show its in-file use. Then run `make typecheck` (ceiling unchanged), `make test-frontend` and `make lint-scoped`.
- d. **Mutations.** Each of these must turn case 12 red:
  - put the here-string back;
  - put `except Exception: sys.exit(0)` back;
  - put `2>/dev/null || hits=""` back. This must turn case 12 red if the unreadable verdict reaches the shell through python's exit code. If the check sits in bash before python, say in the PR why this mutation does not apply;
  - treat a report without `issues` as empty;
  - treat every `M`-file finding as advisory. A guardrail sub-case on an `M` file must catch this: add a fork-touched export line to a modified upstream file inside `$wt`.
- e. **Docs and harness.** Run `make doc-gate`, and `make test-guardrails` through the Makefile target. If the CI guardrail timeout changes, say so.

## 4. Implement

- [ ] 4.1 Fix the knip step, add `--only knip` and guardrail case 12, clean up the in-scope exports (#735).
