# Tasks

## Risk packs

- Selected concurrency and shared state. Delayed events and saves cross chat boundaries. Verify 1.1, 1.2, 2.1.
- Selected error handling. Late read failures must leave the new chat usable. Verify 1.2.
- Selected legacy compatibility. Existing chat, note and event consumers must continue working. Verify 1.3, 2.1 and 3.1.
- Selected documentation. Record the audit and evidence in 2.2.
- No public API, config, file IO, schema, permission or release changes. The browser consumes the existing events and caller's data. No new resource queues, retries or discovery.

## 1. Browser evidence

- [x] 1.1 Hold title list and tag row reads separately in Playwright. Switch X to Y, prove consumption after Y loads, and assert Y's URL, title and messages. Cover equal and distinct message IDs. Check a subsequent real full-history save for Y including the entire map and absence of X content. Show red on the original code then green.
- [x] 1.2 Prove Y retains its own row independently of its messages. Delay and reject the title and tag requests separately, check Y and account for expected errors precisely. Exercise a failed global tag read if the event handles it separately.
- [x] 1.3 Prove same-chat title/list and row/global tag refresh, a note history title update, and ordinary message edits. Use positive synchronization and existing fixtures. Keep the #1273 regression suite.

## 2. Fix and document

- [x] 2.1 Update Chat.svelte as designed. Check each sibling continuation, guard analogous stale writes and preserve existing effects. Keep at or below 4671 lines. Reuse test helpers. Pair any new production module with unit tests.
- [x] 2.2 Write a bug-fix decision record with sibling audit, red/green evidence and limitations. Check the 400-line CI diff budget.

## 3. Verify

- [x] 3.1 Run focused Playwright via the baseline harness, make test-frontend, make typecheck, make lint-scoped, and make verify-ui across all three CI shards. Check screenshots, error assertions and cleanup. Run make coverage-gate PART=frontend if adding production modules.
- [x] 3.2 Run strict OpenSpec validation, archive with the protected-branch PR, check format, make anti-drift, make doc-gate and make decisions-verify.
