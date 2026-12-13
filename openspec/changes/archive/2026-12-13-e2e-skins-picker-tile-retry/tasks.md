## 1. Keyboard picker case

Facts found before the work (2026-12-13):

- `e2e/skins.e2e.ts:320-340`: the `toPass()` block (`:324-331`) closes any open menu, focuses `#chat-context-menu-button`, `tabTo('Skin')`, presses `Enter` and checks the menu with a 2 s timeout. `:332` `tabTo('Starfield')` and `:333` `Enter` follow outside the block; `:334-335` assert the tile's `aria-pressed="true"` (default timeout); `:336` the applied skin; `:337-339` `Escape`, the menu hidden, no page error.
- `tabTo` (`:149-159`) presses Tab up to 12 times and throws `Tab never reached <name>`; the three recorded failures all throw it from `:332`.
- The file is serial (`:15`). No make target repeats a baseline spec (`verify-ui-ocu-repeat` accepts only the OCU specs, `scripts/verify-ui-ocu.py:126-127`).
- A tile's `Enter` sets the skin and keeps the menu open (`SkinNavButton.svelte:31-36`; the menu is portalled, `Dropdown.svelte:343-358`); only the trigger toggles, and `Escape` closes the menu without changing the skin (`Dropdown.svelte:292-296`). The case starts with a skin other than `starfield` (the earlier case leaves `minimal-terrain`; a run of this case alone starts with none).
- `--repeat-each` gives every repetition its own worker and serial group with its own `beforeAll` (Playwright's `repeatEachIndex` in the worker hash), so repetitions share no account, chat or page.

- [x] 1.1 **Before**: a one-time diagnostic loop on the file as it is on `main` (`4542d91025`), with this checkout's dev stack (`make dev-bg`, `make seed`, then `make dev-status` exit 0, so that Playwright does not reuse another server on 5173): `npx playwright test e2e/skins.e2e.ts --grep "the picker works from the keyboard" --repeat-each=30 --workers=7`. It is a measurement, not a gate: it is not a Verification Matrix row and evidences none. It runs Playwright directly because no make target repeats a baseline spec, and adding one lies outside this issue (a harness issue if wanted); the pull request says so. Only `Tab never reached`, or a failure of the menu or `aria-pressed` check, counts as the race; a `beforeAll` failure (for example a duplicate account e-mail from `Date.now()` at `:226`) or any other error is listed apart. The result is reported as N of 30 with the failure stacks; none is reported as "not reproduced in 30". The loop runs the case alone under 7 workers, not inside the full baseline run where it failed, so its rate may be lower; the pull request says so. Logs under `.run/queue/1121/`.
- [x] 1.2 In "the picker works from the keyboard", move `tabTo('Starfield')`, its `Enter` and a short-timeout (2 s) check that the menu's Starfield tile has `aria-pressed="true"` into the `toPass()` attempt, after the menu check. The comment above the block names the second walk as well. Before the block, `expect(await skinOf()).not.toBe('starfield')`, so the final assertions do not depend on the order of the cases. After the block, the assertions of `:334-339` stay: the tile pressed, the applied skin `starfield`, `Escape` closes the menu, no page error. No `click()` on the trigger or a tile; no other test changes.
- [x] 1.3 **After**: the same loop on the changed file passes 30 of 30; a failure that 1.1 lists apart (such as a `beforeAll` failure) is listed apart here too, and the loop runs again until it has 30 valid runs. Without a red **before**, it shows no regression, not the fix.
- [x] 1.4 `make verify-ui` passes locally with `e2e/skins.e2e.ts` included; the CI browser shards pass on the pull request. The evidence shows "the picker works from the keyboard" and the five later skins cases as passed, not skipped.

## Risk packs

- Concurrency / shared state / ordering: not selected as a code risk; the flake is a focus-ordering race in the test, addressed by 1.2 and measured by 1.1 and 1.3.
- Legacy compatibility / examples: not selected; the other skins cases are untouched.
- Every other pack: not selected; one test in one e2e file.

Non-goal: a deterministic red run. The race depends on when the composer takes the focus; 1.1 measures it, and a loop that never goes red is stated as such.
