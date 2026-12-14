## Facts found before the work (2026-12-14, `main` `e7d70f2cf4`)

- **The failure.** CI run 49190743638 on head `7b14943936` failed two shards. Shard 3 failed at `e2e/ocu-skills.e2e.ts:402`, and shard 2 at `e2e/ocu-skill-display-name.e2e.ts:189`. Both failed in `checkErrors` (`e2e/agent-fixtures.ts:59`) on `Failed to load resource: the server responded with a status of 401 (Unauthorized)` for `/api/v1/chats/<chat id>`. The log does not record the method.
- **The page's requests after a reply** go to `/api/v1/chats/<id>`:
  - the save POST (`src/lib/components/chat/Chat.svelte:2620`);
  - the GET after a `chat:tags` socket event (`:1332`), since tags are generated in the background.
  - the controls autosave POST (`saveControls`, `Chat.svelte:3999`, scheduled by the 400 ms debounce at `:822-825`). The probe found this to be the request that races the delete: its 401 is followed by `[controls autosave] …` from `:4003`.

  For a deleted chat, both answer 401 at the ownership check (the GET at `backend/open_webui/routers/chats.py:1345`).

- **The cleanup sites** delete through the API the chat their page has open. There are six of them, covering seven cases:
  - `e2e/ocu-skill-display-name.e2e.ts:143`, in `withNamedSkill`, which the cases at `:168` and `:189` share;
  - `e2e/ocu-skill-display-name.e2e.ts:327`, the tool-calls case at `:235`. It creates its chat through the API and opens `/c/<id>`;
  - `e2e/ocu-skills.e2e.ts:323`, `:392` and `:432`;
  - `e2e/ocu-image-placeholder.e2e.ts:296`, which also opens an API-created chat.

  The last two kinds send no completion, so no save or tag follow-up is expected. Their page still has the chat open, though, so they get the same rule.

- **Helpers:**
  - `removeQuietly` (`e2e/ocu-skill-fixtures.ts:30-33`) accepts 200 or 404.
  - `admin(page)` (`e2e/ocu-auth.ts:51-54`) returns `page.request`, which is the browser context's `request` (`node_modules/playwright-core/lib/coreBundle.js:61361`, Playwright 1.63.0). It keeps working after the page closes.
  - `page.close()` swallows a target-closed error itself (`coreBundle.js:61850`).
- **Playwright's behaviour around a closed page:**
  - `collectErrors` (`e2e/agent-fixtures.ts:34-40`) records `pageerror` and console events of the page. A closed page emits none.
  - A failure screenshot of a closed page is skipped silently (`node_modules/playwright/lib/index.js`, `_snapshotPage`). The trace (retain-on-failure, with a screenshot per step) is kept.
  - These specs have no `afterEach` hooks. After `finally` they use only the `restore` result and `checkErrors` (or `errors`).
- **No unload prompt.** `beforeunload` is registered only by the Office leave guard (`src/lib/components/chat/office-leave-guard.ts:156`), and none of these cases uses it. `page.close()` does not run `beforeunload` by default.
- **Why close, not navigate or wait.**
  - **Navigating away is not used.** Once `page.close()` returns, Playwright emits no further event for the page. A `goto` would instead depend on Chromium's unload timing, and it runs the `pagehide` handlers (`src/routes/+layout.svelte:1043`, `:1156`) while the page is still observed.
  - **Waiting for the last request is not used either.** The number of requests after a reply varies: the save POST, plus a GET per `chat:tags` event. Waiting for one still leaves the later ones racing the delete.
- **No other spec has the race.** `agent-center` and `agent-publish` delete no chats. `ocu-video-switch` and `ocu-image-placeholder.e2e.ts:87` send messages but delete no chat.

## 1. Close the page before deleting a chat it has open

- [x] 1.1 **The helper.** Add `leaveChat(page: Page)` to `e2e/ocu-skill-fixtures.ts`. It awaits `page.close()`. Its comment says why: a request still in flight must not be logged against a deleted chat.
- [x] 1.2 **The call sites.** At each of the six sites, the page is closed before the chats are deleted. A failure of the helper must not skip the restore. The pattern:

  ```ts
  const left = await Promise.allSettled([leaveChat(page)]);
  restore = [...left, ...(await Promise.allSettled([...the existing deletes and restores...]))];
  ```

  - The existing `failed` rethrow then covers a failed close as well.
  - At `ocu-image-placeholder.e2e.ts:296`, the plain `await api.request.delete(...)` becomes:

    ```ts
    const left = await Promise.allSettled([leaveChat(page)]);
    await api.request.delete(...);
    if (left[0].status === 'rejected') throw left[0].reason;
    ```

    This is inside `finally` and before `expect(errors)`, so a failed close does not skip the delete.

  - Nothing else changes: the assertions, the restore list and the error checks.
  - If a case fails before its `finally`, the trace replaces its failure screenshot. Say so in the helper's comment.

- [x] 1.3 **Probe, required, temporary, logged and reverted.** The probe goes in the single-send case `e2e/ocu-skills.e2e.ts:261` and is logged to `.run/queue/1183/probe.log`.
  - **Record.** Log, with `page.on('request')`, the method and URL of every request to `/api/v1/chats/<uuid>` after the reply. This settles which request races.
  - **Hold.** Hold that request with `page.route(/\/api\/v1\/chats\/[0-9a-f-]{36}$/)`, and confirm it is held with `waitForRequest`. `page.request` does not pass through `page.route`.
  - **Branch A (old order): red.** Delete through the API, then `route.continue()`, then await the response and one console event. `checkErrors(0)` must go red on the 401.
  - **Branch B (new order): green.** Call `leaveChat(page)`, then delete. `checkErrors(0)` must pass. Swallow the `continue()` target-closed error in the route handler.
  - **Branch C (optional).** `goto('about:blank')`, then delete. Record what happens.
- [x] 1.4 **Gates.**
  - `make verify-ui-ocu-repeat SPEC=ocu-skills.e2e.ts REPEAT=10` passes.
  - `make verify-ui-ocu-repeat SPEC=ocu-skill-display-name.e2e.ts REPEAT=10` passes.
  - `make verify-ui-ocu` passes.
  - `make lint-scoped`, `make fmt-check` and `make typecheck` pass.
  - `make verify-ui` is not needed: `ocu-skill-fixtures.ts` is imported only by `ocu-*` specs, which the baseline config excludes.

## Risk packs

- **Concurrency / ordering**: selected. The race between the page's requests and the cleanup's delete is removed by closing the page before the delete. A request the server already received is answered to no page. Branches A and B of the probe prove the ordering.
- **Error handling**: not selected. Page and console errors raised before `finally` still fail the cases. A request after the reply that fails on its own is no longer observed; the proposal states that as a non-goal.
- **Everything else**: not selected. No product code is touched.
