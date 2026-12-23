# Design

**Change surface**

- `src/lib/components/chat/early-stop.ts`: a new exported function, next to `markRepliesDone` and `failReplies`:

  ```ts
  export function endInterruptedReplies(messages: Messages, waits: (message: Message) => boolean) {
  	for (const message of Object.values(messages))
  		if (message?.role === 'assistant' && !message.done && !waits(message)) message.done = true;
  }
  ```

- `src/lib/components/chat/Chat.svelte`, `loadChat` only, in the branch taken when the chat has no pending task or the current reply is complete. The lines that end the current reply are replaced:

  ```js
  // No active task: every reply that is not done was interrupted (#1266)
  if (!pendingTaskIds.length) endInterruptedReplies(history.messages, messageHasPendingAskUser);
  ```

  The old lines acted only when the current reply was not done, which in that branch means there was no pending task id; the new condition says so directly.

- `src/lib/components/chat/early-stop.test.ts`: U14.
- `e2e/unnamed-chat-send.e2e.ts`: R1 and R2. The file stays under 800 lines.
- `constraints.yaml`: `baseline.counts.typecheck_errors` 7568 → 7565 (own commit; required by `scripts/typecheck-ratchet.sh` and `docs/agents/enforcement-baseline.md` in the same PR).
- Docs: see "Docs".

**The measured form** is `.run/queue/1266/probe-fix.diff` (applied, measured, then removed; the tree is clean): `Chat.svelte` 4675 lines after prettier (limit 4675: the import grows to several lines, the replaced block shrinks); `early-stop.ts` 170 lines; `make typecheck` reports 7565 and asks for the lower ceiling (`probe-typecheck.log`). The exact form is the implementer's; the behaviour and the limits are not.

**Must preserve**

1. A chat with an active task: replies that are not done stay as they are, the task ids are set, Stop shows (R2; measured the same on `main` and with the form, `probe2-main.log`, `probe2-fix.log`).
2. The current reply of a chat with no task ends, as before (U14 first row; the existing cases that leave a chat and return).
3. A reply with a pending `ask_user` call is not ended (U14 row e; `messageHasPendingAskUser` is passed as `waits`; it reads only `role` and `output`, so it works for a reply that is not current).
4. A reply that is done, a reply with content and done, and user messages are not touched (U14).
5. The first pass of `loadChat` ("mark all non-current assistant messages as done" for replies whose `done` is not `false`) is not changed.
6. The stale-load check (`taskIds !== activeTaskIds` returns) still runs before the new call.
7. P1–P6 and C1–C5 of `e2e/unnamed-chat-send.e2e.ts` and the six other send specs pass unchanged.

**Must change**

- A chat loaded with no active task shows no reply as generating, in any column and at any depth.

**Governing invariant**

After `loadChat`, a reply is not done only if the chat has an active task or the reply has a pending `ask_user` call.

**Sibling surfaces**

- **The readers of a reply's `done`:** the loading cursor and the buttons of `ResponseMessage.svelte`; the group's action bar of `MultiResponseMessages.svelte` (shown when every column is done); `earlyStop.busy` and the composer's Stop (the current reply). After the change the other column gets its buttons and the action bar shows (measured, `probe-fix.log`).
- **A reply paused for a tool approval** (`pause_for_tool_approval`, `backend/open_webui/utils/middleware.py`): saved as not done with a pending call that is not `ask_user`; its task ends, the backend sends `chat:active` false, and the page calls `loadChat`. `messageHasPendingAskUser` does not match it. On `main` the current reply in that state is ended by the old line; a column that is not current stayed pending. With the change every such column ends, as the current one. The approval buttons do not depend on `done` (`ConsecutiveDetailsGroup.svelte`, `StructuredOutputRenderer.svelte`). Decision and reason: proposal, "Decisions". U14 row h pins that a pending call other than the one `waits` accepts does not keep a reply.
- **The callers of `loadChat` on a page that already shows the chat** (the `chat:active` false handler, the compaction result, an answered question): the mutation is in place and `loadChat` assigns nothing after it, as with the old line. Stated limit; not changed.
- **The note chat panel** loads through the same `loadChat`; it gets the rule.
- **`getTaskIdsByChatId` failing** gives an empty list (existing catch): the replies end, as the current one does today (stated limit).
- **Rows from other paths:** a tab closed while several columns generate leaves `done: false` only until the backend's tasks end and save; if the backend died, the rule now ends every column on load, not only the current one.
- **The save of (#1260) and (#1264)** is not changed. The stated limit "the saved row can keep a pending reply" of the record of (#1260) is closed on the load side.

**Evidence**

Unit, `early-stop.test.ts`, U14, one history per row, `waits` a stub:

| #   | Message                                                                                 | `waits`     | After                      |
| --- | --------------------------------------------------------------------------------------- | ----------- | -------------------------- |
| a   | assistant, `done: false` (the current reply)                                            | false       | `done: true`               |
| b   | assistant, `done: false`, another column of the same parent                             | false       | `done: true`               |
| c   | assistant, `done: false`, further up (it has a child)                                   | false       | `done: true`               |
| d   | assistant, `done` not set                                                               | false       | `done: true`               |
| e   | assistant, `done: false`                                                                | true        | unchanged                  |
| f   | assistant, `done: true`, with content                                                   | (not asked) | unchanged                  |
| g   | user message                                                                            | (not asked) | unchanged, no `done` added |
| h   | assistant, `done: false`, with a pending call `waits` does not accept (a tool approval) | false       | `done: true`               |

`waits` is a `vi.fn`: rows f and g assert it was not called (the role and `done` checks come first).

Red: U14 fails before the function exists (`unit-red.log`).

Browser, `e2e/unnamed-chat-send.e2e.ts`. State: two stub models; a first send stopped before its answer; the answer is an error body (P5's state); then a message from the composer, which saves the chat and holds the completion (the stub never lets it reach the backend). The saved row then holds both new replies with `done: false` (the case reads it back). Then the page is reloaded on `/c/{id}`.

| Case | Extra                                                | `main` after the reload                                                                                             | With the change                                                                                                                        |
| ---- | ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| R1   | none                                                 | the last column ended; the other column shows the loading cursor and no Regenerate button; the action bar is hidden | both columns ended: no loading cursor, each has its Regenerate button; the action bar (`#merge-response-button`) shows; Stop is hidden |
| R2   | `GET /api/tasks/chat/{id}` answered with one task id | both columns show the loading cursor; Stop shows                                                                    | the same                                                                                                                               |

- **Red on unchanged code:** R1 fails at "the other column has ended". R2 passes before and after (must preserve 1).
- R1 stands for the issue's first way. The cases wait on conditions (the URL, the reply elements), not on fixed times.
- The loading cursor is the `.animate-pulse` element inside the reply's `#message-{id}`; the ids come from the request's `message_ids`.
- **After the reload** the held completion request of the first page is gone. If the reload logs console errors, the case accounts for exactly those before `sendLog` checks the rest, as `failureLogged` does; it does not ignore others.
- Sources of the measured steps: `.run/queue/1266/probe-main-spec.ts.txt`, `probe2-spec.ts.txt`; logs `probe-main.log`, `probe-fix.log`, `probe2-main.log`, `probe2-fix.log`.

**Docs**

- New decision record `docs/decisions/implemented/bug-fix/2026-12-23-load-ends-interrupted-replies.md`: the problem, the rule, why at the load and only with no task, the stated limits, `## Alternatives considered` (end or drop the replies at the save; end only the columns of the current reply; save the repaired chat back).
- `docs/decisions/implemented/bug-fix/2026-12-22-unnamed-chat-send.md`: a cross-link at the limit "The saved row can keep a pending reply": ended on load since (#1266). The text stays as written.

**Non-goals**

- Changing what the save of (#1260) stores; saving the repaired chat; read-only and shared views; the first pass of `loadChat`.

**Review focus**

1. Is there a chat with an active task whose replies the new call ends (the condition, the order with the stale-load check)?
2. Is any reply ended that the old code kept on purpose (a pending ask-user, a reply of a temporary chat, the note chat panel)?
3. Does the page show the result (the mutation is in place: is it followed by an update the page sees)?
4. Is the decision on a reply paused for a tool approval right against the backend's pause and the page's approval controls?

## After review round 1 (fix pass 1)

The form above changed in two ways. The decision record holds the final form.

- **The load ends only the replies it found.** The first form read the page's `history` after the await of the task read. A chat opened on the same page meanwhile, or a send, changes that history during the read; `main` acted only on a message captured before it. Measured (`.run/queue/1266/probe3-main.log`, `probe3-head.log`, `probe3-fix.log`): a load of chat X that waits for its read, then chat Y (with an active task) opened from the sidebar; on `main` Y shows as generating, with the first form Y's reply was ended and Stop was hidden, with the fix Y shows as generating. `loadChat` now takes `const loaded = { ...history.messages }` before the read and passes it. Browser case R3.
- **The condition is in the helper.** `endInterruptedReplies(loaded, taskIds, waits)` does nothing when `taskIds` is not empty; the call has no condition around it. R2 takes the unchanged branch (tasks and a current reply that is not done), so the first form's condition had no case. Unit row i (a task id, replies that are not done: nothing changes), red with the line removed.
- **Stated limit, restated:** a load from another tab in the moment before a send's tasks are registered ends every column of the send (`main` ended only the current one). This holds for any send in a chat that has an id, not only for the approval resume.
