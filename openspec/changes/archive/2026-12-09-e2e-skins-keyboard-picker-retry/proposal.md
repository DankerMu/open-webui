## Why

Issue #1058: the Playwright case "the picker works from the keyboard" (`e2e/skins.e2e.ts:320-337`) failed once in CI (run 48318526835, shard 2) and passed on a rerun of the same head. Its `toPass()` retry covers only the focus walk; `Enter` and the menu assertion run after it, so a late refocus of the chat composer between the walk and `Enter` sends the key to the composer and the menu never opens. One flake turns the required `All checks passed` check red on unrelated PRs.

## What Changes

- In that one test, one converging attempt is: start from a closed menu, focus the context-menu button, `tabTo('Skin')`, press `Enter`, assert the `menu` is visible with a short timeout. The whole attempt sits inside `toPass()`.
- An attempt that finds the menu already open closes it first (`Escape`, menu hidden), so a retried `Enter` cannot toggle an open menu closed.
- The test still drives the picker only from the keyboard. No production code changes.

## Triage

```text
Issue type: test
Fixture level: none
Upstream suggested level: absent (issue is S, one test in one file)
Blast radius: one e2e case in e2e/skins.e2e.ts; no runtime behavior
Selected risk packs: none (test-only; see tasks.md)
Evidence floor: `make verify-ui` with e2e/skins.e2e.ts included passes locally; the CI browser shard running it passes on the PR
```

`design.md` is omitted at fixture level `none`.

## Capabilities

### New Capabilities

- `e2e-skins-keyboard-picker`: the keyboard-picker browser case converges from the focus walk through the menu opening.

### Modified Capabilities

None.

## Impact

`e2e/skins.e2e.ts` only.
