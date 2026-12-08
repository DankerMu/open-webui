## Why

#726 (OCU `main` 128dd63): `deploy/release.py`'s four command handlers catch only `ReleaseError` (`cmd_bootstrap` `:3001-3003`, `cmd_build`, `cmd_import`, `cmd_verify`, `:3068-3120`), so ordinary operator mistakes print a Python traceback instead of the one-line `release: …` message from `fail()` (`:211-213`):

- a missing `--inventory` file (`FileNotFoundError`) or one that is not JSON (`JSONDecodeError`), both from `load_json_object` (`:1260-1270`; `read_text` `:1262`, `raw_decode` `:1263`), on any Python version;
- a symlink loop as a path argument: `Path(...).resolve()` raises `RuntimeError` on 3.11 (`:3003`, `:3072-3074`, `:3088-3089`, `:3099`, `:3105`, `:3111`), and on 3.13 the later read raises `OSError`;
- a permission error in `relative_archive_path`'s `is_symlink()` (`:2149`).

`recovery.py:302-303` reuses `release.load_json_object`. Line numbers are at `128dd63`; the pending `ocu-deploy-hygiene` change (merged first) edits `git()` (~`:256`) and deletes `tracked_paths` (`:2566`), so the implementer locates spots by function name after rebasing.

## What Changes

- Convert at the failing spots, naming the argument or path, as `verify_release_fonts` already does (`:1223`); the `cmd_*` `except ReleaseError` clauses stay as they are (catching `RuntimeError`/`ValueError` there would hide program errors).
  - One helper, `resolve_argument(name, value) -> Path`: `Path(value).resolve()` with `(OSError, RuntimeError)` → `ReleaseError(f"{name} {value} cannot be resolved: {exc}")` (the message shape `ocu-deploy-hygiene` uses for #722). Every command-line path resolve in the four handlers uses it (including `OCU_RELEASE_MANIFEST` in `cmd_bootstrap`, named as that variable).
  - `load_json_object`: a `try` around only `read_text` and `raw_decode` (`:1262-1263`); `OSError`, `UnicodeError`, `ValueError` (includes `JSONDecodeError`) → `ReleaseError(f"{path}: cannot read inventory: {exc}")`. `ReleaseError` is not a `ValueError` subclass (`:199`), and the duplicate-key, trailing-data and non-object `ReleaseError`s are raised outside the `try` or by the hook and propagate unchanged.
  - `relative_archive_path` `is_symlink()` (`:2149`) and `confined_relative`'s two `resolve()` calls (`:1390-1391`): `(OSError, RuntimeError)` → `ReleaseError` naming the path.
- Recovery behavior changes, intentionally: `recovery.py`'s handlers catch `release.ReleaseError` (`:502`, `:785`, `:796`, `:815`, `:832`, `:842`), and `load_json_object` is reached through `recovery.py:302-303` and `recovery_resources.py` (`verify_recovery_set` `:935`, receipt/marker/schema reads `:1237`, `:1272`, `:1712`). A manifest that is not JSON, which prints a traceback today, becomes one `recovery: …` line; a missing file (already caught as `OSError`) only gets the new message text. No test asserts the old text. Other callers whose error output improves the same way (no code change, no test pins the old text): `deploy/up.sh:187` (traceback → one line) and `:270` (a missing inventory was misreported as "resolved compose documents are unreadable"), `deploy/production-like-test/scripts/bootstrap-test.sh:149`, `write-deployed-version.sh:86` (exception type changes), and the nine `release.load_inventory` calls in `recovery_resources.py` (`:693, :803, :883, :1012, :1276, :1294, :1406, :1412, :1711`).
- Non-goals: `import` partial state on a mid-run `OSError` (not verified by the issue; unchanged); interpreter version.

## Triage

```text
Issue type: bugfix
Fixture level: compact
Upstream suggested level: absent
Blast radius: release.py error reporting for operators (build, import, verify, bootstrap)
Selected risk packs: Public API / CLI / script entry (exit code and stderr shape)
Evidence floor: red-first CLI tests per acceptance item; mutation proof; tests/deploy green
```

`design.md` omitted (compact).

## Capabilities

### New Capabilities

- `ocu-release-cli-errors`

## Impact

OCU `deploy/release.py`, `tests/deploy/test_offline_release.py`, a recovery test module under `tests/deploy/`, `CHANGELOG.md`; behavior of `deploy/recovery.py` / `deploy/recovery_resources.py` changes as described (no code change there). Deployment: the release's `source/deploy/release.py`; no image change.
