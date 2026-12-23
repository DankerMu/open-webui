---
id: 2026-12-22-multi-model-request-failure
title: A request to several models that fails as a whole ends every reply
kind: bug-fix
status: implemented
date: 2026-12-22
supersedes: none
references: 'https://github.com/DankerMu/open-webui/issues/1258; openspec/changes/archive/2026-12-22-webui-multi-model-request-failure'
---

# A request to several models that fails as a whole ends every reply

## Problem

A send to two or more models goes out as one request. The backend fans it out. When that request failed as a whole, the page marked only the first model's reply as failed. The other replies stayed pending for good (#1258).

Measured with two stub models on `main` `97ff2f72f8`:

| The request                    | Column A        | Column B       | The chat        | Composer                           | Stop                | A queued message                                                                   |
| ------------------------------ | --------------- | -------------- | --------------- | ---------------------------------- | ------------------- | ---------------------------------------------------------------------------------- |
| is answered with an error body | shows the error | empty, pending | busy, no id     | queues                             | shown, does nothing | "Send now" refuses; Regenerate's "Try Again" cannot be reached; New Chat drops it  |
| is rejected (HTTP 500)         | shows the error | empty, pending | not busy, no id | refuses, as after any failed reply | hidden              | "Send now" refuses; Regenerate, "Try Again" names the chat and the message follows |

- **The cause.** Both failure branches of `sendMessageSocket` (`src/lib/components/chat/Chat.svelte`) wrote the failure to `responseMessage`. That is the first reply of the request. The rejected request's `.catch` wrote it inline. The `res.error` branch wrote it through `handleOpenAIError`. Nothing touched the other replies named in the request's `message_ids`.
- **The two rows differ in the current reply.** The rejection branch sets the first reply current. The error-answer branch leaves the last one current, and that one was pending.
- **Accepted limit 8 of #1252** listed the error-answer row (`2026-12-21-stop-before-answer.md`). It said a rejected request behaves like a failed first send to one model. That was true of the chat, but column B stayed an empty pending reply.

## Decision

Decided by the orchestrator under the owner's delegation of 2026-12-22. Revisable.

- **A helper.** `failReplies(messages, ids, error)` in `src/lib/components/chat/early-stop.ts` sits next to `markRepliesDone`. Each id in `ids` whose message exists and is not done gets `error` and `done: true`. Other messages are left alone. With no `ids` it does nothing.
- **Two call sites.** The `.catch` and the `res.error` branch of `sendMessageSocket` call it. They pass the ids of the request's `messageIdsList` and the first reply's error. `handleOpenAIError` does not change.
- **Why the request's ids, not the parent's children.** The parent's children include replies of other requests. A regeneration of one column is such a request. Its failure must not end the other column, which may still generate or may hold a finished answer.
- **Why "not done".** A reply that ended keeps its state. That covers a finished answer and a column that Stop ended before the answer. The first column is the exception, as before this change: the failure branch writes its error whether it ended or not. So after a Stop before an error answer, the first column shows the error and the others stay empty and ended.
- **A per-model error over the socket is not a request failure.** It still goes through `handleOpenAIError` alone and ends only its own reply.

The chat then behaves like a failed first send to one model in both rows:

- No reply is pending. Stop is hidden.
- The composer refuses with the usual message.
- A queued message stays queued. "Send now" refuses.
- Regenerate with "Try Again" on the current column sends that column again without a chat id. The answer names the chat, and the queued message follows with its id.

The unit case U13 (`early-stop.test.ts`) holds the helper's rules:

- A pending reply named by the request gets the error and ends.
- A finished reply keeps its content and gets no error.
- A pending reply that the request did not name is not touched.
- A column that Stop ended is not touched.
- An id with no message throws nothing and adds nothing.
- A request that named no list changes nothing.

The browser cases Q13 (error answer) and Q14 (rejected) in `e2e/queue-order.e2e.ts` hold the page's behavior. They run one loop over both failures:

1. S1 goes to two stub models. S2 is sent while S1 is in flight and is queued.
2. The request fails. Each reply shows the failure in its own element. Stop is hidden.
3. "Send now" on S2 refuses. S2 stays queued.
4. Once the toasts are gone, S3 is sent from the composer. The composer refuses once. No request goes out. Only S2 is queued. S3's text stays in the composer.
5. The composer is cleared. Regenerate on the current column, then "Try Again". Its answer names the chat. Stop sends S2 once with the chat's id.

Q13 and Q14 failed at step 2 on `main`: column B stayed empty. They pass with the change.

## Consequences

- **A chat that has an id** gets the same change through the same two branches. It has no browser case of its own. It rests on U13 and code reading.
- **Regenerate re-sends one column.** After the exit the other column still shows the failure. The user can regenerate it too.
- **What a real backend sends is not known.** It is not known how often it answers a first send to several models with a request-level error instead of per-model errors over the socket. The cases answer the completion request from a stub.
- **The other columns show the first column's error text.**
- **"Merge Responses"** shows once every column of a send has ended. It can now show under columns that all failed, as it does after per-model errors. A click sends a merge of empty answers. Not changed. Known by code reading.
- **The failure of the other columns is not saved.** Neither failure branch saves the chat. In a chat that has an id the other columns fail on the page only. After a reload `loadChat` ends an interrupted reply, so the chat is not busy there either.
- **Q13 changed.** The old Q13 queued S2 through the composer after the error answer. That worked only because the chat was stuck busy. With the change the composer refuses there, so S2 is now queued while S1 is in flight. Q13 still asserts that "Send now" sends nothing after an error answer to two models.
- **`regenerateExit` takes the Regenerate button to click.** Q4, Q5, Q7 and Q8 keep the first button. Q13 and Q14 pass the current column's button. A first click on a column that is not current only selects it and closes the menu. That is why "Try Again" could not be reached in the error row.
- **`regenerateExit` asserts that Stop shows before it clicks it.** With text in the composer the page shows the send button in place of Stop. Q13 and Q14 clear the composer with select-all and Backspace. `fill('')` sometimes left the text selected but not deleted.
- **Accepted limit 8 of #1252 is closed.** Entry 9 of the same record now says that the composer refuses after an error answer to several models.
- `Chat.svelte` stays at 4675 lines. The five added lines were paid back in the `.catch` branch: its error object went from three lines to one, and three blank lines went.
