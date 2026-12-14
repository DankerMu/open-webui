## Why

OCU browser cases delete their chat through the admin API in `finally` while the chat page still has it open (#1183).

- **The race.** After a reply the page still requests `/api/v1/chats/<id>`: the save POST (`Chat.svelte:2620`), the controls autosave POST (`:3999`, debounced at `:822-825`; the probe found this one racing the delete), or the GET after a `chat:tags` socket event (`:1332`). If the request reaches the route after the delete, the chat is gone at the ownership check, and the route answers 401 (`routers/chats.py:1345` for the GET, `update_chat_by_id` for the POST).
- **Why it fails the case.** The browser logs every 4xx resource load as a console error. `collectErrors` counts that error, so `checkErrors(0)` fails.
- **Where it was seen.** On PR (#1182)'s first CI run, a harness-only change, two of three OCU browser shards failed this way: `e2e/ocu-skills.e2e.ts:402` and `e2e/ocu-skill-display-name.e2e.ts:189`.
- **Why the client cannot fix it.** No client change can silence the browser's own resource-error line, so (#1179) does not fix this.

## What Changes

- **A helper.** `e2e/ocu-skill-fixtures.ts` gains `leaveChat(page)`, which awaits `page.close()`.
  - Once `close()` returns, Playwright emits no further event for the page, so a request still in flight cannot be logged against a deleted chat.
  - The page's API context is still usable for the cleanup that follows: `page.request` is the browser context's own.
- **Where it runs.** Each case that deletes, through the API, a chat its page has open calls `leaveChat(page)` in `finally`, before the delete. There are six such cleanup sites covering seven cases (see tasks.md).
- **Unchanged.** A failure of `leaveChat` does not skip the restore, and every case still checks its errors afterwards.
- **No product code changes.**

## Triage

- **Issue type**: bugfix (test flake).
- **Fixture level**: compact, overriding the contract's expanded for concurrency. This is an ordering problem inside the test harness and touches no product state.
- **Upstream suggested level**: absent.
- **Selected risk packs**: concurrency / ordering.
- **Must preserve**:
  - every assertion of the affected cases;
  - the restore of their fixtures, even when one step fails;
  - each case still fails on a page or console error raised before its cleanup.
- **Non-goal**: a request still in flight after the reply that itself fails, for example a save answered 500, is no longer observed. Before this change it was observed only by chance.
- **Evidence floor**: a deterministic probe, logged and reverted; `make verify-ui-ocu`; repeated runs of the two specs.
- **Blast radius**: three spec files and one fixture file under `e2e/`, all OCU (`ocu-skill-fixtures.ts` is imported only by `ocu-*` specs). `design.md` is omitted.

## Capabilities

### New Capabilities

- `e2e-chat-cleanup`: browser cases close the page before deleting a chat it has open.

## Impact

- `e2e/ocu-skill-fixtures.ts`
- `e2e/ocu-skills.e2e.ts`
- `e2e/ocu-skill-display-name.e2e.ts`
- `e2e/ocu-image-placeholder.e2e.ts`
