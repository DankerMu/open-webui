---
id: 2026-12-23-load-ends-interrupted-replies
title: A loaded chat shows no reply as generating without a task
kind: bug-fix
status: implemented
date: 2026-12-23
supersedes: none
references: 'https://github.com/DankerMu/open-webui/issues/1266; openspec/changes/archive/2026-12-23-webui-load-ends-interrupted-replies; docs/decisions/implemented/bug-fix/2026-12-22-unnamed-chat-send.md'
---

# A loaded chat shows no reply as generating without a task

## Problem

Since (#1260) a send under an existing message in a chat without an id saves the chat first. The save stores the history on the page. That history already holds the send's replies with `done: false`. The send may then never reach the backend's own save. The user may reload or leave, or the request may fail before the backend processes it. The chat row then keeps those pending replies (#1266).

`loadChat` (`src/lib/components/chat/Chat.svelte`) ended only the current reply when the chat had no active task. Every other reply that was not done stayed pending for good. The pass that marks the other replies done skips `done === false`.

Measured on `main` with two stub models. After the save and a reload, the saved row held both columns with `done: false`. The current column ended. The other column kept its loading cursor and had no buttons. The group's action bar ("Merge Responses") was hidden. The composer still sent.

## Decision

Decided by the orchestrator under the owner's delegation. Revisable.

- **The rule.** When a chat is loaded and has no active task, every reply that is not done ends, not only the current one. A reply with a pending `ask_user` call is kept, as before. `endInterruptedReplies(loaded, taskIds, waits)` in `src/lib/components/chat/early-stop.ts` holds the rule. `loadChat` calls it with `messageHasPendingAskUser` as `waits`, in place of the lines that ended the current reply. It runs after the stale-load check.
  - The load takes the messages it found before it reads the task ids. It ends only those.
  - The helper takes the task ids. It does nothing when there is one.
  - Why: the page's history can change during the read. Another chat can be opened on the same page. A send can add replies. `main` acted only on a message it captured before the read.
- **Fix at the load, not at the save.** A rule at the load covers a row left by any path. That includes the save of (#1260), a continuation's save, a tab closed while several columns generate, and rows that exist already.
- **Only with no active task.** With a task, a column that is not current can still be generating. Ending it would show its buttons while its stream runs. With a task nothing changes: the replies stay as they are and take the task's stream.
- **The fix is not saved.** The load ends the replies on the page. The row keeps `done: false` until something else saves the chat. Every load ends them again.
- **A reply paused for a tool approval ends like any other.** In approval mode the backend saves the reply as not done with a pending call that is not `ask_user`. Its task ends (`chat:active` false). The page then loads the chat only when two things hold. The paused reply's task was the chat's last task. The reply is the pending leaf that the event names. In a send to several models, one column can pause while another still runs. When the other ends, the live page does not reload. The paused column ends at the next load. On `main` the load already ended the current reply in that state. Its approval buttons still showed; they do not depend on `done`. A column that was not current stayed pending. It now ends too, so every column is treated as the current one already was. Widening the exception to approvals would change the current reply's behaviour. Two consequences follow.
  - A column ended at the pause stays done while its resumed stream runs. It shows its buttons until the stream ends. The current reply behaves the same way today.
  - A load in the moment before a send's tasks are registered ends every column of the send. This is not special to the approval resume. For any send in a chat that has an id, the backend saves the replies as not done a moment before it registers their tasks. A load from another tab in that instant ends every column of the send. `main` ended only the current one. This is by code reading and not probed.
- **The typecheck ceiling falls in this PR.** The change removes three svelte-check errors (7568 to 7565). The ratchet (`scripts/typecheck-ratchet.sh`) requires the lower ceiling in `constraints.yaml` in the same PR.

Unit row U14 in `early-stop.test.ts` has nine histories. Rows a–h pass an empty task list. The current reply, another column, a reply further up and a reply with `done` not set end. A reply that `waits` accepts is kept. A finished reply and a user message are not touched, and `waits` is not asked about them. A reply with a pending call that `waits` does not accept (a tool approval) ends. Row i passes one task id. Its current reply and another column are not done. Nothing changes, and `waits` is not asked. U14 failed before the function existed. Row i failed with the line `if (taskIds.length) return;` removed.

Browser cases R1, R2 and R3 are in `e2e/unnamed-chat-send.e2e.ts`. R1 and R2 start from P5's state: two models, a first send stopped before an error answer. A message from the composer then saves the chat, and the stub holds its completion. The case reads the saved row back: both new replies are not done. Then the page reloads on the chat.

| Case | Extra                                         | With the change                                                                |
| ---- | --------------------------------------------- | ------------------------------------------------------------------------------ |
| R1   | none                                          | both columns ended, each with Regenerate; the action bar shows; Stop is hidden |
| R2   | the chat's task read answers with one task id | both columns show the loading cursor; Stop shows; the same as on `main`        |

On unchanged code R1 failed at "the other column has ended". R2 passed.

R3 opens two saved chats on one page, X and Y. Each has one reply stored as not done. The task read of each chat is held. The page opens X from the sidebar, then Y while X's read waits. X's read answers with no task id. The case waits until X's load has marked the chat on the page read (a `last_read_at` socket frame for Y). Then Y's read answers with one task id. Expected: the page is on Y, Y's reply shows its loading cursor, Stop shows, and Y's reply has no Regenerate. R3 failed at Y's loading cursor on the head before this pass. The PR's first form ended the replies of the chat opened meanwhile.

## Alternatives considered

- **End or drop the replies at the save.** Rejected. The save would store the send's replies as ended or leave them out. The request that follows would have to bring them back. It would not repair a row that another path left, or a row that exists already.
- **End only the columns of the current reply.** Rejected. A reply further up stays pending in the same way. The second way of the issue leaves one: a later message under a pending reply.
- **Save the repaired chat back.** Rejected. A load would then write the chat. That write could race with a save of the backend or of another tab.

## Consequences

- **R2 takes the unchanged branch.** It has tasks and a current reply that is not done. The other branch that has tasks (a current reply that is done, another column still generating) has no case of its own. Unit row i proves the rule it relies on: with a task id the helper ends nothing. Row i's history has the current reply not done, which `loadChat` does not pass to the helper.
- **R1 stands for the issue's first way.** The user reloads right after the save. The stub holds the completion, so the backend never processes it.
- **The second way of the issue has no browser case.** A request fails before the backend processes it. Then a later message goes under the pending reply in a chat with one model. That needs a real backend that saves the later message; the stub answers completions on the page. The unit rows cover the rule for a reply that is not current.
- **An ended reply shows empty.** A reply interrupted before any content has no text and no error. The user can regenerate it.
- **The task list can be wrong.** If reading the chat's task ids fails, the page takes it as no task. It ends the replies, as it already did for the current reply.
- **Any active task keeps them.** A chat loaded while a task of any kind is active keeps its replies that are not done. That includes a title task. The next load without a task ends them.
- **A load on a page that already shows the chat ends the replies in place.** This happens after `chat:active` false, after a compaction and after an answered question. The load triggers no page update of its own, exactly as the old line did for the current reply. The page shows the result at its next update of the history. On a reload or a navigation the messages render after the load, so the result shows at once (measured).
- **Read-only and shared views** do not go through `loadChat`. They are not touched.
- **The note chat panel** loads through the same `loadChat` and gets the rule.
- **Q6's toast check in `e2e/queue-order.e2e.ts` is not part of this change.** It has the same exposure to another chat's notification toast as Q13 and Q14 had. No failing run of it is on record. It goes to its own small PR.
- The record of (#1260) stated that the saved row can keep a pending reply. That row is now ended on load. The record links here.
