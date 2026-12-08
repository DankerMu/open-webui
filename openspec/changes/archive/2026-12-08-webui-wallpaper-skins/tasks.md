## 1. Fixture

- [x] 1.1 Proposal, design, tasks, spec.

## 2. Risk packs

- **UI regression**:
  - None matches no skin rule;
  - upstream files get one hook class or one-line wiring only, and `Chat.svelte`, `MessageInput.svelte` and `Sidebar.svelte` are not edited;
  - General's theme select behaves as before after the extraction (PR-A).
- **Accessibility**:
  - readable text on the sidebar, messages, input and non-chat pages for every skin in both modes;
  - the picker is keyboard operable and exposes skin names to screen readers.
- **Performance**:
  - only the selected wallpaper is downloaded;
  - each asset is ≤ 480 KB;
  - blur is limited to the panels named in design.
- **Persistence / state**:
  - `skin` user setting plus the per-user `localStorage` mirror;
  - an unknown id means None;
  - a failed save keeps the session choice and toasts;
  - leaving `(app)` clears `data-skin`.

## 3. Evidence

### PR-A

- a. Vitest for `src/lib/utils/theme.ts`, written before the extraction and green on the old General: system/dark/light/oled-dark/her produce the same `<html>` classes, gray variables, meta colour and `window.applyTheme` call. `setTheme` writes the store and `localStorage.theme`.
- b. `make test-frontend`, `make typecheck`, `make lint-scoped`, `make coverage-gate` (theme.ts), `make anti-drift`, and `make verify-ui` (the existing walk still passes).

### PR-B1 and PR-B2

c and d land with PR-B1, except the `app.css` and `SkinNavButton` cases and mutation d.5 (killed by the e2e check), which land with PR-B2 together with e.

- c. Vitest, red first:
  - **catalogue**: nine entries in the design's order; unique ids; mode `light|dark`; overlay colour plus alpha. Every id has `static/skins/<id>.webp` and `<id>-thumb.webp`, each ≤ 480 KB, and every name has a non-empty zh-CN translation.
  - **`applySkin`**: a known id sets `data-skin` and both properties; `null` and an unknown id remove them without logging.
  - **`selectSkin`**:
    - a dark skin calls `setTheme('dark')` and a light skin `setTheme('light')`; None does not call it;
    - `$settings.skin` and the `skin:<user.id>` mirror are written;
    - `updateUserSettings` is called with the whole `ui` object;
    - a thrown or `null` save returns `false`, a settings object returns `true`; the skin stays applied and `selectSkin` never toasts (landed in PR-B1 #734).
  - **layout wiring**: settings win over the mirror; an absent `skin` clears the mirror; unmount calls `applySkin(null)`. Test it through an exported helper if the layout itself is untestable.
  - **`app.css`**: every rule that references a skin hook or `--skin-*` is scoped under `html[data-skin]`.
  - **`SkinNavButton`**: renders None plus nine tiles with names; marks the current one `aria-pressed`; a click calls `selectSkin`; when it resolves `false`, `toast.error($i18n.t('Failed to update settings'))` is shown; Escape closes.
- d. Mutation proof:
  - skip the mode switch;
  - skip the save;
  - drop the unknown-id guard;
  - make `applySkin(null)` keep the attribute;
  - drop the `onDestroy` clear.
- e. Playwright `e2e/skins.e2e.ts` under `make verify-ui`:
  - **Setup**:
    - `test.describe.configure({ mode: 'serial' })`;
    - one test per skin;
    - `beforeAll` creates a dedicated admin user via `POST /api/v1/auths/add` (`auths.py:1100`) with the seed token (admin, so `/workspace` renders); every skin test, the second context and the sign-out check use that user; `afterAll` deletes it via `DELETE /api/v1/users/{id}` (`users.py:1043`). Specs running in parallel as the seed admin (`smoke.e2e.ts`, `reasoning-effort.e2e.ts`) never see a skin, and no reset is needed (a reset would replace the whole `ui` object, `models/users.py:730-732`);
    - a local helper posts a chat with one user and one assistant message to `/api/v1/chats/new` (pattern `e2e/ocu-fixtures.ts:204`, not imported because that helper needs `OCU_E2E_CONTEXT`), then opens `/c/{id}`. No model is needed.
  - **None**:
    - before any skin, record the computed `background-color`, `background-image` and `backdrop-filter` of `body`, `.skin-shell`, `#sidebar`, `#navbar-bg-gradient-to-b`, `#chat-container`, `#messages-container` and `#message-input-container`;
    - choose a skin, then None, and assert the values are equal and `<html>` has no `data-skin`.
  - **Each of the nine skins**:
    - open the palette button and click the tile;
    - assert `data-skin`, the suggested mode class on `<html>`, and a 200 response for the wallpaper request;
    - take three screenshots: the chat page in the suggested mode, the chat page after switching to the other mode, and `/` in the suggested mode;
    - one dark and one light skin also get a `/workspace` screenshot.
  - **Persistence**:
    - reload keeps the skin;
    - a second browser context logged in as the same user gets it, and its light/dark stays that context's own;
    - signing out leaves `/auth` without `data-skin`;
    - leaving `(app)` client-side clears it: share the fixture chat (`POST /api/v1/chats/{id}/share`), click an in-app link to `/s/{share_id}`, assert `<html>` has no `data-skin` (this is the check that kills mutation d.5).
  - **Errors**: zero console or page errors.
  - **Local note, not a spec requirement**: in this checkout 5173 is held by an unrelated process, so free it, or set `FRONTEND_PORT` and `BASE_URL` together and confirm `scripts/seed.sh` reaches the backend. CI runs `make verify-ui` as is.
- f. `make test-frontend`, `make typecheck`, `make lint-scoped`, `make coverage-gate` (new files), `make anti-drift`, `make doc-gate`, `make decisions-verify`.
- g. Orchestrator review:
  - check the screenshots for readability;
  - compare a None screenshot with one taken from `main`.

## 4. Implement

- [ ] 4.1 PR-A: extract `theme.ts` (#732).
- [ ] 4.2 PR-B1: assets, catalogue/runtime, layout wiring, Vitest (#732).
- [ ] 4.3 PR-B2: picker, styles, i18n, picker tests, `skins.e2e.ts`, AGENTS.md Verification Matrix row, decision record (#732).
- [ ] 4.4 Package: rebuild the branded open-webui image, upgrade the VPS, and have the requester check the nine skins in the browser.
