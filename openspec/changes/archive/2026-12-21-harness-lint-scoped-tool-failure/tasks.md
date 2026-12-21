# Tasks

## 1. Guardrail cases first (red on `main`)

- [x] 1.1 In `scripts/test-guardrails.sh` section 9, add a helper that runs `scoped_size_gate` with a shim directory (under the guardrail's `$tmp`) first on `PATH`. Put a `printf` + `exit` script there named `npx` or `uv`. Restore `PATH` after the run; the shim never leaks into later cases.
- [x] 1.2 Add these cases. The shims are `printf` + `exit` scripts, except where a case says otherwise.
  - **(i) eslint fails without the banner, on an exempt path.**
    - Setup:
      - Modify `crash_both` so it has status M, for example with `crash_svelte "$crash_both" 4`.
      - List `crash_both` in the crash exemptions.
      - The `npx` shim prints `npm error could not determine executable to run` to stderr and exits 1.
    - Required strings: `eslint did not run to completion on $crash_both (exit 1)` and `eslint did not run to completion on the baseline of $crash_both (exit 1)`.
    - Forbidden strings: `all conform`, `stale eslint crash exemption`, `eslint check waived`, `matches no scoped eslint file`.
    - Add a small negative-match helper; `expect_reject` only checks for required strings.
    - Restore the file and the list afterwards.
  - **(j) eslint exits 1 with output that does not parse.**
    - Setup: a scoped eslint file with no exemption, for example `sized_svelte "$lints_clean" 4`, restored afterwards.
    - The shim prints a line that is not `path:line:col:` and exits 1.
    - Required string: `eslint did not run to completion on $lints_clean (exit 1)`.
  - **(l) eslint exits 2 without the Oops banner.**
    - Setup: the same scoped file as (j).
    - The shim prints `TypeError: x` and exits 2.
    - Required string: `eslint did not run to completion on $lints_clean (exit 2)`.
    - Forbidden string: `eslint crashed on`.
  - **(m) eslint fails only on the baseline side.**
    - Setup:
      - The real `npx` path is resolved before `PATH` is changed.
      - The shim delegates to the real `npx` unless its file argument contains `/cmp/`. In that case it exits 1 with no output.
      - Run it on `crash_base`, modified with `crash_svelte "$crash_base" 4` so its current version still really crashes, has status M and is listed as exempt.
    - This tests the design's review question: can a crash on the current side, together with a failure on the baseline side, still produce a waived note? It must not.
    - Required string: `eslint did not run to completion on the baseline of $crash_base (exit 1)`.
    - Forbidden strings: `eslint check waived`, `stale eslint crash exemption`, and `eslint did not run to completion on $crash_base (exit` (the current-version message).
    - Place (m) inside the existing crash-probe `if`, so it runs only while the `$:` sample really crashes.
  - **(k) ruff.**
    - Setup: a `.py` file committed in the freeze commit, in scope (modified) only for these cases and restored after them. No `.py` file may stay in scope for later cases.
    - A `uv` shim that imitates ruff covers four inputs:
      - exit 0 with no output: accepted;
      - exit 1 with one `<path>:1:1: F401 x` line for the current file, while the shim answers exit 0 with no output when its file argument contains `/cmp/` (the baseline copy): rejected with `ruff violations rose 0 -> 1`;
      - exit 1 with no finding line: rejected with `ruff did not run to completion on`;
      - exit 2: rejected with `ruff did not run to completion on` … `(exit 2)`, and no `all conform`.
    - A ruff exit of 0 with a finding line also counts as a failure, but it needs no case of its own.
    - Real ruff is not required. The fixture is not a uv project, and on ubuntu CI `ruff` is not on `PATH` there.
- [x] 1.3 Run `make test-guardrails` on the unchanged `lint-scoped.sh`. (i), (j), (l), (m) and the failure inputs of (k) must fail: the gate accepts, or it names the wrong reason. Save the run as `.run/queue/1227/red.log`.

## 2. Gate

- [x] 2.1 eslint branch of `count_violations`: capture the exit code (`out="$(…)"; rc=$?`).
  - The Oops banner gives `crashed`.
  - Exit 0 gives the count.
  - Exit 1 with a count of 1 or more gives the count.
  - Anything else gives a tool-failure marker with the code, for example `failed:<rc>`.
- [x] 2.2 ruff branch: capture the exit code of `uv run … ruff check`, keeping stderr out of the count.
  - Exit 0 with a count of 0 gives 0.
  - Exit 1 with a count of 1 or more gives the count.
  - Anything else gives the marker.
- [x] 2.3 `check_file`: before any numeric test, and before `crash_verdict` decides on waived or stale, branch on the marker for the current value and the baseline value.
  - Current version: report `<tool> did not run to completion on <path> (exit <n>) — check the toolchain`.
  - Baseline copy: report `<tool> did not run to completion on the baseline of <path> (exit <n>) — check the toolchain`.
  - Skip the violation comparison and keep the line checks.
  - A crash-exempt path is neither waived nor reported stale when either side failed.
  - The existing `${cur_v:-0}` defaulting must not turn an empty result into a pass. The new branches give a value on every path, so drop or narrow the default if it can hide one.
- [x] 2.4 Export any new function to the `xargs` workers. Keep the scope-ordered read-back.
- [x] 2.5 Green:
  - `make test-guardrails` passes, all old and new cases (`green.log`).
  - `make lint-scoped` on the real tree exits 0 and prints exactly the two waived notes (`lint-scoped.log`). If it shows any "did not run to completion" on the real tree, a current file or a baseline copy, stop and report. Do not loosen the rules.
- [x] 2.6 Manual check on the real tree: run `scripts/lint-scoped.sh` with an `npx` shim first on `PATH`. It must exit non-zero and name `eslint did not run to completion on`, with no `all conform` and no `stale eslint crash exemption`. Save it as `shim-real.log`. The shim lives in the session scratchpad or `/tmp`, never in the working tree.

## 3. Docs and verification

- [x] 3.1 Update the `lint-scoped.sh` header comment. Add a section to `docs/decisions/implemented/testing/2026-12-20-lint-scoped-eslint-crash.md` covering:
  - a linter that did not finish is a failure that cannot be waived;
  - the exit-code table for both tools;
  - the rejected preflight alternative;
  - the rejected `-f json` alternative, which the issue recommended. The exit code plus `-f unix` gives the same verdicts without a parser change;
  - the remaining blind spot: under `-f unix`, a tool that exits 0 with no output looks the same as a clean file.

  Touch `docs/agents/enforcement-notes.md` only if its lint-scoped text becomes wrong.

- [x] 3.2 Run `make doc-gate`, `make decisions-verify`, `make fmt-check` and `make anti-drift`. Check that `git diff --stat -- .github` is empty.

## Risk packs

- **Public API / CLI / script entry — selected.** The exit status and messages of a `block` gate change on the failure path. Covered by 1.2 (i–m), 2.5, 2.6 and CI layer1.
- **Error handling / rollback / partial outputs — selected.** This is the core of the issue: a tool that fails, or output that does not parse, must never count as 0. Covered by 1.2 (i–m) and 2.1–2.3.
- **Legacy compatibility / examples — selected.** Every passing file and every existing verdict must stay the same. Covered by the existing guardrail cases in 2.5 and the real-tree run in 2.5.
- **Concurrency / shared state / ordering — selected.** The `xargs` workers must see the new functions, and the output must stay in scope order. Covered by 2.4 and 2.5, which run the parallel path.
- **Documentation / migration notes — selected.** Covered by 3.1 and 3.2.
- **Config / project setup — not selected.** No new `constraints.yaml` key.
- **File IO / path safety / overwrite — not selected.** The shims live under the guardrail `$tmp` or the scratchpad.
- **Schema / columns / units / field names — not selected.** No data schema.
- **Auth / permissions / secrets — not selected.** Not touched.
- **Resource limits / large input / discovery — not selected.** Scope discovery is unchanged.
- **Release / packaging / dependency compatibility — not selected.** No dependency change. The eslint and ruff versions are unchanged.
