## Context

Light/dark is upstream's: `localStorage.theme` (per device), `src/app.html` sets the `<html>` class on load, `General.svelte:128-190` `applyTheme` switches classes, the gray palette variables and `meta[name=theme-color]`; `themeChangeHandler` (`:192-196`) adds `theme.set` + `localStorage.setItem`. `src/routes/+layout.svelte:941-960` holds an upstream copy for the desktop `theme:update` event (present in upstream `2a960a5`). User settings (`$settings`, the `ui` object, backend `extra='allow'`, no backend change) are set in `src/routes/(app)/+layout.svelte:96` and saved whole with `updateUserSettings(localStorage.token, { ui: $settings })` (`SettingsModal.svelte:854-864`).

## Goals / Non-Goals

- Goals: nine skins plus None, switchable from the chat top bar; whole-app wallpaper with readable panels; suggested mode applied on selection; choice follows the user.
- Non-goals: admin-defined or user-uploaded skins; per-chat skins; changing upstream's chat background feature; removing the `+layout.svelte:941-960` duplicate (upstream code this change does not need; named in the decision record).

## Delivery

Three PRs, each "Part of #732" and each under the 400-line diff limit:

- PR-A: extract the theme function (behaviour-neutral) with its own test.
- PR-B1: assets, catalogue/runtime (`skins.ts`), layout wiring, Vitest. Without styles a selected skin only sets `data-skin`, so nothing changes visibly.
- PR-B2: picker, `app.css` rules, `skins.e2e.ts`, AGENTS.md row, decision record.

## Decisions

### Shared theme module (PR-A)

`src/lib/utils/theme.ts` (+ `theme.test.ts`) owns `themes`, `applyTheme(theme)` (the `window.applyTheme` hook, oled gray variables, `her` → light, meta colour, exactly as `General.svelte:128-190` today) and `setTheme(theme)` = `theme.set` + `localStorage.theme` + `applyTheme`. General calls `setTheme` from its select handler and keeps nothing of its own; it still re-reads `localStorage.theme` on mount (`:114`). Precedent for a DOM-touching util called from components: `src/lib/utils/text-scale.ts`.

### Catalogue

| id                | i18n name (en → zh-CN)     | mode  | overlay          |
| ----------------- | -------------------------- | ----- | ---------------- |
| `olive-ops`       | Olive Ops → 军绿作战       | dark  | `#101d13` / 0.18 |
| `snow-plateau`    | Snow Plateau → 雪域高原    | light | `#ffffff` / 0.18 |
| `golden-peaks`    | Golden Peaks → 日照金山    | dark  | `#101c30` / 0.24 |
| `cloud-watch`     | Cloud Watch → 云观天象     | light | `#f8fbff` / 0.20 |
| `river-hydrology` | River Hydrology → 江河水文 | light | `#f8fbff` / 0.22 |
| `terrain-grid`    | Terrain Grid → 山川经纬    | dark  | `#061623` / 0.22 |
| `glacier-lake`    | Glacier Lake → 冰川冰湖    | light | `#f8fbff` / 0.22 |
| `starfield`       | Starfield → 星空观测       | dark  | `#071322` / 0.20 |
| `minimal-terrain` | Minimal Terrain → 简约地形 | light | `#ffffff` / 0.12 |

Order is the requester's 01–09. Ids are stable identifiers stored in user settings; renaming one is a breaking change.

i18n: `i18next-parser.config.ts` scans `src/**/*.{js,svelte}` plus two listed `.ts` files, with `keepRemoved: false`, and its ts lexer extracts only `t(...)`/`translate(...)` calls. The nine names therefore appear as literal `$i18n.t('Olive Ops')` calls in `SkinNavButton.svelte` (a name map keyed by id); `skins.ts` carries ids, not display strings, and the parser config is unchanged. `npm run i18n:parse` generates the keys and zh-CN gets the Chinese names; a Vitest case asserts every catalogue name has a non-empty zh-CN entry.

### Apply and select

- `applySkin(id | null)` (guards `typeof document`, like `text-scale.ts`):
  - a known id sets `document.documentElement.dataset.skin = id` plus `--skin-image` (`url(/skins/<id>.webp)`, built from the id in `skins.ts`; `app.css` holds no per-skin URL) and `--skin-overlay`;
  - `null` or an unknown id removes `data-skin` and both properties. An unknown id is a skin removed in a later release: the user sees None and nothing throws or logs.
- `selectSkin(id | null)`:
  1. calls `applySkin`;
  2. for a skin, calls `setTheme(skin.mode)`. From `system`, `oled-dark` or `her` the theme becomes an explicit `light`/`dark`, and choosing None never restores it. None does not touch light/dark;
  3. writes `$settings.skin` into the store and saves `updateUserSettings(token, { ui: get(settings) })`, the pattern the other settings writers use: same-tab safe, cross-device last-write-wins as upstream;
  4. writes the mirror.
- A failed save keeps the applied skin for this session. `selectSkin` returns `false` when `updateUserSettings` throws or resolves to `null` (network failure, non-JSON response) and never toasts; the picker shows `$i18n.t('Failed to update settings')` (existing key) on `false`.

### Where it is applied

- Mirror key `skin:<user.id>`, so another user in the same browser never inherits it.
- `(app)/+layout.svelte`:
  - applies the mirror as soon as `$user` is known;
  - calls `applySkin($settings.skin)` once settings load (`:96`); settings always win, and an absent `skin` means None and removes the mirror;
  - keeps the mirror if the settings load fails;
  - calls `applySkin(null)` in `onDestroy` (add `onDestroy` to the `:3` import). The layout is destroyed when client-side navigation leaves the `(app)` route group: `gotoAuth` (`:222`, triggered at `:441` after session expiry) and in-app links to `/s/{id}` (`ChatList.svelte:154`, `ChatsModal.svelte:293`). The sign-out buttons (`UserMenu.svelte:577-580`, `UpdatePassword.svelte:29-35`, `AccountPending.svelte:73`) replace the document via `location.href`, and the new document has no `data-skin`. So `/auth`, `/s/*` and `/watch` never show a skin, and no logout path is edited.
- `src/app.html` is not changed (it carries an uncommitted branding change in this checkout). On a hard reload the page shows None until the layout mounts and applies the mirror. Accepted.

### Painting

- Hooks: existing ids/classes, adding a hook class only where none exists (the shell `div` at `(app)/+layout.svelte:473` gets `skin-shell`). `Chat.svelte`, `MessageInput.svelte` and `Sidebar.svelte` are not edited. Existing hooks:
  - `#sidebar` (Sidebar.svelte:1120, includes the mobile drawer; :942 is the collapsed rail);
  - `.sidebar-bg-gradient-to-b` / `.sidebar-bg-gradient-to-t` (:1196, :1705);
  - `#navbar-bg-gradient-to-b` (Navbar.svelte:89);
  - `#chat-container` (Chat.svelte:174);
  - `#messages-container` (Chat.svelte:4387, the message column);
  - `#message-input-container` (MessageInput.svelte:1858);
  - `#main-content` (layout:536, `display: contents`, so its children are selected).
- Rules live unlayered in `src/app.css` under `html[data-skin]`, which beats Tailwind's layered utilities and the body background at `app.css:750-757`:
  - the body draws `linear-gradient(overlay, overlay), var(--skin-image)` `center / cover` fixed;
  - the shell is transparent;
  - `#sidebar` and the top bar get a translucent panel in the current mode with `backdrop-filter: blur(...)`, and the mobile drawer a near-opaque one;
  - the sidebar and navbar gradients fade from the panel colour instead of solid gray;
  - `#messages-container` and `#message-input-container` get a stronger translucent backing so text contrast holds over any image.
- Non-chat routes (`/workspace`, `/admin`, `/notes`, `/channels`, `/home`, `/playground`, …) keep a readable backing: `html[data-skin] #main-content > :not(#chat-container)` gets the same strong backing as the message column. The picker exists only in the chat Navbar; other routes show the skin without a picker.
- Stay opaque (no rule touches them): ChatControls / OCU workspace panel / Office editor (ChatControls.svelte:346, 481, 487), modals, dropdowns, toasts.
- Upstream's chat background (folder or user `backgroundImageUrl`) still draws above the skin when set. Its layers are absolutely positioned against `.app`, so it covers the whole app and shows through the translucent sidebar and top bar: an explicit per-user or per-folder choice takes precedence over the global skin app-wide.
- Without `backdrop-filter` support the panels keep their translucent colour without blur (still readable).
- Exact alpha and blur values are tuned against the screenshots; the readability requirement is the gate, not the numbers.

### Picker

- `SkinNavButton.svelte` sits next to `WorkspaceNavButton` in `Navbar.svelte`: a palette icon button with tooltip and aria-label "Skin".
- It opens a popover (the dropdown component the navbar already uses, not a new one) with a grid of None plus nine thumbnail tiles, each a button with the skin name and `aria-pressed` on the current one.
- Escape and an outside click close it. Selecting applies immediately and leaves the popover open for comparison.
- It shows wherever the chat Navbar renders, including the new-chat page `/` and mobile.

### Assets

- `static/skins/<id>.webp` is 2560×1440 and `static/skins/<id>-thumb.webp` about 320×180, encoded from the HD PNGs with `cwebp`.
- Quality is set per file so each file is ≤ 480 KB. A probe at q78 gave 73–483 KB.
- They are served by `SPAStaticFiles` in production (`main.py:3039`), unaffected by the `STATIC_DIR` wipe. The URL reaches CSS only through `--skin-image`.
- Only the selected wallpaper is fetched; thumbnails load when the popover opens.

## Risks / Trade-offs

- Readability over busy images (river, glacier, camouflage): mitigated by the per-surface backing and verified per skin in both modes.
- `backdrop-filter` cost on low-end machines: limited to sidebar, top bar and input, with no animation.
- Repo weight: about 2.5 MB of WebP added once.
- A hard reload shows None until the layout mounts, because `app.html` is unchanged.
