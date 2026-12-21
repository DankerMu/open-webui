# Tasks

## 1. Guardrail cases first (red on `main`)

- [x] 1.1 Set up the crash sample in section 9's lint-scoped fixture of `scripts/test-guardrails.sh`.
  - Use a real reproducer. The analysis points at `svelte-eslint-parser`'s `ComputedVariable` def for `$:` declarations, which `no-unused-vars` cannot type; a candidate is `<script lang="ts">\n$: unusedComputed = 1;\n</script>`.
  - Add a probe, modelled on the complexity probe at `:240-248`. It runs eslint directly on the sample, requires `Oops! Something went wrong` in the output, and fails the guardrail with a clear message otherwise, so a plugin upgrade cannot turn the cases into phantom enforcement.
  - Only if no real reproducer works within one cycle: give the fixture a real `node_modules` directory and a real `.bin` directory. Symlink each entry except `.bin/eslint`, including `.bin/prettier`, which `:203` calls. Make `.bin/eslint` a stub that prints `Oops! Something went wrong` for files with a marker and delegates otherwise. Add no test hook to `lint-scoped.sh`.
  - The fixture's template must start with an empty `eslint_crash_exemptions`, because it copies the real `constraints.yaml`.
  - Add a helper that writes that list from `$size_template` with the yaml library. `override_variant` rewrites only `bounded_overrides`.
- [x] 1.2 Add the cases. Crash files for the modified-file cases are committed in the fixture's freeze commit (`:177-180`), so they have status `M`.
  - **(a) Modified file, both sides crash, no entry.** Rejected with a reason found only in the new report, `eslint_crash_exemptions entry`.
  - **(b) Same, with an entry.** Accepted, and the output contains the waived note.
  - **(c) Stale entry.** The file's current version and baseline both lint. Rejected with `stale eslint crash exemption`.
  - **(d) Fork-added crashing file without an entry.** Rejected with `eslint crashed on <path> — add a documented`.
  - **(e) Malformed entry** (missing `reason` or `exit_condition`). Exit status exactly 2 with `lint-scoped:` in the output. Assert the status itself, because `expect_reject` accepts any non-zero.
  - **(f) Baseline-only crash.** The baseline crashes and the current version lints, with no entry. Rejected with `eslint crashed on the baseline of`.
  - **(g) Exempted crash over its line limit.** Still rejected with the line message.
  - **(h) Dangling entry.** It matches no scoped eslint file. Rejected with `matches no scoped eslint file`.
- [x] 1.3 Run `make test-guardrails` on the unchanged `lint-scoped.sh`. At least (a), (c), (e), (f) and (h) fail. Save the run as `.run/queue/1218/red.log`.

## 2. Gate

- [x] 2.1 `count_violations`: on a crash, print a distinct marker such as `crashed` instead of `999999`, and drop the `:70` banner.
- [x] 2.2 Extend the existing heredoc (`:17-44`) to validate and emit `eslint_crash_exemptions` beside `bounded_overrides`, with the shared validators, a duplicate check, and exit 2 with `lint-scoped: …`. Do not add a second parser. Put the list in `constraints.yaml` after `max_pr_diff_lines`.
- [x] 2.3 In `check_file`, for eslint files, branch on the crash marker right after `cur_v` (`:85`) and `base_v` (`:97`) are computed, before any `-gt`:
  - Either side crashed and the path is not listed: report the matching message from the proposal.
  - Either side crashed and the path is listed: no violation verdict. Write the waived note to `$out.note` (not via `report`, which sets `.fail`). The line ratchet still runs.
  - Neither side crashed and the path is listed: report `stale eslint crash exemption for <path> (remove the constraints.yaml entry)`.
  - Otherwise: unchanged.
  - Export the new list and any new function to the workers (`:125-126`). Print `$out.note` in the scope-ordered read-back loop (`:132-138`).
- [x] 2.4 After the read-back loop, the parent fails each listed path that was not queued as an eslint file, with the dangling message.
- [x] 2.5 Add the two current files to the list, with the proposal's reason and exit condition.
- [x] 2.6 Green:
  - `make test-guardrails` passes all cases (`green.log`).
  - `make lint-scoped` on the real tree exits 0 and prints exactly two waived notes (`lint-scoped.log`). If any other scoped file crashes, stop and report it.

## 3. Docs and verification

- [x] 3.1 Update the `lint-scoped.sh` header (`:7-8`), the `constraints.yaml` comment (`:102-103`), the `docs/agents/enforcement-baseline.md` row (near `:15`), and a "Known blind spots" entry in `docs/agents/enforcement-notes.md`. Together they name the two exempted files and their exit condition.
- [x] 3.2 Add the decision record `docs/decisions/implemented/testing/2026-12-20-lint-scoped-eslint-crash.md`. It records the crash verdict, why either side needs an exemption, the stale and dangling checks, and the rejected alternatives: skipping the ratchet with a warning, holding the file to 0, a plugin upgrade, a rule override.
- [x] 3.3 Run `make doc-gate`, `make decisions-verify`, `make fmt-check` and `make anti-drift`. `git diff --stat -- .github` is empty.

## Risk packs

- Compatibility: on the current tree only the two crashing files change verdict, to "waived", and all others are unchanged (2.5).
- Configuration: strict parsing of the new list (1.2 e, 2.2); stale and dangling entries (1.2 c, h; 2.3, 2.4).
- Documentation: 3.1, 3.2.
