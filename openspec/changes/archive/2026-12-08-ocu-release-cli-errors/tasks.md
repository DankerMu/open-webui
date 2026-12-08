## 1. Fixture

- [x] 1.1 Proposal, tasks, spec.

## 2. Risk packs

- Public API / CLI / script entry: selected. Exit code stays 1 for failures; stderr becomes exactly one `release: …` line with no `Traceback`; success paths unchanged.
- Others: not selected.

## 3. Evidence

`T` = `env -u ALL_PROXY -u HTTP_PROXY -u HTTPS_PROXY -u all_proxy -u http_proxy -u https_proxy uv run --no-project --with pytest --with pyyaml --with-requirements computer-use-server/requirements.txt -- python -m pytest --import-mode=importlib -p no:cacheprovider`, from the OCU root.

- a. Red first, as subprocess runs of `deploy/release.py` (the way the existing deploy tests invoke it), each asserting exit 1, stderr one line starting `release: `, no `Traceback`, and the argument or path named:
  - `verify --mode images --inventory <tmp>/missing.json`;
  - `verify --mode images --inventory <tmp>/bad.json` containing `{`;
  - `verify --mode images --inventory <tmp>/loopa` with a real `loopa -> loopb -> loopa` loop (covers 3.13), plus an in-process case with `Path.resolve` patched to raise `RuntimeError` (covers 3.11 behavior);
  - `import --delivery <tmp>/loopa …` with the loop.
- b. In-process: `relative_archive_path` with `Path.is_symlink` patched to raise `PermissionError` → `ReleaseError`; `confined_relative` with `Path.resolve` raising `RuntimeError` → `ReleaseError`.
- b2. Every handler argument uses the helper (the repo pins Python 3.13, `.python-version`, where a real loop does not make `resolve()` raise, so subprocess cases alone never reach the helper). In-process, one case per argument: `cmd_bootstrap` (`OCU_RELEASE_MANIFEST`), `cmd_build` (`--ocu-source`, `--webui-source`, `--destination`), `cmd_import` (`--delivery`, `--install-root`), `cmd_verify` (`--inventory`; `--delivery` with `--mode delivery`; `--source` with `--mode startup`).
  - The stub is `patch.object(Path, "resolve", autospec=True, side_effect=…)` (it receives `self`): it raises `RuntimeError` only when `str(self)` equals the argument under test and calls the original otherwise, so arguments resolved earlier in the handler still work.
  - The `--delivery` / `--source` cases first write a valid inventory with `support.synthetic_inventory` / `write_inventory` (`tests/deploy/support.py:690,728`), since the handler reaches them only after `load_inventory` and `validate_inventory_schema` pass.
  - The patch wraps only the handler call (a `with` block, not a method decorator), so temp-dir and support setup run unpatched.
  - Each case asserts `SystemExit` with `code == 1` (raised by `fail()`, `release.py:211-213`) and captured stderr of exactly one line starting `release: ` that names the argument.
  - Structural assertion, located by function name (AST or `def` scan, not line numbers): every `.resolve(` in `deploy/release.py` is inside `resolve_argument`, `confined_relative` or the font check (`:1218-1219` today; 13 sites today, all accounted for).
- c. Mutation proof: revert `load_json_object`'s conversion → the missing/bad inventory cases fail; make `resolve_argument` a bare `resolve()` → the patched-resolve case fails.
- d. Red first: `recovery.py verify <set>` whose manifest contains `{` → exit 1, one line starting `recovery: `, no `Traceback` (today: traceback).
- e. `T tests/deploy/` and `python -m unittest discover -s tests/deploy`, the latter run inside the same `uv run --no-project --with pytest --with pyyaml --with-requirements computer-use-server/requirements.txt` environment as `T` (otherwise missing dependencies look like regressions): no new failures compared with the same commands on `main` (report both counts).

## 4. Implement

- [ ] 4.1 Convert path/JSON/OS errors to ReleaseError at the failing spots (#726).
