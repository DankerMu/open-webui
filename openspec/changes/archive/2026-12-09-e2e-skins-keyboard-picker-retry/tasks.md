## 1. Keyboard picker case

- [x] 1.1 In `e2e/skins.e2e.ts` "the picker works from the keyboard", move `Enter` on the Skin trigger and the menu-visible assertion (short timeout) into the `toPass()` attempt with the focus walk; each attempt first ensures the menu is closed (`Escape` + hidden) so a retry cannot toggle an open menu closed. No `click()` on the trigger or a tile.
- [x] 1.2 `make verify-ui` passes locally with `e2e/skins.e2e.ts` included; the CI shard running it passes on the PR.

## Risk packs

- Public API / CLI / script entry: not selected — no entry point changes.
- Config / project setup: not selected — no config.
- File IO / path safety / overwrite: not selected.
- Schema / columns / units / field names: not selected.
- Auth / permissions / secrets: not selected.
- Concurrency / shared state / ordering: not selected as a code risk; the flake itself is a focus-ordering race in the test, addressed by 1.1 and proven by 1.2.
- Resource limits / large input / discovery: not selected.
- Legacy compatibility / examples: not selected — the other skins cases are untouched.
- Error handling / rollback / partial outputs: not selected.
- Release / packaging / dependency compatibility: not selected.
- Documentation / migration notes: not selected — no doc names this case's steps.

Non-goal: a red run before the fix. The failure is a timing flake observed once in CI; it has no deterministic local reproduction, so the red-first evidence is the CI run cited in #1058.

Out of scope: the later `tabTo('Starfield')` step inside the open menu, unless the fix shows it has the same race. Evidence for 1.2 shows "the picker works from the keyboard" as passed, not skipped.
