## Facts found before the work (2026-12-14, `main` `3ef8aaae19`)

- **The gate's command.** `scripts/anti-drift.sh:70`: `npx --no-install jscpd --silent --threshold "$threshold" --min-tokens 50 --reporters console $all_files`. `threshold` is read from `constraints.yaml` by the `sed` at `:29`. The script changes to the repository root at `:28`.
- **The `--only` contract.** `--only` accepts `knip` or `vulture` (`:20-22`). `scripts/test-guardrails.sh:875-876` asserts that `--only jscpd` is rejected, and that contract stays.
- **jscpd 4.3.0's config lookup** (`node_modules/jscpd/dist/chunk-RJJ75QFW.js:179-180`, `:195-215`):
  - `--config` if it is given;
  - otherwise `.jscpd.json` in the working directory;
  - plus a `jscpd` key in `./package.json`.

  `package.json` has no `jscpd` key: its only match is the devDependency at `:42`. No `.jscpd.json` exists.

- **`jscpd.json`.** It holds `threshold`, `minTokens`, `reporters`, `ignore` and `gitignore`. Only `ignore` would change behaviour if the file were read, and it never has been.
- **References to the file.**
  - `AGENTS.md:285` and `docs/agents/enforcement-notes.md:8`.
  - A dated fact in `openspec/changes/webui-agent-center/tasks.md:1420` and an archived change. Both are historical records and are not edited.
- **Today's numbers.** The issue measured, on its scope at `f6342f17a3`, 197 clones and 2.14% (1881 of 88005 lines). They move with the scope, so 1.2 records them again.
- **The guardrail worktree.** `scripts/test-guardrails.sh` builds `$wt` from HEAD with `git worktree add --detach` (`:20`) and copies in only the listed files plus `scripts/` and `docs/` (`:26-31`). Its cwd is `$wt` (`:32`), so an uncommitted deletion of `jscpd.json` is not seen there, but an edit to `scripts/anti-drift.sh` is.
- **The clone count is printed.** With `--silent`, jscpd swaps in its `silent` reporter. That reporter still prints `Duplications detection: Found N exact clones with D(P%) duplicated lines in S files` (`node_modules/@jscpd/finder/dist/index.js:799-806`).
- **Untracked files are in scope.** `scripts/change-scope.sh:42` puts untracked files in the change scope.
- **jscpd honours `.gitignore`** (`chunk-RJJ75QFW.js:87-95`). The `var/` entry at `.gitignore:37` therefore hides any path under `/var/...`, and macOS's `$TMPDIR` lives there. A probe must sit inside the worktree, on a relative path.
- **A missing `--config` file reads as `{}`.** jscpd does not fail on it (`:193`).

## 1. Delete the unread config and name what governs the gate

- [ ] 1.1 **Guardrail, test first.** Add one case after the existing anti-drift cases in `scripts/test-guardrails.sh`, where the `node_modules` link (`:783`) and the vulture stand-in `$fake_uv` (`:819-827`) already exist. The case runs in `$wt`.
  - **Run the real gate twice.** Run `bash scripts/anti-drift.sh`, with the vulture stand-in set to report nothing, and parse `Found N exact clones` into N0.
    - Then write two identical, untracked files: `src/lib/jscpd-probe-a.test.ts` and `src/lib/jscpd-probe-b.test.ts`. Each has at least 50 tokens and distinctive identifiers, and exports nothing, so knip reports nothing.
    - Run the gate again and parse N1.
  - **Assert `N1 = N0 + 1`.** A run without a `Found` line fails the case; it never reads as 0. The case does not assert the gate's exit code, because the verdict is the aggregate over the whole scope.
  - **Clean up.** Remove both probes at the end.
  - **Optional speed-up.** A forwarding `npx` stub may answer knip with `{"issues":[]}` and `exec` the real `npx` for everything else.
  - **Show the case bites.** It is green before and after the deletion, so two mutants of `scripts/anti-drift.sh:70` must turn it red (N1 stays N0):
    - **(a) Before the deletion**, add `--config jscpd.json`. `$wt` still has the file at HEAD. This is the regression the issue warns about, wiring the config in. Log it as `mut-config.log`.
    - **(b) After the deletion**, add `--ignore '**/*.test.*'`. Log it as `mut-ignore.log`.
    - Revert each mutant, and show that `scripts/anti-drift.sh`'s `shasum` equals HEAD's.
- [ ] 1.2 **The change.**
  - **Record the numbers before.** Save `make anti-drift`'s output on the current scope to `before.log`.
  - **Delete `jscpd.json`.**
  - **Rewrite `AGENTS.md:285`'s "Where it lives" cell** to: `` `constraints.yaml anti_drift.duplicate_code_threshold_percent` → `scripts/anti-drift.sh` (jscpd flags) ``.
  - **Rewrite `docs/agents/enforcement-notes.md:8`** to: ``- Duplicate code: `jscpd` via `make anti-drift`, flags in `scripts/anti-drift.sh`, threshold from `constraints.yaml` `anti_drift.duplicate_code_threshold_percent` — scoped to the fork's change list; test files count``.
  - **Add the decision record** `docs/decisions/implemented/testing/2026-12-14-jscpd-flags-only.md`. Follow `docs/decisions/README.md` and use the knip-gate record's frontmatter as the model. It records option 1, the policy that test files count, and the measured alternative.
  - **Record the numbers after.** Save `make anti-drift`'s output to `after.log`. The whole `Found N exact clones with D(P%) duplicated lines in S files` line and the verdict must be identical to `before.log`.
- [ ] 1.3 **Gates**:
  - `make test-guardrails`, all cases, including the `--only jscpd` rejection, after the deletion is committed (`$wt` checks out HEAD);
  - `make anti-drift`, `make doc-gate` and `make decisions-verify`.

## Risk packs

None selected. No behaviour of any gate changes, and the before/after logs prove it.

## Not in scope (reported)

The machine-local, gitignored `.claude/skills/eng-init/references/aux-file-templates.md:1397` still says "Duplicate code path: `jscpd.json`". An incremental eng-init run could write the file back. That template is not in the repository.
