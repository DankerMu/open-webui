## 1. Confirm each pick in the reasoning-effort browser case (#1166)

Facts found before the work (2026-12-18):

- **`pick`** (`e2e/reasoning-effort.e2e.ts:83-87`) does three things: it clicks `trigger(page)`, which is `button[aria-label^="Thinking strength: "]` (`:81`); it clicks the `menuitemradio` named by the label; and it waits for the menu to be hidden. It never reads the trigger afterwards.
- **Where it is called**: five times, at `:171`, `:173`, `:196`, `:204` and `:247`, with the labels Off, High, Max, XHigh and High.
- **The trigger label** comes from the selector's `aria-label={$i18n.t('Thinking strength: {{label}}', { label })}` (`src/lib/components/chat/ReasoningEffortSelector.svelte:62`). The case already asserts it in this form at `:163` and `:185`.
- **Stale comment**: `:8` says "ocu-auth signs in once per worker". After (#1189) the browser owner signs in once per run, in the global setup `e2e/owner-sign-in.ts`.
- **Where it runs**: the file runs under the baseline `playwright.config.ts`, through `make verify-ui`, whose CI shards run it.
- **Local verification is impossible**:
  - a foreign listener holds port 5173, and the config's `webServer` uses `reuseExistingServer: true`;
  - the repeat entry point accepts OCU specs only (`scripts/verify-ui-ocu.py:127-128`).

  Owner decision (2026-12-18): CI only.

- [ ] 1.1 `pick` asserts `await expect(trigger(page)).toHaveAttribute('aria-label', \`Thinking strength: ${label}\`)`after the menu is hidden. Nothing else in the file changes, apart from the comment at`:8`, which is corrected to "once per run".

Verify with:

- `make lint-scoped`, `make fmt-check`, `make typecheck` (ceiling 7600);
- CI's `make verify-ui` shards, which hold the file's 7 cases. This check is CI only.

Review-only:

- **No red demonstration.** The race is not reproducible on demand, and the spec cannot run locally.
- **Not met: 20 repeated runs.** The issue's "20 repeated runs" acceptance item is not met. The PR states both points.

Estimated diff: about 3 lines.

Minimal mergeable slice: atomic.
