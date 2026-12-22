# Tasks

Risk packs:

- Concurrency / shared state / ordering: selected. The release callback and the send's `finally`. Covered by design.md "Why exactly one send" and cases G1–G3.
- Error handling / partial outputs: selected. Both error paths. Covered by G1 (rejected request), G2 (error answer), G3.
- Legacy compatibility: selected. Covered by the existing cases A–F5 and N1–N4, which pass unchanged.
- Documentation: selected (light). Decision record bullet.
- Other packs: not selected. No API, schema, auth, config or dependency change.

## 1. Red first

- [x] 1.1 Unit: change U8 and add U10 in `src/lib/components/chat/early-stop.test.ts` as design.md "Required evidence". Run on the unchanged `early-stop.ts`; save `.run/queue/1252/unit-red.log`. U8 fails on the missing callback; U10 fails on the missing method.
- [x] 1.2 Stub: `e2e/chat-send-fixtures.ts` can end a held completion in the two more ways of design.md "Required evidence", each logged as an `answer`. Existing callers are unchanged.
- [x] 1.3 Browser: add G1, G2, G3 to `e2e/stop-before-answer.e2e.ts`, reusing `stoppedSend`, `remount`, `deleteStopped`, `sendNow`, `carrying`. `sentOnce` expects one stop after the answer, so the G cases assert `stopsAfterAnswer(fx, 0)` equals `[]` themselves. Each case accounts for its console errors as design.md says. The file stays under 800 lines.
- [x] 1.4 Run G1–G3 on unchanged product code; save `e2e-red.log`. G1 and G2 fail at the assertion that Q is sent after the failure; G3 passes. If a case behaves otherwise, stop and report what the page does.

## 2. Fix

- [x] 2.1 `early-stop.ts`: `consume` and `failed` as design.md; doc comments updated.
- [x] 2.2 `Chat.svelte`: the release callback only. The file ends at 4675 lines (owner-approved for this change); `make fmt-check` passes.
- [x] 2.3 Green: `unit-green.log`; `e2e-green.log` (G1–G3); `e2e-repeat.log` (`--repeat-each=5`); `e2e-file.log` (the whole `stop-before-answer`, `empty-chat-id-writes`, `note-chat-draft` and `reasoning-effort` specs).
- [x] 2.4 G3's sensitivity: with `!earlyStop.failed(history) &&` taken out of the callback, G3 fails at "no completion request carries Q" (`g3-mutation-red.log`). Revert; `git diff -- src/lib/components/chat/Chat.svelte` shows the callback change only.

## 3. Verification

- [x] 3.1 `make test-frontend`, `make coverage-gate PART=frontend`, `make typecheck`, `make lint-scoped`, `make fmt-check`, `make anti-drift`, `make doc-gate`, `make decisions-verify`.
- [x] 3.2 `make verify-ui SHARD=i/3` for the shard that holds the changed spec, and `make verify-ui-ocu`.

## 4. Docs

- [x] 4.1 `docs/decisions/implemented/bug-fix/2026-12-21-stop-before-answer.md`: the #1245 bullet's sub-bullet on a failed send now says what the code does: every instance is told, and the release does not move the queue on while the page shows a failed reply as current. The line count sentence of the record is updated to 4675 with the owner's approval date.
- [x] 4.2 The PR body states the items design.md marks as not covered at runtime, the two stated limits of the proposal, and that items 2 to 4 of #1252 stay open.
