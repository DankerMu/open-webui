# Enforcement notes

Detail for [AGENTS.md § Code Canonicality](../../AGENTS.md#code-canonicality) and [AGENTS.md § Enforcement Index](../../AGENTS.md#enforcement-index). The rules stay in `AGENTS.md`; this page holds the per-rule tool list and the limits of the gates.

## Code Canonicality enforcement

- Forbidden suffixes: `.git-hooks/check-naming.sh` (pre-commit hook) + `.claude/hooks/pre-write-naming/pre-write-naming.sh` (Claude Code write time)
- Duplicate code: `jscpd` via `make anti-drift`, flags in `scripts/anti-drift.sh`, threshold from `constraints.yaml` `anti_drift.duplicate_code_threshold_percent` — scoped to the fork's change list; test files count
- Dead code: `vulture` (Python) + `knip` (`knip.json`) via `make anti-drift`, scoped
- Commented-out code: review-only — no lint rule wired (ruff ERA not enabled to keep the upstream diff minimal)
- Scratchpad dirs: `.git-hooks/check-naming.sh` (pre-commit hook)
- Conventional commits: `.git-hooks/commit-msg` (pre-commit `commit-msg` stage)

Every entry above points at a tool that actually runs. If a tool is not wired, the entry says `review-only`.

## Known blind spots (handed to review)

- Coverage gate proves lines ran, not that assertions are meaningful; per-file ratchet on modified upstream files accepts pre-existing violations — "no worse" is not "clean".
- `make lint-scoped` does not lint the two files in `size_limits.eslint_crash_exemptions`, `src/lib/components/chat/MessageInput.svelte` and `src/lib/components/chat/Messages/Markdown/ConsecutiveDetailsGroup.svelte`: eslint crashes on both sides of each, so neither the violation ratchet nor the complexity rule runs on them, and only their line limit is enforced. Review owns their lint until eslint no longer crashes on the file or its upstream baseline, when the gate fails the entry as stale ([decision](../decisions/implemented/testing/2026-12-20-lint-scoped-eslint-crash.md)).
- Under `-f unix`, a linter that exits 0 with no output looks the same as a clean file to `make lint-scoped` ([decision](../decisions/implemented/testing/2026-12-20-lint-scoped-eslint-crash.md)).
- Scoped jscpd compares fork-changed files with each other only; duplication between new code and untouched upstream code is invisible — reviewer greps before accepting a new helper.
- doc-gate checks target and file existence, not that a documented command does what the prose says. CI and the local `make check` overlap but are not identical: only CI runs the runtime layer on a clean Ubuntu runner.
- No gate checks the `LICENSE covers` markers of the inherited interface. A change that removes or alters the marked identifier (the name, a logo) or its comment is reported to the owner before merge ([decision](../decisions/implemented/process/2026-12-11-agent-list-community-surfaces-removed.md)); other text of a marked line may change with the marker named in the pull request ([rule](../decisions/implemented/architecture/2026-12-11-agent-center-in-place.md)). The reviewer greps the diff for the marker.
