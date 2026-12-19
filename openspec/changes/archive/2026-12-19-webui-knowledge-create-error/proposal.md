## Why

When `Knowledges.insert_new_knowledge` returns `None`, three routes answer 400 with `ERROR_MESSAGES.FILE_EXISTS`, "Uh-oh! This file is already registered. Please choose another file." (`backend/open_webui/constants.py:52`) (#1202):

- `POST /api/v1/knowledge/create` (`backend/open_webui/routers/knowledge.py:344-348`);
- `POST /api/v1/knowledge/external/knowledge/create` (`:907-908`);
- `POST /api/v1/knowledge/external/source/create` (`:970-973`), after it removes the connection it just added.

`insert_new_knowledge` draws a fresh uuid and returns `None` only when the database write fails; after (#1193) that transaction is rolled back. No file is involved and nothing is already registered, so the message sends an employee to the wrong fix.

**Owner decision (2026-12-18)**: file the issue and fix it in this round.

## What Changes

- `ERROR_MESSAGES.FILE_EXISTS` is replaced by `ERROR_MESSAGES.CREATE_KNOWLEDGE_ERROR = 'Oops! Something went wrong while creating the knowledge base. Please try again.'`, in the style of the other create failures, `CREATE_USER_ERROR` (`constants.py:43`) and `CREATE_API_KEY_ERROR` (`:92`). The "Uh-oh! … already registered" messages around `FILE_EXISTS` are the conflict class this change leaves.
  - The three routes answer it instead. They are its only users, and the test module is the only other reference (`grep -rn FILE_EXISTS src backend/open_webui`), so the old member goes in the same change rather than staying as dead code.
  - **Why a constant, not `ERROR_MESSAGES.DEFAULT('Error creating knowledge')`** as the Skill and tool routes do: `routers/knowledge.py` has 2388 lines and may not grow. At `:908` and `:973` the inline call makes a 127-column line, which ruff folds into three lines each.
- **Unchanged:** the status code (400); every other step of the three routes, including the connection rollback at `:971-972`; the frontend, which does not match the old text (no hit anywhere under `src/`, locale files included) and passes `detail` through (`src/lib/apis/knowledge/index.ts:24-30`).

## Triage

- **Issue type**: misleading error message, inherited (webui backend).
- **Fixture level**: compact. One constant and three call sites. One reviewer seat.
- **Selected risk packs**: legacy compatibility (status codes and the external connection rollback stay as they are).
- **Must preserve**: the 400 status at all three sites; the source create still removes the connection it added; `routers/knowledge.py` does not grow.

## Impact

- `backend/open_webui/constants.py`: one enum member replaced.
- `backend/open_webui/routers/knowledge.py`: three `detail=` arguments.
- `backend/open_webui/test/routers/test_resource_write_transaction.py`: the knowledge entry of `CREATE`, and two external route cases.
- A new capability, `webui-knowledge-create-error`.
