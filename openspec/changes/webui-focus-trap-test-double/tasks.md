## 1. One focus-trap double

Facts found before the work (2026-12-13):

- **Five inline copies** of `vi.mock('focus-trap', …)` (positions and the body's checksum in `.run/queue/1142/copies.txt`):
  - `src/lib/components/layout/Sidebar/UserMenu.test.ts:16`;
  - `src/lib/components/workspace/AgentCenter.test.ts:28`;
  - `src/lib/components/workspace/Models/PublishBlockedDialog.test.ts:10`;
  - `src/lib/components/admin/Settings/OcuSkills.test.ts:25`;
  - `src/lib/components/workspace/Models/AgentPublishFlow.test.ts:17`.

  `grep -rln "vi.mock('focus-trap'" src test e2e` finds no other.

- **Who needs the trap.** `focus-trap` is imported by `src/lib/components/common/Modal.svelte` and `ConfirmDialog.svelte`, which create the trap while `show` is true.
- **Shared helpers.** They live under `test/` at the repository root (`KnowledgeDouble.svelte`, `PdfViewerDouble.svelte`, `ModelEditorDouble.svelte`, `ocu-workspace-fixtures.ts`), and tests load them by relative path. A `vi.mock` factory already loads a double this way: `AgentBindings.test.ts:10-13`.
- **No setup file.** There is none: the `test` block of `vite.config.ts` sets only `include` and `server.deps.inline`.
- **Gates.** `knip.json` covers `src/**` only, and `scripts/coverage-gate.sh` gates added files under `src/` that are not tests, so a helper under `test/` has neither a dead-code nor a coverage gate. `scripts/change-scope.sh` does not filter by path, so the new file is in the change scope: `make lint-scoped` holds it to zero eslint findings, `make anti-drift` scans it with jscpd, and `make fmt-check` covers it.
- **Not every dialog test needs the mock.** Three files mount a dialog only closed, and pass without a mock: `src/lib/components/chat/Settings/Account.test.ts`, `chat/Messages/ResponseMessage/ReplyFilesRow.test.ts` and `chat/ChatControls.test.ts`. They are left as they are.

- [ ] 1.1 Add `test/focus-trap-double.ts`. It exports `createFocusTrap`, which returns a trap whose `activate`, `deactivate`, `pause` and `unpause` return the trap. A comment above it says that the real trap throws in jsdom: tabbable sees no client rects, so nothing is focusable.
- [ ] 1.2 In each of the five files, replace the inline block and its comment with `vi.mock('focus-trap', () => import('<relative path>/test/focus-trap-double'));`. No other line of these files changes.
- [ ] 1.3 **Evidence.**
  - **No inline stub left**: `grep -rn "createFocusTrap" src --include='*.test.ts'` prints nothing and exits 1; log the exit code. Quote the glob: zsh aborts on an unquoted one, which would also print nothing.
  - **The mock is still needed**: with the `vi.mock` line removed from one file (`PublishBlockedDialog.test.ts`), that file fails with the trap's own error, `Your focus-trap must have at least one container with at least one tabbable node in it at all times` (`node_modules/focus-trap/dist/focus-trap.js:485`); grep the log for it. Log `.run/queue/1142/without-mock.log`, then restore the line.
  - **The five files pass with the double.**
- [ ] 1.4 `make test-frontend`, `make typecheck`, `make lint-scoped`, `make fmt-check` and `make anti-drift` pass.

## Risk packs

- Every pack: not selected. Test files and one test helper only; no production change.

Non-goals:

- whether `scripts/anti-drift.sh` should load `jscpd.json`, which is (#1145);
- `UserMenu.test.ts`'s `animate` stub;
- any change to `Modal.svelte` or `ConfirmDialog.svelte`, which is (#1141).
