# Limit the Vite dev watcher to app source (#1247)

```text
Issue type: bugfix
Fixture level: expanded
Upstream suggested level: absent (fixture review round 1: `vite.config.ts` is a shared entrypoint for `vite dev`, `vite build` and Vitest, and Legacy compatibility is selected)
Blast radius: every `vite dev` from this checkout (`make dev`, dev-bg on :5173, each isolated `verify-ui-ocu` frontend). Wrong: app source edits stop updating the page, or the isolated frontend fails to start.
Selected risk packs: Config / project setup; Legacy compatibility; Concurrency / shared state; Documentation (light)
Evidence floor: the new watch-scope test red on the unchanged config and green with the change; `make test-frontend`; `make verify-ui-ocu`; `make verify-ui SHARD=1/3` with no reload line in `.run/frontend.log`
```

## Why

A Vite dev server started from this checkout watches the whole repository, minus Vite's four built-in ignores (`.git`, `node_modules`, `test-results`, its cache directory). A write to a watched file that is not app source reloads every page connected to that server. A reload in the middle of a browser test drops client state and in-flight requests, and the failure looks like an application bug (#1229, case A6).

A spike on `158e5ed2e7` (one Vite from the real config, its own cache and SvelteKit outDir, `src/tailwind.css` requested once) logged a reload for each of these writes:

| Write                                  | Log line                                               |
| -------------------------------------- | ------------------------------------------------------ |
| `.run/<x>/a.html`                      | `page reload .run/<x>/a.html`                          |
| `.run/<x>/svelte-kit/tsconfig.json`    | `changed tsconfig file detected … forcing full-reload` |
| same bytes to `docs/office-editing.md` | `page reload docs/office-editing.md`                   |
| same bytes to `openspec/glossary.md`   | `page reload openspec/glossary.md`                     |
| same bytes to `e2e/smoke.e2e.ts`       | `page reload e2e/smoke.e2e.ts`                         |
| same bytes to a `backend/**/*.py` file | `page reload backend/…`                                |
| same bytes to `AGENTS.md`              | `page reload AGENTS.md`                                |

The last five come from Tailwind: its source detection reads tracked text files anywhere in the repository and registers each as a dependency of `src/tailwind.css`. So the set of triggers is not three directories. It is every tracked text file outside the app source, plus any `.html` or `tsconfig.json` under `.run/`. Vite logs the line whether or not a page is connected, and it writes the line in the same step as the message to the page (`updateModules` and the `.html` branch of `handleHMRUpdate`). The reloads Vite or SvelteKit send without a log line are for `src/app.html` and Vite's own client, which stay watched or sit under `node_modules`. So the server's log is the oracle.

## What changes

`vite.config.ts` sets `server.watch.ignored` so that the dev server watches app source only. Under the repository root, a path is watched only if it is one of these, inside one of these, or an ancestor directory of one of these:

- `src/` and `static/`;
- SvelteKit's output directory: `OCU_UI_SVELTEKIT_OUT_DIR` in the isolated harness (the same condition `svelte.config.js` uses), `.svelte-kit` otherwise. SvelteKit itself ignores everything in it but `generated/`;
- the root config files the dev server reads: `vite.config.ts`, `svelte.config.js`, `tailwind.config.js`, `postcss.config.js`, `tsconfig.json`;
- root dotenv files (`.env`, `.env.*`): Vite restarts on them.

Every other path under the root is ignored. Paths outside the root are left to Vite. The rule matches whole path segments from the root: a future `src/routes/docs/` stays watched.

The spike with this rule logged nothing for the seven writes above, and `hmr update` for a `src/` module and for `src/tailwind.css`. No Tailwind source exclusion is needed, so the generated CSS does not change.

The ignore applies outside Vitest only (`process.env.VITEST !== 'true'`, the branch the config already has). Vitest's watch mode keeps seeing `e2e/**/*.test.ts` and `scripts/**` tests.

## Why an allowlist

The issue suggested ignoring `.run/`, `docs/` and `openspec/`. That leaves `backend/**`, `scripts/**`, `e2e/**` and root files such as `AGENTS.md` and `Makefile` reloading pages; agents edit those during browser runs too. A list of ignored directories also fails open: a new top-level directory is watched until someone adds it. The allowlist states what the dev server serves, and fails closed for test stability. Its cost: a new root config file needs a line here before the dev server restarts on its change.

## Must preserve

- An edit under `src/` or `static/` updates or reloads the page as today.
- A change to `vite.config.ts`, `svelte.config.js` or a root dotenv file restarts the dev server as today.
- The isolated `verify-ui-ocu` frontend starts and passes. Its SvelteKit outDir and cache are under `.run/`; the outDir stays watched, the cache was already ignored by Vite.
- `make test-frontend` discovers and runs the same tests; `vitest` watch mode is not narrowed.
- Production builds: `server.watch` is read by `vite dev` only.

## Out of scope

- Tailwind's source detection itself (which files it scans, the generated CSS).
- Reloads from SvelteKit's own generated files after a route is added, and optimizer cache replacement (#251).
- Moving the harness scratch directory out of the repository.
- A change to AGENTS.md. The PR proposes a note; the owner accepts it or not.
