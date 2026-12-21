# Proposal

## Why

(#1230): two unrelated small cleanups, filed together on purpose.

1. **Four unused imports.** `backend/open_webui/models/prompts.py` imports `typing.Optional` (`:8`), `open_webui.internal.db.JSONField` (`:12`), and `sqlalchemy.delete` and `sqlalchemy.update` (`:19`). None of them is used: `uv run ruff check --select F401` reports all four. They are unchanged from upstream `2a960a5`. No gate catches them: `make lint` ignores F401, and `make lint-scoped` compares the count with a baseline that has the same four. No module imports any of these names from `open_webui.models.prompts`; `git grep` finds no such import.
2. **A dead `local:` check.** `e2e/reasoning-effort.e2e.ts` still checks for the legacy `local:` temporary-id prefix in two places:
   - the `beforeEach` completion stub (`:152`), `body.chat_id && !body.chat_id.startsWith('local:') ? body.chat_id : await createChat(...)`;
   - case (c) (`:576`), `requests.filter((r) => !r.chat_id || r.chat_id.startsWith('local:'))`.

   The app now creates only `temporary:` ids (`src/lib/utils/chatId.ts:1`, `createTemporaryChatId`), so the `local:` clause never matches. It suggests the stub tells temporary ids apart from saved ids, which it does not: it passes any id through. That invites the wrong fix, swapping `local:` for `temporary:`. Such a swap would make the stub create a saved chat for a temporary request and break case (g), which relies on a temporary id being answered with itself.

## What Changes

- Remove the four names from the import lines in `prompts.py` (`ruff check --select F401 --fix`). No other line changes.
- In the stub, use `body.chat_id ? body.chat_id : await createChat(...)`, with a comment that a temporary id is answered with itself, as the backend does.
- In case (c), use `requests.filter((r) => !r.chat_id)`.

## Capabilities

No new or modified capabilities. The change is a cleanup with no behaviour change, so it uses `skip_specs: true`.

## Out of scope

- Other upstream F401 findings in `backend/`.
- The legacy `local:` acceptance in `src/lib/utils/chatId.ts` and `backend/open_webui/utils/chat_id.py`, which old sessions may still need.

## Impact

- Issue type: chore (cleanup)
- Upstream suggested level: absent (the issue gives size S).
- Fixture level: compact (one reviewer seat). There is no behaviour change, but an e2e stub that other cases depend on is touched. Legacy compatibility is selected, and the contract lists it as an expanded trigger. That pack covers only the shared test stub's consumers here (case (g) and the other cases in the file). The product's own `local:` acceptance in `chatId.ts` and `chat_id.py` is untouched, so no runtime legacy behaviour changes. Compact is enough.
- Blast radius: three import lines in one model module, plus two expressions in one e2e file. `prompts.py` shrinks in ruff findings, not in lines.
- Risk packs: Legacy compatibility (case (g) and the other cases that use the stub). Reasons are in `tasks.md`.
- Must preserve:
  - The prompts model behaviour and its tests.
  - The stub answers a temporary id with itself and creates a chat only when no id is sent.
  - Cases (c) and (g) and the rest of `reasoning-effort.e2e.ts` pass.
- Evidence floor:
  - ruff F401 on `prompts.py`: 4 findings before, 0 after.
  - `make lint-scoped` passes.
  - The backend module that imports `open_webui.models.prompts` passes.
  - `grep -c "local:" e2e/reasoning-effort.e2e.ts` gives 0.
  - The whole `reasoning-effort.e2e.ts` file passes.
