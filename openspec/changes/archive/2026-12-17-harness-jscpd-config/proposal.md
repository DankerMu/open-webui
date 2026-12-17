## Why

The duplicate-code gate does not run with the configuration the docs name (#1145).

- **What the docs say.** `AGENTS.md:285` (Enforcement Index) and `docs/agents/enforcement-notes.md:8` name `jscpd.json` as the gate's config.
- **What jscpd reads.** jscpd 4.3.0 reads only `.jscpd.json` in the working directory, or a `jscpd` key in `package.json`.
- **What the gate passes.** `scripts/anti-drift.sh:70` passes no `--config`.
- **The result.** The file's ignore list has never applied, and its `threshold` is a dead copy of `constraints.yaml:172`. This breaks the rule that every enforcement entry points at what actually runs (`enforcement-notes.md:14`).

Owner decisions:

- **Option 1** (2026-12-13): delete `jscpd.json`, keep the flags, and make the docs name what governs the gate.
- **The `AGENTS.md` change** (2026-12-14): accepted, limited to the Enforcement Index cell.

## What Changes

- **`jscpd.json` is deleted.** The gate's behaviour stays exactly as today: the same command, the same scope and the same verdict. Test files keep counting.
- **The docs name the gate's actual configuration:**
  - the threshold from `constraints.yaml` `anti_drift.duplicate_code_threshold_percent`;
  - the flags of the jscpd command in `scripts/anti-drift.sh`.

  The affected lines are `AGENTS.md:285` and `docs/agents/enforcement-notes.md:8`.

- **A guardrail proves that test files count, through the real gate.** Adding a pair of identical `*.test.ts` files to the gate's scope raises the clone count that the gate's jscpd step reports by one.

Not changed:

- the threshold value;
- the scoping blind spot;
- the vulture and knip steps;
- the `--only` contract.

## Triage

- **Issue type**: bugfix (docs and config drift).
- **Fixture level**: compact. One deleted file, two doc lines, one guardrail case.
- **Upstream suggested level**: absent.
- **Selected risk packs**: none beyond the evidence below. No behaviour of the gate changes, and the before/after numbers are stated.
- **Must preserve**: the gate's verdict and numbers on the current scope.
- **Evidence floor**:
  - the guardrail case, shown to bite through two mutants of the gate's jscpd command;
  - `make anti-drift` before and after;
  - `make test-guardrails`, `make doc-gate` and `make decisions-verify`.
- **Blast radius**: the anti-drift gate's docs; no runtime code. `design.md` is omitted.

## Capabilities

### New Capabilities

- `harness-duplicate-code-gate`: where the duplicate-code gate's configuration lives.

## Impact

- `jscpd.json` (deleted).
- `AGENTS.md` (one Enforcement Index cell).
- `docs/agents/enforcement-notes.md` (one line).
- `scripts/test-guardrails.sh` (one case).
- A new decision record, `docs/decisions/implemented/testing/2026-12-14-jscpd-flags-only.md`. It records option 1 and the policy that test files count, with the measured alternative of 197 clones at 2.14% against 81 clones at 1.26%.
