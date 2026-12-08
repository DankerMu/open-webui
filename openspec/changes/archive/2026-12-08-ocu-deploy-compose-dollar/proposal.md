## Why

#691 (OCU `main` 128dd63): `deploy/up.sh` saves `docker compose config --format json` (`resolve`, `:212-218`) and `freeze` (`:221-250`) rewrites every `$` in it to `$$` before `compose up` runs the snapshot (`:331-343`). Real Compose already writes a literal `$` as `$$` in `config` output. Reproduced on Docker Compose v2.40.3 (fake values only): `K: ${FAKE}` with `FAKE='fake$KEY'` gives `"K": "fake$$KEY"` in `config` output, and that output reloaded with an empty env file has the same `config --hash` as a hand-written `K: fake$$KEY` (literal `fake$KEY`). After `freeze` it loads as `fake$$KEY`. So any provider key containing `$` (`DMXAPI_API_KEY`, `RAG_OPENAI_API_KEY`, `RAG_EXTERNAL_RERANKER_API_KEY`, plus operator-set `VISION_API_KEY` / `ANTHROPIC_AUTH_TOKEN`) reaches the container with every `$` doubled. The fake (`tests/deploy/fakebin/docker:258`) prints `config` without escaping, and `tests/deploy/test_deploy_entry.py:920,951` pins the wrong model (`synthetic$TOKEN` in, `synthetic$$TOKEN` in the snapshot).

Related (#691 §相关项): `safe_dotenv_value` (`deploy/production-like-test/scripts/bootstrap-test.sh:74-93`) claims to reject shell metacharacters, but `;`, `&`, `|`, `(`, `)`, `<`, `>` and a single backslash pass (the pattern `*'\\'*` at `:90` matches two backslashes). `runtime.env` is loaded with `set -a; . runtime.env` (`NETWORK-HARDENING.md:420`), so such a value never arrives intact.

## What Changes

- `up.sh`: delete `freeze`/`escape_dollars`. `resolve` keeps writing `<stack>.json`, and the snapshot `start_stack` runs stays `<stack>.up.json`, now a byte copy of `<stack>.json` (the fake recognises snapshots by that suffix, `tests/deploy/fakebin/docker:159-172`, and `test_deploy_entry.py:85,875,956,983-986` expect both files). Before any `compose up`, for each stack, compare the sorted `service hash` lines of `docker compose … config --hash '*'` on the source files (right after `resolve`, same run) with those of the snapshot loaded as `start_stack` loads it (`--env-file empty.env`, same `-p`/`--project-directory`). A mismatch, a non-zero exit or empty output of either hash command fails with a one-line `deploy:` message naming the stack and starts nothing; the check is never skipped. `resolve` and the hash comparison move into one sourced helper, `deploy/compose-snapshot.sh`, which `up.sh` sources and the real-Compose test calls. The "execute the already-checked documents" guarantee (`:340`) stays.
- Fake docker: `config --format json` writes every literal `$` in string values as `$$`, as real Compose does; `config --hash` is supported on both a source and a snapshot and agrees exactly when the loaded models agree (a mismatch can be injected for the refusal test). The `up` consumer view keeps un-escaping `$$` as Compose loading does.
- `test_deploy_entry.py:951,953` keep their expected values (`synthetic$$TOKEN` in the snapshot, `synthetic$TOKEN` as consumed); with only the fake changed they go red (snapshot `synthetic$$$$TOKEN`), and green after `up.sh` changes.
- `safe_dotenv_value`: reject `;`, `&`, `|`, `(`, `)`, `<`, `>` and any backslash, with tests; the comment matches the rule.
- Docs (`NETWORK-HARDENING.md`, provider-file paragraphs near `:228` and `:420`): a provider-file value containing `$` must be single-quoted (`KEY='…'`); unquoted or double-quoted, the shell expands it first. Values already stored in the database are not repaired (admin UI; non-goal, as the issue says).
- Recovery reads the same provider file with `recovery.parse_dotenv` (`deploy/recovery_resources.py:1704-1707`, `deploy/recovery.py:422-449`), which keeps the value verbatim, so `KEY='fake$KEY'` would reach `up.sh` with the quotes. `parse_dotenv` strips one pair of single quotes when a value has length at least 2, starts and ends with `'` and has no other `'` inside (`KEY=''` gives an empty value; a lone `KEY='` is kept as is), which matches what `set -a; .` makes of that line; other values are unchanged (`runtime.env` never contains quotes, `safe_dotenv_value` rejects them). Tests cover both forms.
- Compose files must not use `env_file`: Compose folds it into `environment` in `config` output but keeps it in the source model, so the hashes would differ and every deploy would refuse. None of the five compose files the three stacks use (`docker-compose.yml`, `docker-compose.webui.yml`, `compose.core.override.yml`, `compose.webui.override.yml`, `compose.proxy.yml`; `up.sh:208-210`) uses it today; `tests/deploy/test_overlay_structure.py` asserts that, and NETWORK-HARDENING states the constraint.
- Non-goal: `up.sh:289-291` compares the Office `JWT_SECRET` from the `config` output (which writes `$` as `$$`) with the raw environment value; a secret with `$` would be refused there. Bootstrap generates it as hex (`bootstrap-test.sh:347`), so it cannot occur; unchanged.

## Triage

```text
Issue type: bugfix
Fixture level: expanded
Upstream suggested level: absent
Blast radius: every up.sh run (deploy, upgrade, recovery activate); values with `$`; bootstrap's runtime.env validation
Selected risk packs: Release / packaging (deploy entry); Secrets / config values; Legacy compatibility (no recreate for `$`-free configs); Documentation
Evidence floor: fake-model tests red-first; real Compose regression (hash + container env byte equality with fake values); bootstrap tests; full tests/deploy
```

## Capabilities

### New Capabilities

- `ocu-deploy-compose-dollar`

## Impact

OCU `deploy/up.sh`, `deploy/production-like-test/scripts/bootstrap-test.sh`, `tests/deploy/fakebin/docker`, `tests/deploy/test_deploy_entry.py`, `tests/deploy/test_bootstrap_runtime.py`, a real-Compose regression script or test (see design), `deploy/production-like-test/NETWORK-HARDENING.md`, `CHANGELOG.md`. Also `deploy/compose-snapshot.sh` (new, sourced; added to `UP_FIXTURE_PATHS`, `tests/deploy/support.py:112`; deliberately not added to `SOURCE_CONSUMER_PATHS`, `release.py:93-100`, and the source contract version is unchanged, because `require_supported_source_contract`, `:1175-1177`, would then refuse to activate an older retained release that lacks the file, the #715 problem class), `tests/deploy/support.py`, `deploy/recovery.py` (`parse_dotenv`), its tests, `tests/deploy/test_overlay_structure.py`. Deployment: the release's `source/deploy/`; no image change.
