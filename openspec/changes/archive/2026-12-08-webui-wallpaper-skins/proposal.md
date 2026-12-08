## Why

#732 (WebUI `main` 4811a9a): users want nine wallpaper styles ("skins") on top of light/dark, switchable at any time from the main screen. Today the only background is upstream's chat background (`src/lib/components/chat/Chat.svelte:4268-4286`): it covers the chat pane only, sits under an 85–90% white/gray gradient, and the shell (`src/routes/(app)/+layout.svelte:473`, `bg-white dark:bg-gray-900`) and sidebar (`src/lib/components/layout/Sidebar.svelte:1127-1129`, `bg-gray-50 dark:bg-gray-950`) are opaque, so a wallpaper cannot show behind the whole app.

Decisions settled with the requester (2026-11-05, recorded on #732):

1. Coverage: the whole app including the sidebar; sidebar, top bar and chat pane become translucent panels with backdrop blur; messages, the input box and modals keep a readable backing.
2. Mode: choosing a skin switches light/dark to the skin's suggested mode; the user may change light/dark afterwards.
3. Entry: a clickable palette button in the chat top bar opens "None" plus nine thumbnails; a click applies immediately.

Assets: the HD set the requester supplied on #732 (`themes_hd_9_images.zip`: nine 3840×2160 PNGs upscaled from 1672×941 natives, 5–11 MB each) plus `themes.json` from the first pack (name, suggested mode, overlay colour and opacity per skin).

## What Changes

- New skin catalogue and runtime (`src/lib/skins.ts`): the nine skins with a stable ASCII id, an English i18n name, suggested mode and overlay; `applySkin(id | null)` sets or removes `data-skin` on `<html>` and the CSS custom properties it needs; selecting a skin also applies its suggested mode.
- `applyTheme` and the select handler's store/`localStorage` writes move out of `src/lib/components/chat/Settings/General.svelte:128-196` into `src/lib/utils/theme.ts` (`applyTheme`, `setTheme`), which General and the skin picker both call (no copy). General's behavior is unchanged. This ships first as its own behaviour-neutral PR.
- New `SkinNavButton.svelte` in the chat top bar next to `WorkspaceNavButton` (`src/lib/components/chat/Navbar.svelte:234`): palette icon, popover with "None" + nine thumbnails and names, current choice marked, keyboard and screen-reader operable.
- Persistence: the choice is the user setting `skin` (saved with `updateUserSettings(token, { ui })`, as `SettingsModal.svelte:854-864` does), so it follows the user across reloads and devices; a per-user `localStorage` mirror lets the shell apply it before settings arrive, and settings win once loaded. Light/dark stays where upstream keeps it (`localStorage.theme`, per device). Leaving the signed-in app clears the skin.
- Styles: `html[data-skin]`-scoped rules in `src/app.css` paint the wallpaper with its overlay behind the whole app and turn the shell, sidebar (including its fade gradients) and top bar into translucent blurred panels; the message column, input and non-chat pages keep readable backings; side panels, modals and dropdowns stay opaque. Without `data-skin` no rule applies, so "None" is today's look.
- Hooks are existing ids/classes; only the shell `div` gets a new hook class. `Chat.svelte`, `MessageInput.svelte` and `Sidebar.svelte` are not edited.
- Assets: nine 2560×1440 WebP wallpapers and nine small WebP thumbnails under `static/skins/`, each file at most 480 KB (repo pre-commit cap is 500 KB, `.pre-commit-config.yaml:23-24`).
- i18n: the nine names are literal `$i18n.t()` calls in the picker (the parser does not scan arbitrary `.ts`), generated with `npm run i18n:parse`; zh-CN filled with the Chinese names from `themes.json`.
- Docs: AGENTS.md Verification Matrix row for the new Playwright spec; decision record (feature zone).

## Triage

```text
Issue type: feature
Fixture level: standard
Upstream suggested level: absent
Blast radius: every authenticated page's appearance; chat top bar; user settings payload
Selected risk packs: UI regression (upstream shell/sidebar/navbar minimal diff, None = unchanged); Accessibility (text contrast on every skin in both modes, keyboard/screen-reader picker); Performance (wallpaper weight, backdrop blur cost); Persistence / state (user setting + local mirror, unknown id)
Evidence floor: Vitest red-first for theme extraction, catalogue/apply/persist; Playwright per-skin screenshots in both modes plus `/` and `/workspace`, reload, second-context and sign-out checks, None computed styles equal to before; zero console errors
```

## Capabilities

### New Capabilities

- `webui-wallpaper-skins`

## Impact

WebUI `src/lib/utils/theme.ts` (+ test) and `General.svelte` (PR-A); `src/lib/skins.ts` (+ test), `src/lib/components/chat/SkinNavButton.svelte` (+ test), `src/lib/components/chat/Navbar.svelte` (one line), `src/routes/(app)/+layout.svelte` (hook class, apply/clear wiring), possibly `i18next-parser.config.ts`, `src/app.css`, `src/lib/stores/index.ts` (`Settings.skin`), `static/skins/`, `src/lib/i18n/locales/*` (generated, zh-CN filled), new `e2e/skins.e2e.ts`, AGENTS.md, decision record. `src/app.html` is not touched (it carries the uncommitted branding change). Deployment: the branded open-webui image is rebuilt.
