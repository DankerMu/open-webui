## Why

#735 (WebUI `main` 3e8d09e): the scoped knip dead-export step of `make anti-drift` has never failed. In `scripts/anti-drift.sh:33-46`, knip's JSON is piped into `python3 -c '…' /dev/stdin <<<"$web_files"`. In bash the here-string replaces the pipe, so python reads the scope list from `/dev/stdin` through `open(sys.argv[1])`, and `json.load(sys.stdin)` then sees empty input. The `JSONDecodeError` is swallowed by `except Exception: sys.exit(0)`, so `hits` is always empty.

Two more layers hide failures: `2>/dev/null || true` on the knip call (`:33`) and `2>/dev/null || hits=""` (`:46`). As a result, a missing or crashing knip also passes.

The defect dates from the initial commit ba10495e4. AGENTS.md lists "Dead code (scoped)" as `block` (Enforcement Index and the Code Canonicality table), and CI runs the step in layer4 (`.github/workflows/ci.yml:182`). `make test-guardrails` has no anti-drift case (`scripts/test-guardrails.sh` cases 0–11), so nothing caught it. The issue reproduced it under GNU bash 5.3.15 and macOS bash 3.2.57.

Once the pipe works, main goes red on 9 scoped findings. Each is a symbol exported but imported nowhere else, while still used in its own file:

| File                                                        | Symbols                                                           |
| ----------------------------------------------------------- | ----------------------------------------------------------------- |
| `src/lib/components/chat/office-leave-guard.ts`             | `OFFICE_LEAVE_BUDGET`, `OfficeCloseReport`, `OfficeLeaveSnapshot` |
| `src/lib/stores/ocu.ts`                                     | `OcuDescribeBody`                                                 |
| `src/lib/apis/ocu/office.ts`                                | `OfficeRestoreResult`, `OfficeResolveResult`                      |
| `src/lib/components/chat/workspace-artifact-office-test.ts` | `OfficeOpenMessage`, `OfficeHandshake`, `OfficeCommandMessage`    |

The issue measured this at 47aacf3, the #733 merge. None of these four files changed in #734 or #736, and the new skins exports are all imported elsewhere. The implementer still re-runs knip at the current main.

knip only analyses exports of files reachable from an entry (`node_modules/knip/dist/graph/build.js:387-396`, `analyze.js:32`). A file nobody imports is reported under the top-level `files` key, not as an unused export, and entry files skip export analysis (`analyze.js:41`). An in-scope dead export is therefore an extra export in a file that something imports.

## What Changes

**Data path.**

- The scope list goes to python through a temp file created with `mktemp`; add an EXIT trap that removes it.
- knip's JSON goes on stdin or in a temp file. There is no here-string.
- The filter is unchanged. It reads `issues[]` entries whose `file` is in scope, with the keys `exports`, `types`, `unresolved` and `duplicates`, and prints each hit as `  <file>  unused <kind>: <name>`.

**Fail loud.**

- knip's stderr is no longer discarded; it is shown when the step fails.
- These cases fail the gate:
  - knip cannot run;
  - its output is empty or not JSON;
  - the JSON has no `issues` list;
  - python errors.

  In each case the step prints `anti-drift: knip report unreadable: <reason>`, and the reason text stays fixed so tests can grep it.

- Delete `except Exception: sys.exit(0)` and the trailing `2>/dev/null || hits=""`.
- knip's own exit code is not the signal. It is 1 whenever any finding exists, including out-of-scope unused files and dependencies. A readable report with no in-scope hit passes.

**Knip-only switch.** `bash scripts/anti-drift.sh --only knip` runs just the knip step.

- `knip` is the only valid value. Any other argument or value exits 2 and names it.
- A narrowed run prints `anti-drift: --only knip — jscpd and vulture skipped`.
- The Makefile `anti-drift` target passes no argument. The script header documents the switch.
- It is a CLI argument rather than an environment variable, because a variable left set in a shell or CI would silently skip jscpd and vulture.
- The switch exists for the guardrail. In the temp worktree the full script would `uv run` vulture, which syncs a fresh `.venv` from `uv.lock` (362 packages), and redirecting uv to the main venv would install the project there, breaking `agents-md-liveness.yml:43-44`'s `--no-install-project`.

**Modified upstream files: only fork-touched lines block.**

- At the current main the fixed gate also reports 9 pre-existing upstream findings in `src/lib/stores/index.ts`: `appData`, `activeUserIds`, `USAGE_POOL`, `WorkspaceSection`, `WorkspaceAction`, `showOverview`, `showFileNav`, `DesktopEvent` and `DesktopEventFile`.
- That file entered the change scope only because #732 added one `Settings` field (a73009a). Scope is per file, so any one-line fork edit to an upstream file pulls in all of that file's upstream dead exports.
- Editing upstream declarations to clear them would break the minimal-diff and rebase-ability rule (AGENTS.md Module Boundaries).
- The gate therefore follows AGENTS.md "Legacy violation baseline", the same carve-out coverage-gate already applies:
  - in a file the fork **added** (`change-scope.sh --status` `A`), every finding blocks;
  - in an upstream file the fork **modified** (`M`), a finding blocks only when its `line` is one the fork added or changed against the baseline rev. These are the `+` lines of `git diff -U0 <baseline> -- <file>`, working tree included.
- Other findings in `M` files print as `  <file>  advisory (upstream): unused <kind>: <name>` and do not fail.
- A finding with no line number in an `M` file blocks, because it cannot be shown pre-existing.
- The same rule makes local-only findings advisory, such as `src/lib/constants.ts` exports that enter scope through the uncommitted branding edit.
- AGENTS.md "Legacy violation baseline" gains one row for knip dead exports: modified upstream files advisory, fork-touched lines block.
- A short decision record in `docs/decisions/implemented/testing/` records the line-level rule and the rejected alternatives (editing upstream, all-advisory for `M`).

**Main stays green.**

- Drop the `export` keyword from each in-scope finding knip reports at the current main.
- Do not delete the declarations: each one is used in its own file.
- If knip reports a symbol with no use anywhere, delete it and say so in the PR.

**Guardrail case 12** in `scripts/test-guardrails.sh` runs in the existing temp worktree `$wt` and must be red before the pipe fix.

- First `ln -s "$repo_root/node_modules" "$wt/node_modules"`, as case 9 does at `:138`. Root `.gitignore:4` ignores it, so it never enters change-scope. No `.venv` is needed, because `--only knip` does not call `uv`.
- **Clean tree:** `bash scripts/anti-drift.sh --only knip` is accepted.
- **Dead export:** add untracked `src/lib/knip-probe.ts` (`export const used = 1; export function dead() {}`) and `src/lib/knip-probe.test.ts` (`import { used } from './knip-probe'`; a `src/**/*.test.ts` entry, `knip.json:7`). The step is rejected and its output names `src/lib/knip-probe.ts  unused export: dead`. Remove the probe afterwards.
- **Broken knip:** put a stand-in `npx` first on `PATH` whose knip branch prints an empty string, then non-JSON, then `{}`, exiting 1 like a normal knip run. Each one is rejected naming `knip report unreadable`. With `--only knip`, jscpd is never invoked, so the stand-in needs no forwarding.

**Docs.** "Dead code (scoped)" (`:27`, `:302`) becomes true at its existing `block` level, and the guardrail row (`:310`) does not list individual guards. The script header comments document `--only` and the A/M rule. The baseline row and decision record are described above.

**Non-goals, reported only:**

- adding knip's `files` (unused files) or dependency findings to the gate;
- `ignoreExportsUsedInFile`, a repo-wide relaxation that would need a decision record;
- `anti-drift.sh:11-12` not checking `change-scope.sh`'s exit status, where an unresolvable baseline gives an empty scope and "nothing to check", exit 0 (CI uses `fetch-depth: 0`, so this is unreached today);
- jscpd's fixed "found duplication" message on any jscpd failure.

## Triage

```text
Issue type: bugfix (harness gate)
Fixture level: compact
Upstream suggested level: absent
Blast radius: make anti-drift / CI layer4 verdicts; 4 source files lose an `export` keyword (types/const used only in-file)
Selected risk packs: Config / project setup (gate semantics, fail-loud, CLI switch); Legacy compatibility (main stays green, out-of-scope knip findings ignored, default make target unchanged)
Evidence floor: guardrail case 12 red before / green after; probe and broken-knip rejections named; make anti-drift green on main after the export cleanup; mutation proof
```

`design.md` omitted (compact).

## Capabilities

### New Capabilities

- `harness-knip-gate`

## Impact

WebUI `scripts/anti-drift.sh`, `scripts/test-guardrails.sh`, AGENTS.md (one baseline-table row), a decision record, and the source files whose findings are listed above (the `export` keyword only). CI layer4 now enforces the step. If case 12 needs a different `timeout-minutes` in `agents-md-liveness.yml`, the PR flags the CI file change. No runtime or deployment change.
