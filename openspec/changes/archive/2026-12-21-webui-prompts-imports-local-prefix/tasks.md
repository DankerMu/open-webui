# Tasks

## 1. Before

- [x] 1.1 Save `uv run ruff check --select F401 --output-format concise backend/open_webui/models/prompts.py` as `.run/queue/1230/ruff-before.log`. It reports 4 findings.

## 2. Change

- [x] 2.1 Remove `Optional`, `JSONField`, `delete` and `update` from the import lines of `backend/open_webui/models/prompts.py`. No other edits; check that `git diff` shows only those import lines.
- [x] 2.2 `e2e/reasoning-effort.e2e.ts` `beforeEach` stub: `body.chat_id ? body.chat_id : await createChat(...)`. Add a one-line comment saying a temporary id is answered with itself, as the backend does, and a chat is created only when no id is sent. Keep the existing comment if it still holds.
- [x] 2.3 Case (c): `requests.filter((r) => !r.chat_id)`. Rewrite the comment above it (`:575`, "…only for a request without a saved chat id") to say the stub creates a chat only for a request without a chat id.
- [x] 2.4 `grep -c "local:" e2e/reasoning-effort.e2e.ts` prints 0.

## 3. Verification

- [x] 3.1 After the change, ruff F401 reports 0 findings (`ruff-after.log`).
- [x] 3.2 The backend tests that import `open_webui.models.prompts`: `backend/open_webui/test/routers/test_resource_create_grants.py` via pytest (`module.log`).
- [x] 3.3 `make lint-scoped` and `make fmt-check` pass.
- [x] 3.4 The whole file passes, including cases (c) and (g) (`e2e-file.log`).
  - Command: `make dev-bg && make seed`, then `SEED_EMAIL=… SEED_PASSWORD=… npx playwright test e2e/reasoning-effort.e2e.ts` with the Makefile's harness defaults. Run `make dev-stop` afterwards.
  - The matrix row for this spec is `make verify-ui`, because `playwright.config.ts:9-10` picks it up. The issue named `make verify-ui-ocu`, but that config (`playwright.ocu.config.ts:9`) matches only `ocu-*.e2e.ts` and would never run cases (c) and (g). The PR says so.
- [x] 3.5 Run `make smoke` (`smoke.log`). The changed backend module is a model module that the prompt routes import.

## Risk packs

- **Legacy compatibility / examples** (selected). The stub is shared by every case in the file. Case (g) depends on a temporary id being passed through. Covered by 3.4, which runs the whole file.
- **Public API / CLI / script entry** (not selected). No route or signature changes; only imports are removed.
- **Error handling / rollback / partial outputs** (not selected). No logic changes.
- **Concurrency / shared state / ordering** (not selected). No runtime change.
- **Config / project setup** (not selected). Not touched.
- **File IO / path safety / overwrite** (not selected). Not touched.
- **Schema / columns / units / field names** (not selected). The `Prompt` columns are unchanged; `JSONField` was unused.
- **Auth / permissions / secrets** (not selected). Not touched.
- **Resource limits / large input / discovery** (not selected). Not touched.
- **Release / packaging / dependency compatibility** (not selected). No dependency change.
- **Documentation / migration notes** (not selected). No user-facing or governed doc describes these lines.
