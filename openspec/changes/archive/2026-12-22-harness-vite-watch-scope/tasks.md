# Tasks

Risk packs:

- Config / project setup: selected. `vite.config.ts` is read by `vite dev`, `vite build` and Vitest. Covered by the watch-scope test, the matcher case, `make test-frontend`, `make verify-ui-ocu`.
- Legacy compatibility: selected. Source edits must still update the page; config and dotenv changes must still restart the server. Covered by the controls, the matcher case and one manual restart check.
- Concurrency / shared state: selected. Every dev server of the checkout watches the same tree, and the test writes into it. Covered by design.md "The test and the other servers on the checkout".
- Documentation: selected (light). Decision record and inline comment.
- Other packs: not selected. No API, schema, auth, file format or dependency change.

## 1. Red first

- [x] 1.1 Add `scripts/vite-watch-scope.test.js` (discovered by `make test-frontend`; no new Makefile target). It starts one `vite dev` child process from the real `vite.config.ts`:
  - with an explicit environment (as `service_env` in `scripts/verify-ui-ocu.py` builds one), not the test's environment minus one key: `VITEST` must be absent; `OCU_UI_PROXY_HARNESS=true` with its own `OCU_UI_SVELTEKIT_OUT_DIR` and `OCU_UI_VITE_CACHE_DIR` in a scratch directory under `.run/` (created if missing: CI has none), so it never touches a live dev-bg's `.svelte-kit` or optimizer cache;
  - on a free loopback port found before the start (Vite reads port 0 as its default port);
  - with an explicit test timeout and an inline comment giving the reason (Vitest's default is 5 s; the server start and the Tailwind scan take longer).
- [x] 1.2 The warm-up, the writes, the control, the assertion and the outDir control are as design.md "Required evidence" 1–5. The oracle is the child's log.
- [x] 1.3 The matcher case is as "Required evidence" 6.
- [x] 1.4 The test leaves the tree as it found it, also when it fails: the bumped tracked files keep their content hash, the scratch directory is gone, the child's process group is stopped. The test asserts the first two. It does not use `git status`: other agents may be editing.
- [x] 1.5 With no browser run active, run it on the unchanged `vite.config.ts` and save the output as `.run/queue/1247/unit-red.log`. Steps 1–4 must fail and list a line for each of the seven ignored writes. If a write logs nothing on the unchanged config, stop and report: that write proves nothing. The matcher case fails too (no matcher yet). On the first CI run, confirm the test passes on Linux (design.md, the Linux paragraph).

## 2. Fix

- [x] 2.1 `vite.config.ts`: `server.watch.ignored` as in the proposal's "What changes", outside Vitest only. One matcher function over absolute paths, whole segments from the root; no glob built from a path. An inline comment names the failure mode (a non-source write reloads the page under test, #1247).
- [x] 2.2 Green: the test passes (`unit-green.log`), three times in a row (`unit-repeat.log`).
- [x] 2.3 OutDir red: with the outDir taken out of the allowlist, step 5 fails (`unit-outdir-red.log`). Restore the allowlist; `git diff` shows the intended change only.

## 3. Verification

- [x] 3.1 `make test-frontend` (the Vitest file count rises by exactly the new file; state both counts), `make typecheck`, `make lint-scoped`, `make fmt-check`, `make anti-drift`, `make doc-gate`, `make decisions-verify`. State how long the new test takes; CI runs it twice per job (the test run and the coverage run).
- [x] 3.2 `make verify-ui-ocu` passes.
- [x] 3.3 The issue's third criterion: `make dev-stop && make dev-bg` from the changed config; record the line count of `.run/frontend.log`; run `make verify-ui SHARD=1/3` (dev-bg stays up while the OCU phase starts and writes its scratch directory); look only at the lines after that offset. Pass: no `page reload`, `full-reload` or `changed tsconfig file` line names a path outside the allowlist, `.run/workspace-ui-*` in particular. A line that names an allowlisted path is listed and explained. Save as `frontend-log-reloads.log`.
- [x] 3.4 Restart check, by hand, once, with no other dev server of the checkout running (dev-bg stopped, no `verify-ui-ocu` run), stated in the PR as manual: against a disposable dev server from the changed config, an mtime bump on `vite.config.ts` and one on `svelte.config.js` each log a server restart. It is not automated: the bump restarts every live dev server of the checkout.
- [x] 3.5 `npm run build` is not needed: `server.watch` is not read by a build. The PR says so.

## 4. Docs

- [x] 4.1 Decision record `docs/decisions/implemented/testing/2026-12-22-vite-dev-watch-scope.md`, linked to `2026-10-12-isolated-browser-optimizer-cache` (which says it "does not fix independent watcher behavior"):
  - the problem, the allowlist and why not a list of ignored directories, what stays watched;
  - the costs: a new root config file, or a local file that `vite.config.ts` starts to import, needs a line in the allowlist before its change restarts the server; dev-bg must be restarted once after the fix lands;
  - the side effect: an isolated frontend no longer reloads when dev-bg syncs `.svelte-kit`;
  - not covered: edits under `src/`, test files included; SvelteKit's generated files; the optimizer cache.
- [x] 4.2 The PR body proposes, without editing AGENTS.md, one Important Development Note for the owner to accept or decline.
