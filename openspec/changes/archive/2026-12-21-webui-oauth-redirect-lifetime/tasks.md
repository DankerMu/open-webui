# Tasks

## 1. Red first

- [x] 1.1 In `e2e/reasoning-effort.e2e.ts`, next to the #1228 cases, add case (j). It reuses `stubOAuthStart`, `freshLoadHeld` and `redirectFlag`; do not copy them.
  - Setup: `const starts = await stubOAuthStart(page)`, then `freshLoadHeld(page, '/?models=fixture-oauth')`.
  - Navigate away in-app only. A full page load (`page.goto`) discards the pending `setDefaults` continuation, so the case could not go red.
    - Open the `User menu` button (`src/lib/components/layout/Sidebar.svelte:1081`).
    - Click `a[href="/admin"]` "Admin Panel" (`Sidebar/UserMenu.svelte:528-539`). It is shown for the seeded admin (`scripts/seed.sh:3`).
    - `/admin` redirects to `/admin/users` on mount.
  - Wait until the URL matches `/admin/users` and `/` is destroyed, for example `#chat-input` hidden or the admin Users view visible. Then call `functions.release()` and wait for the `/api/v1/functions/` response, as the sibling case does (`:533-539`).
  - Wait 1 s, then assert all of these:
    - `starts` is empty;
    - the URL still matches `/admin/users`;
    - `sessionStorage.oauthRedirectInProgressToolId` is not set;
    - there is no console error (the `afterEach` checks this).
  - A variant with a first send held before leaving is optional. If you add it, assert the same.
- [x] 1.2 Run (j) on `main` and save the run as `.run/queue/1234/e2e-red.log`. It must fail on `starts` (one OAuth start) and the redirect flag. The 204 stub keeps the page in place, so the URL check does not catch it. If it passes on `main`, or fails on a console error instead, stop and report what you observed instead of continuing.

## 2. Fix

- [x] 2.1 `Chat.svelte`: add a `destroyed` flag, set in the existing unmount cleanup, and return from `continueOAuthRedirect` when it is set, next to the `chatIdProp` check. `Chat.svelte` must stay ≤ 4673 lines.
- [x] 2.2 Green:
  - (j) (`e2e-green.log`);
  - (j) with `--repeat-each=5` (`e2e-repeat.log`);
  - the whole `reasoning-effort.e2e.ts` (`e2e-file.log`), with the #1228 cases (h) and (i) included.

## 3. Verification

- [x] 3.1 Run `make test-frontend`, `make typecheck` (the ceiling is 7588 and must not rise), `make lint-scoped`, `make fmt-check`, and `make verify-ui SHARD=i/3` for the shard that holds `reasoning-effort.e2e.ts` after (j) is added (find it with `npx playwright test --list --shard=i/3`), saving the logs under `.run/queue/1234/`. Run `make dev-stop` at the end. Do not write files under `docs/` while a browser run is in progress, because Vite reloads the page.
- [x] 3.2 Add a decision-record bullet to `docs/decisions/implemented/bug-fix/2026-12-21-first-send-setup-gate.md`, under the OAuth bullet: a destroyed `/` Chat never starts the redirect (#1234). Then run `make doc-gate` and `make decisions-verify`.

## Risk packs

- **Error handling / rollback / partial outputs.** Selected: a stale async continuation (`setDefaults` resuming after destroy) must not have an outside effect. Covered by 1.1 (j) and 2.1.
- **Legacy compatibility / examples.** Selected: the intended live redirect and its deferral must stay. Covered by 2.2, the whole file including the #1228 cases (h) and (i).
- **Concurrency / shared state / ordering.** Not selected: the guard is a per-instance boolean. No shared state or cross-epoch order changes.
- **Auth / permissions / secrets.** Not selected: the OAuth flow itself is unchanged; only the moment it is started is restricted.
- **Public API / CLI / script entry.** Not selected: no route or signature.
- **Config / project setup.** Not selected.
- **File IO / path safety / overwrite.** Not selected.
- **Schema / columns / units / field names.** Not selected.
- **Resource limits / large input / discovery.** Not selected.
- **Release / packaging / dependency compatibility.** Not selected.
- **Documentation / migration notes.** Selected (light): the decision-record bullet in 3.2.
