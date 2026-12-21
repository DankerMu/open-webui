# Tasks

## 1. Red first

- [x] 1.1 In `e2e/stop-before-answer.e2e.ts`, add the following cases. Reuse the file's fixture, its stub (which mirrors `main.py:1114`) and its helpers; do not copy them.
  - (C1) **Send now.**
    1. In a new chat on `/`, hold the first completion and send S1.
    2. Send S2; it is queued.
    3. Press the queued item's "send now" button (`MessageInput/QueuedMessageItem.svelte:98`).
    4. Assert that no completion request carrying S2 goes out while S1 is held.
    5. Release S1's answer. The stub sends no socket events, so S1's reply never finishes. After the answer, move the queue on with a Stop (as A8 does) or by pressing "send now" again.
    6. Assert all of these:
       - exactly one S2 completion goes out, and it carries the adopted chat id `fx.created[0]`;
       - `fx.created` has length 1;
       - no completion after the first lacks `chat_id`.
         The queue moving on at the reply's end (the socket done handler, `:2879`) has no case. It is covered by code reading only.
  - (C2) **Queue turned off.**
    1. Turn off the message queue per page, never in the shared server settings. Spec files run in parallel on one seeded admin, `reasoning-effort.e2e.ts` relies on the queue, and `settings/update` replaces `ui` whole.
       - Use `page.route('**/api/v1/users/user/settings*')`: call `route.fetch()`, then merge `ui.enableMessageQueue: false` into the real settings (the key is from `common/InterfaceSettings.svelte:764-767`).
    2. Follow C1 steps 1–2, sending S2 from the composer instead of pressing "send now".
    3. Follow C1 steps 5–6, and assert the same.
  - (C3) **After adoption.**
    1. In a chat that already has its id (adopted, or `/c/<id>`), with a reply still generating, press "send now" on a queued message.
    2. Assert that a stop by chat id goes out, then S2 is sent at once with the chat id, before the generating reply finishes.
    3. (C3b) The same with the queue turned off (C2's route): sending S2 from the composer after adoption gives a stop by chat id, then S2 at once with the chat id.
    4. If the stub cannot keep a reply generating after adoption, say so in the report and cover C3 by code reading instead. Do not weaken C1 or C2.
- [x] 1.2 Run C1 and C2 on unchanged `main` and save the output as `.run/queue/1236/e2e-red.log`. Each must fail because a completion without `chat_id` (S2) goes out before S1's answer. If either passes, or fails for another reason, stop and report.

## 2. Fix

- [x] 2.1 `Chat.svelte`:
  - In `early-stop.ts`, add `unnamed(chatId, { messages })`, true when `chatId` is empty and a pending id is in `messages`. Add its unit test in `early-stop.test.ts`; it is red before the predicate exists. Cover four cases: an empty id with a pending id, an empty id with nothing pending, an id with a pending id, and an empty id after `consume`.
  - Change the two lines exactly as `proposal.md` gives them: `:2528` and `:3181`.
  - Keep the net line change at 0, as `proposal.md` says.
- [x] 2.2 Run `npx vitest run src/lib/components/chat/early-stop.test.ts` and save the red output (`unit-red.log`) and the green output (`unit-green.log`). Then get these green:
  - C1, C2, C3 and C3b (`e2e-green.log`);
  - C1, C2, C3 and C3b with `--repeat-each=5` (`e2e-repeat.log`);
  - the whole `stop-before-answer.e2e.ts` (`e2e-file.log`).

## 3. Verification

- [x] 3.1 Run `make test-frontend`, `make typecheck` (the ceiling is 7588; do not raise it), `make lint-scoped`, `make fmt-check`, and `make verify-ui SHARD=i/3` for the shard holding the spec (find it with `npx playwright test --list --shard=i/3`). Save the logs under `.run/queue/1236/`, then run `make dev-stop`. Write nothing under `docs/` or `.run/` paths Vite watches while a browser run is in progress. Use `--output` in the scratchpad for Playwright output.
- [x] 3.2 Add a bullet to the decision record `docs/decisions/implemented/bug-fix/2026-12-21-stop-before-answer.md`: "send now" and the no-queue send wait for the chat id (#1236). Then run `make doc-gate` and `make decisions-verify`.

## Risk packs

- **Concurrency / shared state / ordering.** Selected. A second send racing a first send that has no id yet. Covered by C1, C2 and the `fx.created` count.
- **Legacy compatibility / examples.** Selected. Covered by C3, C3b, the `design.md` state table, and the whole #1229 file: post-adoption behaviour, and the early-Stop hold.
- **Error handling / partial outputs.** Not selected. No new failure path; the failed-first-send case is out of scope.
- **Auth / permissions / secrets.** Not selected.
- **Public API / CLI / script entry.** Not selected.
- **Config / project setup.** Not selected. The queue setting is read, not changed.
- **File IO / path safety / overwrite.** Not selected.
- **Schema / columns / units / field names.** Not selected.
- **Resource limits / large input / discovery.** Not selected.
- **Release / packaging / dependency compatibility.** Not selected.
- **Documentation / migration notes.** Selected (light). The decision-record bullet in 3.2.
