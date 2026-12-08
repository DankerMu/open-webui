## 1. Fixture

- [x] 1.1 Proposal, design, tasks, spec.

## 2. Risk packs

- Release / packaging: selected. `git()` feeds build, bundle, import and verify. Evidence a, c, d.
- Config / project setup: selected. The allowlist keeps `HOME`, `XDG_CONFIG_HOME`, `SUDO_UID` for `safe.directory`; evidence a asserts the env.
- Error handling: selected (#722). Evidence a (functions) and a (command).
- File IO / path safety: selected, error class only; refusal semantics unchanged (existing tests stay green).
- Legacy compatibility: selected. Without replace refs or `GIT_*` nothing changes (all existing tests).
- Others: not selected (no auth, schema, concurrency change).

## 3. Evidence

- a. Tests, red first (the repo's tests/deploy invocation):
  - temp repo with a replace ref on a blob: `file_bytes_at_commit` and `checkout_tracked_tree` return the commit's original bytes;
  - `GIT_DIR` pointing at another repo in the caller env: `full_commit(cwd)` reads `cwd`'s repo;
  - the `env` passed by `git()` contains no caller `GIT_*` and nothing outside the allowlist, keeps `PATH`/`HOME`/`TMPDIR`/`SUDO_UID` when set, has `GIT_NO_REPLACE_OBJECTS=1` and `GIT_TERMINAL_PROMPT=0`, and has no `GIT_CONFIG_NOSYSTEM`;
  - `_require_root_scoped_path` and `_require_prompts_mount` with `pathlib.Path.resolve` patched to raise `RuntimeError("Symlink loop …")` → `RecoveryError` whose message names the variable;
  - one command: `recovery.py backup` (or the cheapest `cmd_*` reaching `_require_root_scoped_path`) with the same patch → non-zero exit, stderr is one line starting `recovery: ` and contains the variable name, no `Traceback`.
- b. Mutations: drop `GIT_NO_REPLACE_OBJECTS`; pass the caller env through; revert one `except` to `OSError` only → red each.
- c. `git grep -n -e PATH_KEYS -e 'def tracked_paths'` → no output. Full tests/deploy green (report counts; `test_deployment_smoke` needs Linux).
- d. Orchestrator, after merge: the release build in `docker:29.1.3-cli` (`release.py build --ocu-source src/ocu --webui-source src/webui --destination …` then `release.py verify --mode delivery`), git running as uid 0 inside the container over the bind-mounted scratch sources. Precondition, checked and recorded before the build: `stat -c %u src/ocu src/webui` inside the container is not 0 (otherwise git's ownership check passes on its own and the build says nothing about `safe.directory`; if it is 0 on this host, record that and rely on evidence a's env assertion for `HOME`/`XDG_CONFIG_HOME`). Expected: exit 0, and `release.json` `ocu_source_sha`/`webui_source_sha` equal `git rev-parse HEAD` of each source.

## 4. Implement

- [ ] 4.1 git() environment, dead-code removal, resolve RuntimeError (#716, #717, #722).
