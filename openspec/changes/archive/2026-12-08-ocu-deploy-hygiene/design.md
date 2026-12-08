## Decisions

- **Allowlist, not denylist** for `git()` (#716 recommended option): keep `PATH`, `HOME`, `XDG_CONFIG_HOME`, `LANG`, `LC_*`, `TMPDIR`, `SUDO_UID`; set `GIT_NO_REPLACE_OBJECTS=1`, `GIT_TERMINAL_PROMPT=0`.
  - `PATH`: git must be found; tests put `fakebin` first (`tests/deploy/support.py:366`, no `git` there), so the real git still resolves.
  - `HOME`/`XDG_CONFIG_HOME`: the global config, which is where `safe.directory` usually lives (an operator `sudo` checkout, or the orchestrator's builder container that runs `git config --global --add safe.directory '*'` — a procedure outside this repo, not a repo fact).
  - `SUDO_UID`: git as root accepts a repo owned by the sudo user only with it (`sudo python3 deploy/release.py build` on an operator checkout).
  - `TMPDIR`: tests set it (`support.py:368`).
  - `GIT_CONFIG_NOSYSTEM` is **not** set: it would disable a `safe.directory` in `/etc/gitconfig` on an operator host, and the invariant does not need it.
- **Governing invariant:** for a commit SHA, the bytes a release build or verify reads are the commit's tree, independent of inherited environment variables and replace refs. Global and system git config still apply (they cannot change blob bytes read through `cat-file --batch`, `release.py:1350`, which applies no filters).
- **#722:** catch `(OSError, RuntimeError)`; message shape `"{name} cannot be resolved: {cause}"` unchanged; `release.py:1223` already catches `RuntimeError` and is the precedent.

## Must preserve

- Every `git()` call is local: `rev-parse` (`release.py:1283`), `status --porcelain` (:1292), `clone --no-local` (:1312), `checkout` (:1319), `ls-tree` (:1326, :2593), `cat-file --batch` (:1350), `bundle create` (:2553), `clone <bundle>` (:2561), `show` (:2573), `update-index`/`diff-index` (:2583-2584). (`ls-files` at :2567 goes away with `tracked_paths`.) No `commit`, `fetch`, `push` or network remote goes through `git()`; test fixture commits call `subprocess.run` directly with repo-local `user.*` (`support.py:992-997`, `test_offline_release.py:1129-1131`). So `GIT_AUTHOR_*`, `user.*`, `SSH_*`, `GIT_SSL_*` and proxies are not needed.
- Refusal of paths outside the root, the existing `OSError` branch and its message.
- All existing `tests/deploy` results.

## Seams under test

- `git()` via `subprocess.run` (assert the `env` argument), real temp repos for replace refs and `GIT_DIR`, the two path checks with `pathlib.Path.resolve` patched to raise `RuntimeError` (the repo pins Python 3.13, where a real loop does not raise), and one `recovery.py` command entry.

## Non-goals

- `release.py` resolves without a `try` and `cmd_*` catching only `ReleaseError` (follow-up issue).
- Shell scripts calling git (`bootstrap-test.sh:133`).

## Review focus

- Allowlist completeness for root/sudo operator runs and the builder container; no behavior change without replace refs or `GIT_*`.
