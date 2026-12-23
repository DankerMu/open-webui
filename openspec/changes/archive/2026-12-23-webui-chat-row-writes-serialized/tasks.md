# Tasks

All logs go to `.run/queue/1269/final/`. Backend tests run through pytest from `backend/` (its `conftest.py` pins the owned paths): `cd backend && uv run --no-sync pytest -q -p no:cacheprovider <path>`.

## Risk packs

- Concurrency / shared state / ordering: selected. The change is an ordering rule for writers of one row. Evidence: W1 to W4; review focus 1 and 2.
- Error handling / rollback / partial outputs: selected. A method that raises or returns early must release the lock; the methods' own error handling must not change. Evidence: W5, must preserve 1 and 5.
- Legacy compatibility: selected. 41 call sites and every save through `Chats` of a chat's messages, params or title pass through the six methods. Evidence: `make test-backend` unchanged, `make smoke`, the OCU browser case of the CI failure repeated.
- Resource limits: selected. The lock registry must not grow with the number of chats. Evidence: W5 (the registry is empty when no call is in flight).
- Documentation: selected. Task 4.1.
- Auth / permissions: not selected. `is_chat_owner` and the access checks are not touched; the file is a critical path for them, so the PR says what changed in it.
- Public API, Config, File IO, Schema, Release: not selected. No route, setting, file, column or dependency changes.

## 1. Red first

- [x] 1.1 `backend/open_webui/test/models/test_chat_row_write.py`: W1 to W4 of `design.md` against the unchanged `chats.py` (W3's rows parametrized by method). Run them (`red.log`): W1, W2 and every W3 row must fail for the reason `design.md` gives; W4 must pass. If a case behaves otherwise, stop and report.

## 2. Change

- [x] 2.1 `backend/open_webui/models/chat_row_write.py` as `design.md`; W5 and W6.
- [x] 2.2 `backend/open_webui/models/chats.py`: the decorator and the row read in the six methods, the import, nothing else. `wc -l` at most 2697.
- [x] 2.3 Green: the new test file (`green.log`). Task 1.1 already shows each W3 row red for a method without the decorator.

## 3. Verification

- [x] 3.1 Run and save: `make test-backend`, `make coverage-gate PART=backend`, `make smoke` (with `make dev-bg` up, then `make dev-stop`), `make lint-scoped`, `make fmt-check`, `make anti-drift`, `make doc-gate`, `make decisions-verify`.
- [x] 3.2 `make verify-ui-ocu-repeat SPEC=ocu-image-placeholder.e2e.ts REPEAT=5` with dev-bg stopped.
- [x] 3.3 The PR diff by the repository's formula stays at or under 400 lines; report the count.

## 4. Docs

- [x] 4.1 The decision record, as `design.md`, "Docs".
- [x] 4.2 The orchestrator archives this change in the PR and applies the spec delta.
