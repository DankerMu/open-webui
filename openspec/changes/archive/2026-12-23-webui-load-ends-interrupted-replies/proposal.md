# A loaded chat shows no reply as generating without a task (#1266)

Fixture level: expanded. Risk packs: Legacy compatibility, Concurrency / shared state / ordering, Error handling / partial outputs, Documentation.

## Why

Since (#1260) a send under an existing message in a chat without an id saves the chat first. The save stores the history on the page, which already holds the send's replies with `done: false`. If the send then never reaches the backend's own save (the user reloads or leaves, or the request fails before the backend processes it), the chat row keeps those pending replies.

When that chat is opened (`loadChat`, `src/lib/components/chat/Chat.svelte`), only the current reply is ended when the chat has no active task. Every other reply that is not done stays pending for good: the pass that marks the other replies done skips `done === false`.

Measured on `main` with two stub models (`.run/queue/1266/probe-main.log`): after the save and a reload, the saved row holds both columns with `done: false`. The current column (the last) ends. The other column keeps its loading cursor and has no buttons, and the group's action bar ("Merge Responses") is hidden. The composer still sends.

## What changes

When a chat is loaded and has no active task, every reply that is not done ends, not only the current one. A reply that waits for the user's answer to a question (a pending `ask_user` call) is kept, as today.

- A new exported function `endInterruptedReplies(messages, waits)` in `src/lib/components/chat/early-stop.ts`, next to `markRepliesDone`.
- `loadChat` calls it in place of the lines that end the current reply, under the condition that the chat has no pending task id.
- When the chat has an active task, nothing changes: replies that are not done stay as they are and take the task's stream.

## Decisions (mine, revisable)

- **Fix at the load, not at the save.** The issue left both open. A rule at the load covers a row left by any path (the save of (#1260), a continuation's save, a tab closed while several columns generate) and rows that exist already. A rule at the save would have to store the send's replies as ended, and the request that follows would have to bring them back.
- **Only with no active task.** With a task, a column that is not current can still be generating; ending it would show its buttons while its stream runs.
- **The fix is not saved.** The load ends the replies on the page; the row keeps `done: false` until something else saves the chat. Every load ends them again.
- **A reply paused for a tool approval ends like any other.** In approval mode the backend saves the reply as not done with a pending call that is not `ask_user`, and its task ends; the page then loads the chat (`chat:active` false). On `main` the current reply in that state is already ended by the load, and its approval buttons still show (they do not depend on `done`). A column that is not current stayed pending; it now ends too, so every column is treated as the current one already is. Widening the exception to approvals would change the current reply's behaviour; this keeps it the same as today. One consequence, the same as for the current reply today: a column ended at the pause stays done while its resumed stream runs, so it shows its buttons until the stream ends. A second, narrow one: the approval resume saves the reply as not done just before its task is registered; a load from another tab in that instant could end a column that is not current. By code reading; not probed (the feature is off in the harness and needs a model that calls a tool).
- **The typecheck ceiling falls in this PR.** The change removes three svelte-check errors (7568 → 7565), and the ratchet (`scripts/typecheck-ratchet.sh`) requires the lower ceiling in `constraints.yaml` in the same PR.

## Stated limits

- **R1 stands for the issue's first way** (the user reloads right after the save; the stub holds the completion, so the backend never processes it).
- **The second way of the issue has no browser case:** a request that fails before the backend processes it, and then a later message under the pending reply in a chat with one model. It needs a real backend that saves the later message; the stub answers completions on the page. The unit rows cover the rule for a reply that is not current.
- **An ended reply shows empty.** A reply that was interrupted before any content has no text and no error; the user can regenerate it.
- **The task list can be wrong.** If reading the chat's task ids fails, the page takes it as no task and ends the replies, as it already does for the current reply.
- **Any active task keeps them.** A chat loaded while a task of any kind is active (a title task too) keeps its replies that are not done; the next load without a task ends them.
- **A load on a page that already shows the chat** (after `chat:active` false, after a compaction, after an answered question) ends the replies in place, without a page update of its own, exactly as the old line did for the current reply. The page shows it at its next update of the history. On a reload or a navigation the messages render after the load, so the result shows at once (measured).
- **Read-only and shared views** do not go through `loadChat`; not touched.
- **Q6's toast check in `e2e/queue-order.e2e.ts`** (the same exposure to another chat's notification toast as Q13/Q14 had) is not part of this change: no failing run of it is on record. It goes to its own small PR.
