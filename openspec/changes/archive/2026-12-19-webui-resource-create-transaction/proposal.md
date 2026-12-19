## Why

Creating a calendar, channel, note or prompt commits the new row first and writes its access grants afterwards, in a second transaction (#1200). When the grant write fails, the row stays without the requested grants, while the client is told the create failed. For a prompt the command then stays taken.

- Calendar: `insert_new_calendar` (`backend/open_webui/models/calendar.py:343-363`) commits at `:360`, then writes the grants at `:361-362`.
- Channel: `insert_new_channel` (`backend/open_webui/models/channels.py:343-377`) commits the channel and its memberships at `:375`, then writes the grants at `:376`.
- Note: `insert_new_note` (`backend/open_webui/models/notes.py:167-187`) commits at `:185`, then writes the grants at `:186`.
- Prompt: `insert_new_prompt` (`backend/open_webui/models/prompts.py:112-175`) commits at `:134`, then writes the grants at `:136-141`.

The same defect was fixed for knowledge, Skills and tools in (#1193) (PR #1195), and for models in (#1107). The four files are inherited from upstream v0.11.3 unchanged (`git diff --stat 2a960a5 HEAD` is empty for them).

**Owner decision (2026-12-18)**: file the issue and fix it in this round.

## What Changes

- Each of the four inserts adds its row (for a channel, also its memberships), stages the grants with `AccessGrants.set_access_grants(..., db=db, commit=False)`, and commits once. That is the order of PR #1195.
- **Error handling stays as each function has it today.**
  - Calendar, channel and note have no `try`. A failed grant write still raises out of the function. Nothing was committed, so closing the session discards the row. The routes answer as today: calendar 500 (no `try` in `routers/calendar.py:112-134`), channel 400 `DEFAULT` (`routers/channels.py` `create_new_channel` and the DM create, both in a `try`), note 400 `DEFAULT` (`routers/notes.py:230-245`).
  - Prompt keeps its `try`. Its `except` gains `await session.rollback()` before the existing log and `return None`, so the route still answers 400 `DEFAULT`.
- **This departs from the issue's solution direction** (rollback, log, return `None` in every insert). Calendar, channel and note keep raising, because that keeps every route's answer code, needs no change to the calendar and note routes that dereference the result, and keeps `models/calendar.py` and `models/channels.py` from growing past their ratchet. The rollback still happens: nothing is committed before the single commit.
- **Unchanged:**
  - the prompt's first history entry and its `version_id` commit, which run after the row and grants commit. If `create_history_entry` fails, the row and grants stay, the route answers 400 and a retry answers `COMMAND_TAKEN`. That is today's behaviour and out of scope;
  - the update functions of these four resources;
  - `insert_new_event` and `insert_webhook`, which write no grants;
  - every answer code and detail.

- **A refactor beyond the issue (owner decision 2026-12-19).** The four model files enter the duplicate-code gate's scope for the first time, which pushes it to 3.01% against 3%. `get_events_by_range` and `search_events` in `models/calendar.py` share one 20-line block that loads attendees and builds the responses. It becomes one private method, with route regression tests for both.

## Triage

- **Issue type**: data integrity, inherited (webui backend).
- **Fixture level**: standard. Four inherited model files change the same way, two of them over the 800-line ratchet. Two reviewer seats: backend and shared files.
- **Selected risk packs**: legacy compatibility (the answer codes and the success path stay as they are) and data integrity (no row without its grants).
- **Must preserve**:
  - the success path of each create: the row, the grants and the returned model as today;
  - for a calendar created without `access_grants`, no grant write, as today (`:361`);
  - every create route's status and detail on failure;
  - the DM create's success path and the built-in note tool (`tools/builtin.py:1329`);
  - `models/calendar.py` (878 lines) and `models/channels.py` (1009 lines) do not grow; `models/prompts.py` and `models/notes.py` stay at or under 800.

## Impact

- `backend/open_webui/models/calendar.py`, `channels.py`, `notes.py`, `prompts.py`: the four insert functions; in `calendar.py` also the shared event response block of `get_events_by_range` and `search_events`.
- A new route test module, `backend/open_webui/test/routers/test_resource_create_grants.py`.
- A new capability, `webui-resource-create-transaction`.
