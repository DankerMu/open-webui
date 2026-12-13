## Why

Issue #1121: the Playwright case "the picker works from the keyboard" (`e2e/skins.e2e.ts:320-340`) failed three times in local `make verify-ui` runs (2026-12-11 twice, 2026-12-12 once), each time with `Error: Tab never reached Starfield` at `tabTo` (`:158`) called from `:332`. #1058 put the walk to the Skin trigger, `Enter` and the menu check inside one `toPass()` attempt; the walk to the Starfield tile and its `Enter` (`:332-333`) stayed outside it. The chat composer autofocuses after load and can take the focus during that second walk too. The file runs serially, so one failure skips its five later cases and the OCU run, and a whole verification run is lost.

## What Changes

- In that one test, the converging attempt runs from a closed menu through the tile: focus the context-menu button, `tabTo('Skin')`, `Enter`, the menu is visible (short timeout), `tabTo('Starfield')`, `Enter`, and the Starfield tile in the menu has `aria-pressed="true"` (short timeout). The whole attempt sits inside the existing `toPass()`.
- An attempt still starts by closing any open menu (`Escape`, menu hidden), so a retried `Enter` cannot toggle an open menu closed.
- After the attempt, the test asserts as before: the tile's `aria-pressed`, the applied skin `starfield`, `Escape` closes the menu, no page error. The picker is still driven only from the keyboard. No production code changes.

## Triage

```text
Issue type: test
Fixture level: none
Upstream suggested level: absent (issue is S, one test in one file)
Blast radius: one e2e case in e2e/skins.e2e.ts; no runtime behavior
Selected risk packs: none (test-only; see tasks.md)
Evidence floor: a repeat loop of the case before and after the change, and `make verify-ui` with e2e/skins.e2e.ts included, locally and on the CI browser shards
```

`design.md` is omitted at fixture level `none`.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `e2e-skins-keyboard-picker`: the keyboard-picker case converges through the tile choice, not only through the menu opening.

## Impact

`e2e/skins.e2e.ts` only.
