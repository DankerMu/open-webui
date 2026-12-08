## 1. Fixture

- [x] 1.1 Proposal, design, tasks, spec.

## 2. Risk packs

- Release / packaging: selected. `up.sh` is the deploy, upgrade and recovery-activate entry (`deploy/BACKUP-RESTORE.md:137`); evidence a-d.
- Secrets / config values: selected. Values are compared, never printed; tests use fake values only.
- Legacy compatibility: selected. `$`-free configs produce the same per-service hash (evidence d).
- Documentation / migration notes: selected. NETWORK-HARDENING provider-file quoting; CHANGELOG; package DEPLOY-AGENT note (orchestrator): admins whose key contains `$` and was set on first boot fix it once in the admin UI.

## 3. Evidence

`T` = `env -u ALL_PROXY -u HTTP_PROXY -u HTTPS_PROXY -u all_proxy -u http_proxy -u https_proxy uv run --no-project --with pytest --with pyyaml --with-requirements computer-use-server/requirements.txt -- python -m pytest --import-mode=importlib -p no:cacheprovider`, from the OCU root.

- a. Red first, in order: change only the fake's `config` escaping → `test_deploy_entry.py::…test_checked_snapshot_is_started_after_source_mutation` fails with `synthetic$$$$TOKEN`; then change `up.sh` → green, `:951,953` expected values untouched.
- b. Hash refusal: fake reports differing hashes for one stack, and separately a failing and an empty hash command → `up.sh` exits non-zero, stderr names the stack, no `up` row executed.
- c. Real Compose (local Docker Compose v2.40.3): the regression test through `deploy/compose-snapshot.sh` passes; `docker compose … run --rm --no-deps --pull never … printenv K` prints `fake$KEY` byte for byte (or the stated reason it could not run a container). With `main`'s `freeze` applied to the snapshot it prints `fake$$KEY`.
- c2. Real Compose, real stacks: the helper's resolve + hash on core, webui and proxy (real `-p`/`--project-directory`/`-f` sets from `up.sh:208-210`, fake required values, one `$` key): every service's source hash equals its snapshot hash. Only `config` runs.
- d. Real Compose, same real stacks with `$`-free fake values: each service's `config --hash` from `main`'s `freeze` snapshot equals the new snapshot's (no recreate).
- d2. Hash-phase signal test (fake hold `FAKE_DOCKER_HOLD_HASH`): children dead, temp dir gone, no `up` row.
- e. `T tests/deploy/test_bootstrap_runtime.py`: the 8 characters refused (red first), ordinary values accepted.
- f. Recovery: `parse_dotenv` tests (red first for the quoted form).
- g. `T tests/deploy/`: 0 failed.

## 4. Implement

- [ ] 4.1 Snapshot without re-escaping, hash guard, fake parity, dotenv rule, docs (#691).
