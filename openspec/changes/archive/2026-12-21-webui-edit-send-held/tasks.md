# Tasks

## 1. Red first

- [x] 1.1 Add cases to `e2e/stop-before-answer.e2e.ts`. Reuse the file's fixture, its stub (which mirrors `main.py:1114`) and its helpers; do not copy them.
  - (D1) Existing chat:
    1. Open a chat that already has its id: `createChat`, then `/c/<id>`. Its `u1`/`a1` are done, and `u1` has Edit. Do not use a chat adopted by a first answer: the stub sends no socket events, so that reply keeps generating and S1 would only queue.
    2. Hold the next completion, send S1 and press Stop.
    3. Before S1's answer, click Edit on an earlier user message, type new text and press Send (`#confirm-edit-message-button`).
    4. Assert all of the following:
       - no completion request goes out during the hold;
       - no new user message appears, so the message count is unchanged;
       - the editor is still open with the typed text.
    5. Release S1's answer, then wait until its answer-time stop entry has a response `status`. `held` clears only after `await stopChat` and the `consume` in `finally`.
    6. While the editor is still open, retry clicking `#confirm-edit-message-button` (for example with `expect(...).toPass`) until the editor closes. Assert all of the following:
       - exactly one completion carrying the edited text goes out, with the chat id;
       - `stopsAfterAnswer(fx, 0)` equals `[C]`, the single answer-time stop (the Stop click sends its own `stopChat` first);
       - no new stop-chat entry appears in the 1 s after the edit's completion.
  - (D3) Follow-up prompt in an existing chat:
    1. Turn on `keepFollowUpPrompts` per page with the settings GET route, as C2 does.
    2. Give `a1` follow-ups, either by seeding them through `createChat` or by routing the chat GET.
    3. Run D1 steps 2–3, but click a follow-up instead of Edit.
    4. Assert that no completion goes out during the hold.
    5. Do D1 step 5. Then click the follow-up again, retrying with `toPass` until a completion goes out. Assert exactly one completion carrying the follow-up text, with the chat id.
    6. If the stub cannot show follow-ups, say so in the report and cover D3 by code reading. Do not weaken D1 or D2.
  - (D2) New chat:
    1. Hold the first completion and send S1. Do not press Stop.
    2. Click Edit on S1, type new text and press Send.
    3. Assert all of the following:
       - no second completion goes out before S1's answer;
       - `fx.created` has length 1;
       - the editor keeps the text.
- [x] 1.2 Run D1, D2 and D3 (if built) on unchanged `main` and save the output as `.run/queue/1239/e2e-red.log`.
  - D1 must fail at "no completion during the hold".
  - D2 must fail at "no second completion before S1's answer".
  - D3 must fail at "no completion during the hold".
  - If either case passes, or fails for another reason, stop and report.

## 2. Fix

- [x] 2.1 Add `waits` to `early-stop.ts` with a unit test in `early-stop.test.ts`, red first (`unit-red.log`). Cover these cases:
  - held;
  - unnamed;
  - neither;
  - an id present and nothing stopped.
- [x] 2.2 Wire the prop as `proposal.md` says:
  - fold `setInputText` in `Chat.svelte`;
  - add the `held` prop;
  - pass it through `Messages` and `Message`;
  - guard `editMessageConfirmHandler` in `UserMessage`;
  - guard `submitMessage` (`Chat.svelte:3821`) with `if (earlyStop.waits($chatId, history)) return; // (#1239)` on one line.

  `Chat.svelte` must stay at 4673 lines or fewer. Run `npx prettier --check` on every changed file.

- [x] 2.3 Get these green:
  - the unit test (`unit-green.log`);
  - D1, D2 and D3 if built (`e2e-green.log`);
  - D1, D2 and D3 if built, with `--repeat-each=5` (`e2e-repeat.log`);
  - the whole file (`e2e-file.log`).

## 3. Verification

- [x] 3.1 Run these and save the logs under `.run/queue/1239/`:
  - `make test-frontend`;
  - `make typecheck` (ceiling 7588, not raised);
  - `make lint-scoped`;
  - `make fmt-check`;
  - `make verify-ui SHARD=i/3` for the spec's shard, found with `--list --shard`;
  - `make verify-ui-ocu`.

  Then run `make dev-stop`. Write nothing under `docs/` or `.run/` during a browser run, and send Playwright `--output` to the scratchpad.

- [x] 3.2 Add a bullet to `docs/decisions/implemented/bug-fix/2026-12-21-stop-before-answer.md`: Edit then Send waits while `earlyStop.waits` (#1239). Then run `make doc-gate` and `make decisions-verify`.

## Risk packs

- **Concurrency / shared state / ordering.** Selected: a resend racing the answer-time chat-wide stop, and a second first send. Covered by D1 (stop count and ordering), D2 (`fx.created`) and D3 (the follow-up click), or by code reading if D3 cannot be built.
- **Legacy compatibility / examples.** Selected: Edit then Send and Save outside the window, and the earlier cases. Covered by the whole file plus `make verify-ui-ocu` and the shard.
- **Error handling / partial outputs.** Not selected: no new failure path. The typed text is kept, and D1 and D2 assert it.
- **Auth / permissions / secrets.** Not selected.
- **Public API / CLI / script entry.** Not selected.
- **Config / project setup.** Not selected.
- **File IO / path safety / overwrite.** Not selected.
- **Schema / columns / units / field names.** Not selected.
- **Resource limits / large input / discovery.** Not selected.
- **Release / packaging / dependency compatibility.** Not selected.
- **Documentation / migration notes.** Selected (light): the 3.2 bullet.
