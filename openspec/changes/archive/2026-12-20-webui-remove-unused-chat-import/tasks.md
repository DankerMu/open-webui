# Tasks

## 1. Behaviour-preserving cleanup

- [x] 1.1 Before the change, record `grep -n updateChatById src/lib/components/chat/Messages/MultiResponseMessages.svelte` (exactly line 8) and `grep -rln updateChatById src | sort` (the other callers).
- [x] 1.2 Delete only line 8. Check that `git diff --numstat -- src` shows exactly `0 1 src/lib/components/chat/Messages/MultiResponseMessages.svelte` and no other path under `src/` (outside `src/` only `openspec/changes/webui-remove-unused-chat-import/` changes), and that the first grep of 1.1 now prints nothing.
- [x] 1.3 Check that `grep -rln updateChatById src | sort` equals the list from 1.1 minus this file.

## 2. Verification

- [x] 2.1 `make typecheck`: the error count stays at or below the ceiling (7600) and does not rise against `main`.
- [x] 2.2 `make lint-scoped` and `make fmt-check` pass.
- [x] 2.3 `make test-frontend` passes.
- [x] 2.4 `make anti-drift` passes.

## Risk packs

- Compatibility: no behaviour change; an unused import has no runtime effect, because the module `$lib/apis/chats` stays imported elsewhere in the bundle and has no import-time side effects this component relies on. Tasks 1.2–1.3 and 2.1–2.3.
- API/CLI, configuration, schema, authorization, concurrency, error handling, dependencies: not touched.

Equivalence / Light: there is no artificial red test. The issue's acceptance criterion is the grep of task 1.2, and the evidence that nothing else changed is the one-line numstat plus the unchanged gates. `make verify-ui` is not required: the markup does not change, so the UI is review-only.
