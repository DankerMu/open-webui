---
id: 2026-12-22-vite-dev-watch-scope
title: Limit the Vite dev watcher to app source
kind: testing
status: implemented
date: 2026-12-22
supersedes: none
references: issue-1247, issue-1229, 2026-10-12-isolated-browser-optimizer-cache
---

# Limit the Vite dev watcher to app source

## Problem

A Vite dev server from this checkout watched the whole repository. Vite ignores only `.git`, `node_modules`, `test-results` and its cache directory. A write to any other watched file could reload every connected page. A reload in the middle of a browser test drops client state, and the failure looks like an application bug (#1229).

Two sources caused the reloads. Tailwind's source scan makes every tracked text file a dependency of `src/tailwind.css`, so a change to `docs/`, `openspec/`, `e2e/`, `backend/` or `AGENTS.md` logged `page reload`. Under `.run/`, a written `.html` file or `tsconfig.json` reloaded the page too. The isolated-cache decision says it does not fix this watcher behavior.

## Decision

`vite.config.ts` sets `server.watch.ignored` to one matcher function. Under the repository root, a path is watched only if it is one of these, inside one of these, or an ancestor directory of one of these:

- `src/` and `static/`;
- SvelteKit's outDir: `OCU_UI_SVELTEKIT_OUT_DIR` in the isolated harness, `.svelte-kit` otherwise;
- `vite.config.ts`, `svelte.config.js`, `tailwind.config.js`, `postcss.config.js`, `tsconfig.json`;
- root dotenv files (`.env`, `.env.*`).

Every other path under the root is ignored. Paths outside the root are left to Vite. The matcher compares whole path segments, so `src-other/` and `vite.config.ts.timestamp-1.mjs` are ignored. Ancestors stay watched so that chokidar still reaches an outDir under `.run/`. The matcher is not set under Vitest, so Vitest's watch mode still sees `e2e/` and `scripts/` tests. A build does not read `server.watch`.

`scripts/vite-watch-scope.test.js` starts a real `vite dev` from this config. It writes outside app source and checks the server log: only the control, `src/tailwind.css`, logs an update. It also loads the config in-process and checks the matcher for the harness, default and Vitest cases.

## Alternatives considered

- **Ignore `.run/`, `docs/` and `openspec/`** — `backend/`, `scripts/`, `e2e/` and root files such as `AGENTS.md` would still reload pages. A list of ignored directories also fails open: a new top-level directory is watched until someone adds it.
- **Narrow Tailwind's source detection** — changes which files Tailwind scans and can change the generated CSS. It also leaves the `.html` and `tsconfig.json` writes under `.run/`.
- **Move harness scratch out of the repository** — covers `.run/` only, and changes every harness script.

## Consequences

A new root config file, or a local file that `vite.config.ts` starts to import, needs a line in the allowlist. Until then, a change to it does not restart the dev server. A dev-bg server started before this change keeps the old watcher: restart it once after pulling.

An isolated `verify-ui-ocu` frontend no longer watches the checkout's `.svelte-kit`. It used to reload when dev-bg synced `.svelte-kit`, because the root `tsconfig.json` extends `.svelte-kit/tsconfig.json`. That reload stops.

Not covered: an edit under `src/` still reloads or updates the page, test files included, because Tailwind also scans them. SvelteKit's generated files in the watched outDir can still reload the page after a route is added. Optimizer cache replacement (#251) is a separate decision.
