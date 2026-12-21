# Proposal

## Why

(#1218): `scripts/lint-scoped.sh` turns an eslint crash into the violation count `999999` (`count_violations`, `:69-70`).

- For a fork-added file that fails, because the count must be 0 (`:90`).
- For a file the fork modified, the upstream baseline copy is linted too (`:97`). If that also crashes, the check is `999999 -gt 999999`, which is false (`:100`). The file passes with no eslint check at all, the complexity rule included.

Today `src/lib/components/chat/MessageInput.svelte` and `src/lib/components/chat/Messages/Markdown/ConsecutiveDetailsGroup.svelte` crash on `@typescript-eslint/no-unused-vars` (`TypeError: Cannot read properties of undefined (reading 'type')`). Both are in scope, and both pass unlinted while `make lint-scoped` says "all conform". The hole is an L3 block gate that silently checks nothing for those files.

## What Changes

- **A crash is its own verdict.**
  - `count_violations` reports a crash as a distinct marker, not a number.
  - `check_file` takes the crash branch before any numeric comparison.
  - The `eslint crashed on … do not skip` banner at `lint-scoped.sh:70` is removed; `check_file` alone gives the verdict.
- **Either side crashing needs an exemption** (owner decision, 2026-12-20: register exemptions). If eslint crashes on a scoped file's current version, or on its baseline copy, the file fails unless its path is listed in `size_limits.eslint_crash_exemptions`.
  - The message for the current version is `eslint crashed on <path> — add a documented eslint_crash_exemptions entry or fix the crash`.
  - The message for the baseline copy is `eslint crashed on the baseline of <path> — …`.
  - A listed path gets no violation verdict; in particular, a current version that lints while the baseline crashes has no ratchet. A note line says the eslint check was waived, and the line ratchet still runs.
- **Stale and dangling entries fail.**
  - An entry whose file lints on both sides fails with `stale eslint crash exemption for <path>`.
  - An entry that matches no scoped eslint file fails with `eslint crash exemption for <path> matches no scoped eslint file`. That covers a file deleted or reverted to upstream, a non-eslint suffix, or a path under an `exemptions` prefix. The parent process checks this after the worker read-back loop.
- **The exemption list.**
  - `size_limits.eslint_crash_exemptions` holds `path`, `reason` and `exit_condition` per entry. It sits after `max_pr_diff_lines`, at the end of `size_limits`, so it stays outside the `bounded_overrides … max_complexity` span that the guardrail fixture rewrites.
  - It is parsed by extending the existing node/yaml heredoc (`lint-scoped.sh:17-44`), which validates and emits both lists with the shared `nonemptyText`/`scopedPath` checks. A malformed entry exits 2 with `lint-scoped: …`.
  - The two current files are listed. The reason names the upstream `@typescript-eslint/no-unused-vars` crash on Svelte `$:` declarations. The exit condition is "remove when eslint no longer crashes on either the file or its upstream baseline".
- **Output order.** Note lines (waived) are written to a per-index file that does not set `.fail`, and printed in scope order with the verdicts. The new data and functions are exported to the `xargs` workers.
- **Guardrails.** `scripts/test-guardrails.sh` gains cases in the lint-scoped fixture (section 9).
- **Docs.**
  - The headers of `lint-scoped.sh` (`:7-8`) and the `constraints.yaml` comment (`:102-103`).
  - `docs/agents/enforcement-baseline.md`, and a crash entry under "Known blind spots" in `docs/agents/enforcement-notes.md`.
  - A decision record in the same PR.

## Capabilities

New: `harness-lint-scoped-eslint-crash`.

## Out of scope

- The repo-wide eslint crash on `AskUserCard.svelte` (`baseline.counts.eslint_repo_wide`).
- Ruff handling.
- Fixing the crash in the two files, or upgrading the eslint plugin.
- `make check-fast`, which runs `npx eslint` directly and already fails on a crash.

## Impact

- Issue type: bug (gate hole)
- Fixture level: standard (two reviewer seats): it changes a block gate that every PR's CI runs.
- Blast radius: `scripts/lint-scoped.sh`, `constraints.yaml`, `scripts/test-guardrails.sh`, two docs, one decision record. CI files are not changed. `agents-md-liveness.yml` runs `test-guardrails.sh` on PRs touching `scripts/**` or `constraints.yaml`, so the fixture must be deterministic on the ubuntu runner.
- Risk packs: compatibility (every currently passing file still passes), configuration (strict parsing of the new list), documentation.
- Must preserve: every other verdict and message of `lint-scoped` (the `:70` banner is intentionally replaced), the bounded line ceilings, the exemptions list, the parallel workers and the output order.
- Evidence floor: `make lint-scoped` on the real tree exits 0 and names the two waived files; the guardrail cases below reject and accept as specified; `make test-guardrails` passes; `make doc-gate`.
