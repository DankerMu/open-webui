# Design

## Change surface

`vite.config.ts`: one matcher function in `server.watch.ignored`, outside Vitest. New test `scripts/vite-watch-scope.test.js`. New decision record.

## Governing invariant

A write under the repository root reaches a page connected to a Vite dev server of this checkout only if the path is app source, as listed in the proposal. This holds for every dev server of the checkout at once: dev-bg, each isolated `verify-ui-ocu` frontend, and the test's own server.

## Sibling surfaces

| Surface                                           | What it needs                                                                                                                                          | Checked by                                                        |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------- |
| dev-bg (`scripts/dev-bg.sh`, :5173)               | source edits update the page; no reload from other writes                                                                                              | the test; task 3.3                                                |
| Isolated `verify-ui-ocu` frontend                 | its outDir `<scratch>/svelte-kit` under `.run/` stays reachable: chokidar must still descend through `.run/` and `<scratch>/`                          | the outDir control; `make verify-ui-ocu`                          |
| The same frontend, `.svelte-kit` of the checkout  | no longer watched there. Root `tsconfig.json` extends `./.svelte-kit/tsconfig.json`, so today a dev-bg sync reloads the isolated frontend. That stops. | decision record                                                   |
| Vitest run and watch                              | the ignore is not applied (`VITEST === 'true'`)                                                                                                        | `make test-frontend`; the matcher case loads the config both ways |
| `vite build`, `build --watch`, `vite preview`     | `server.watch` is read by the dev server only                                                                                                          | code reading, stated in the PR                                    |
| SvelteKit's own ignore of `<outDir>/!(generated)` | unchanged; Vite appends the user's `ignored` to its list                                                                                               | code reading                                                      |
| Config and dotenv restarts                        | chokidar applies `ignored` to paths added by name too, so these files must be in the allowlist                                                         | the matcher case; one manual check                                |

## The test and the other servers on the checkout

The test runs inside `make test-frontend`, which a developer or an agent may run while dev-bg serves a browser run. Its writes land in the tree every server watches. So:

- Tracked files get a change event by an mtime bump (`fs.utimes`), never by a rewrite: a rewrite could lose a concurrent edit.
- The control is `src/tailwind.css`. In a live page its change is a CSS hot update with identical CSS. The test never bumps a JS, TS or Svelte module: that would remount components or reload a live page.
- The outDir control bumps a file in the test server's own outDir. No other server has it in its module graph.
- Before the fix, or against a dev-bg started before the fix, the ignored writes and the child's own `<scratch>/svelte-kit/tsconfig.json` do reload live pages. The red step runs with no browser run active. After pulling the fix, dev-bg must be restarted once. The PR says both.

## Required evidence

One child `vite dev` from the real config, as in tasks 1.1.

1. Warm-up: `GET /src/tailwind.css` and `GET /@fs<outDir>/generated/client/app.js` each answer 200.
2. Ignored writes, in this order, all before the control: `<scratch>/x/a.html`; `<scratch>/x/svelte-kit/tsconfig.json` (`<scratch>/x/` is not the outDir); an mtime bump on one tracked file each of `docs/**`, `openspec/**`, `e2e/**`, `backend/**`, and on a root `.md` file.
3. Control: an mtime bump on `src/tailwind.css`, to a new time (now); re-applying an old time can be dropped by the watcher. The test waits for the control's line, then a quiet period of N ms. The test prints the time of each write and of each line's arrival in milliseconds (Vite's own timestamps have one-second resolution), so `unit-red.log` holds the latencies. N = max(2 × the slowest latency in `unit-red.log`, 1000 ms), stated in the test.
4. Assertion: from the first ignored write to the end of the quiet period, the log's `page reload`, `full-reload`, `changed tsconfig file` and `hmr update` lines are exactly one: the control's, which is the `hmr update` line whose path list includes `/src/tailwind.css` (other paths in that line, such as `/src/app.css`, depend on what the child has loaded). One assertion over the list of lines, so the red run shows every offending line. An update that reaches `src/tailwind.css` through an ignored file would show as a second `hmr update` line and fail. The four patterns are not widened: the optimizer's `optimized dependencies changed. reloading` line is #251's and out of scope.
5. OutDir control, after 4: an mtime bump on `<outDir>/generated/client/app.js` logs `page reload` naming that file. It passes on the unchanged config and with the fix.
6. Matcher case: the real config is loaded in-process through `loadConfigFromFile` three times, with the environment set for the load and restored in `finally` (`vi.stubEnv` cannot remove a variable; stub it to `''`, or save, delete and restore by hand as `e2e/vite-cache.e2e.ts` does) (a Vitest worker has its own `process.env`, and tests in one file run in sequence):
   - (a) harness: no `VITEST`, `OCU_UI_PROXY_HARNESS=true`, `OCU_UI_SVELTEKIT_OUT_DIR=<root>/.run/<x>/svelte-kit`, `OCU_UI_VITE_CACHE_DIR=<root>/.run/<x>/vite-cache`. Watched: the root, `src/x`, `static/x`, `vite.config.ts`, `svelte.config.js`, `tailwind.config.js`, `postcss.config.js`, `tsconfig.json`, `.env`, `.env.local`, `.run`, `.run/<x>`, the outDir, `<outDir>/generated/x`, a path outside the root. Ignored: `docs/x`, `.run/other/a.html`, `.run/<x>/other` (a sibling of the outDir), `backend/x`, `AGENTS.md`, `src-other/x`, `.svelte-kit/generated/x`.
   - (b) default, the branch dev-bg uses: no `VITEST`, no `OCU_UI_*`. Watched: the root, `src/x`, `static/x`, the five config files, `.env`, `.env.local`, `.svelte-kit`, `.svelte-kit/generated/x`, a path outside the root. Ignored: `.run`, `.run/<x>/svelte-kit/generated/x`, `docs/x`, `AGENTS.md`, `vite.config.ts.timestamp-1.mjs` (`loadConfigFromFile` writes such a file at the root; whole-segment matching must not take it for `vite.config.ts`).
   - (c) `VITEST=true`: the config has no `server.watch.ignored`.

Red: steps 1–4 on the unchanged config fail and list a line for each of the seven ignored writes (`unit-red.log`). Step 5 with the outDir taken out of the allowlist fails (`unit-outdir-red.log`); the allowlist is then restored.

Linux: chokidar 3 watches each file with `fs.watch` and emits `change` when the mtime differs, and `utimes` raises an attribute event, so the bump should fire in CI too. This is not settled by code in this repository. If it does not fire, the test fails at the two controls (they use the same bump); it cannot pass falsely. The implementer then uses an append-and-restore on the two control files only, never on the ignored tracked files, and says so in the report. The restore then comes after the quiet period, outside the counted window, because it is a second change event.

Spike results on `158e5ed2e7` (macOS): an mtime bump produced each of the seven lines; the bump on `generated/client/app.js` logged `page reload …/generated/client/app.js`; a bump on `generated/root.svelte` logged nothing (the Svelte plugin drops an unchanged compile), so it is not used.

## Non-goals

As the proposal's "Out of scope". Also not covered: Tailwind registers scanned files under `src/` too, test files included, so an edit to a `src/**/*.test.ts` during a browser run still reloads the page.

## Review focus

- The control choice and that the test cannot disturb a live page after the fix.
- The oracle: exactly one line, the quiet period, the warm-up.
- OutDir descent: ancestors of the outDir are not ignored.
- The allowlist against what the dev server reads; whole-segment matching.
