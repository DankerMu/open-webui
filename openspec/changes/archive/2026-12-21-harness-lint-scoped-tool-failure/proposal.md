# Proposal

## Why

(#1227): `count_violations` in `scripts/lint-scoped.sh` throws away the linter's exit code.

- **eslint branch** (`:86-88`). Output without the `Oops! Something went wrong` banner and without a `path:line:col:` line counts as 0 violations. That covers no output at all, an npm error from `npx --no-install` when eslint is missing, a killed process, and a Node fatal error.
- **ruff branch** (`:85`). It runs `uv run --quiet ruff check … 2>/dev/null | grep -c ':'`. If `uv` or ruff fails, stderr is discarded and the count is 0.

The issue reproduced this in a scratch clone. An `npx` shim that prints `npm error could not determine executable to run` and exits 1 made the gate print `all conform` while a fork-added file had two real eslint errors.

On `main` the same shim fails the gate, but for the wrong reason: the two crash-exempt files are reported as stale exemptions, and nothing names the files that eslint never checked. `make lint-scoped` is a `block` gate in `make check` and CI layer1.

## What Changes

- **eslint exit code.** `count_violations` keeps eslint's exit code.
  - Exit 0, or exit 1 with at least one parseable `path:line:col:` line, gives the count.
  - The Oops banner gives `crashed`, as today.
  - Anything else gives a distinct tool-failure marker carrying the exit code. That includes exit 1 with no parseable line, exit 2 without the banner, exit 127, a signal, and any other code.
- **ruff exit code.** `count_violations` keeps ruff's exit code under `uv run`.
  - Exit 0 with no finding line gives 0.
  - Exit 1 with at least one finding line gives the count.
  - Anything else gives the tool-failure marker. That includes ruff's exit 2, a `uv` error, exit 127, and exit 0 or 1 whose output contradicts the code.
  - stderr stays out of the count.
- **A tool failure is its own verdict, and it is never waived.**
  - Current version: `check_file` reports `<tool> did not run to completion on <path> (exit <n>) — check the toolchain`.
  - Baseline copy: it reports `<tool> did not run to completion on the baseline of <path> (exit <n>) — check the toolchain`.
  - Either way the violation comparison is skipped and the line limit still runs.
  - A path in `eslint_crash_exemptions` gets the same failure verdict. It is neither waived nor reported stale, because the gate cannot tell whether that file still crashes.
- **Guardrails.** `scripts/test-guardrails.sh` (section 9) gains shim cases: an `npx` that fails without the banner, and a `uv` that fails. They use a shim directory first on `PATH` for that one gate run. No test hook is added to `lint-scoped.sh`.
- **Docs.**
  - The `lint-scoped.sh` header.
  - The "Known blind spots" entry in `docs/agents/enforcement-notes.md`, if it needs a word on tool failure.
  - A new section in the decision record `docs/decisions/implemented/testing/2026-12-20-lint-scoped-eslint-crash.md`. This is the same decision widened from "a crash" to "a linter that did not finish", so per `docs/decisions/README.md` §2 the record is extended, not edited into a different decision.

## Capabilities

New: `harness-lint-scoped-tool-failure`. Modified: `harness-lint-scoped-eslint-crash`. Its stale-exemption condition narrows to "eslint ran to completion on both sides without crashing".

## Out of scope

- The crash exemption list and the eslint crash on `MessageInput.svelte` / `ConsecutiveDetailsGroup.svelte` (#1218).
- `scripts/check-fast.sh`, which runs `npx eslint` directly and already fails on a non-zero exit.
- A preflight `npx --no-install eslint --version`. It does not cover a run killed partway for one file under the parallel workers (issue, "Alternative").

## Impact

- Issue type: bugfix (gate fails open)
- Upstream suggested level: absent.
- Fixture level: expanded. The selected packs Public API / script entry, Concurrency and Legacy compatibility are expanded triggers, and the script is a `block` gate every PR's CI runs. `design.md` names the invariant, sibling surfaces and review focus.
- Blast radius: `scripts/lint-scoped.sh` (`count_violations`, `crash_verdict`, `check_file`), `scripts/test-guardrails.sh` section 9, one doc, one decision record. CI files are not changed. `agents-md-liveness.yml` runs `test-guardrails.sh` on PRs that touch `scripts/**`, so the shim cases must be deterministic on the ubuntu runner (GNU tools).
- Risk packs: Public API / CLI / script entry; Error handling / partial outputs; Legacy compatibility; Concurrency / ordering; Documentation. Reasons in `tasks.md`.
- Downstream consumers: `make lint-scoped`, `make check`, CI layer1, and `make test-guardrails` (CI and the weekly liveness run).
- Must preserve:
  - On the real tree, `make lint-scoped` exits 0 with exactly the two waived notes.
  - Every existing `lint-scoped` guardrail case passes: bounded ceilings, the complexity probe, crash cases (a) to (h), and the others in section 9.
  - Real violations, a real crash with the Oops banner, and a crash-exempt crashing file keep today's verdicts and messages.
  - The parallel workers and the scope-ordered output stay as they are.
- Evidence floor:
  - Red on `main`: the new guardrail cases fail.
  - Green: `make test-guardrails` passes.
  - `make lint-scoped` on the real tree gives exit 0 and two waived notes.
  - A manual `npx`-shim run on the real tree gives a non-zero exit with the failure message, no `all conform` and no `stale`.
  - CI layer1 `make lint-scoped` is green on the PR head. It is the only ubuntu run of the ruff branch.
  - `make doc-gate`, `make decisions-verify` and `make fmt-check` pass.
