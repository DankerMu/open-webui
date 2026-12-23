# Proposal: a request to several models that fails as a whole ends every reply (#1258)

```text
Issue type: bugfix
Fixture level: expanded
Upstream suggested level: absent (issue priority p3)
Blast radius: the failure branches of every completion request (`sendMessageSocket`); the busy state of a chat; the queue and "Send now" after a failed first send
Selected risk packs: Error handling / partial outputs; Concurrency / shared state / ordering; Legacy compatibility; Documentation
Evidence floor: unit case U13; browser cases Q13 and Q14 red on `main` and green with the fix; Q1–Q12 and the cases of `e2e/stop-before-answer.e2e.ts` green unchanged
```

## Why

A send to two or more models goes out as one request; the backend fans it out. When that request fails as a whole, the page marks only the first model's reply as failed. The other replies stay pending for good. Measured with two stub models on `main` `97ff2f72f8` and on the branch of PR #1262 (which changed nothing in this path) (`.run/queue/1258/probe-main.log`, `probe-queued.log`):

| The request                    | Column A        | Column B       | The chat        | Composer                           | Stop                | A queued message                                                                   |
| ------------------------------ | --------------- | -------------- | --------------- | ---------------------------------- | ------------------- | ---------------------------------------------------------------------------------- |
| is answered with an error body | shows the error | empty, pending | busy, no id     | queues                             | shown, does nothing | "Send now" refuses; Regenerate's "Try Again" cannot be reached; New Chat drops it  |
| is rejected (HTTP 500)         | shows the error | empty, pending | not busy, no id | refuses, as after any failed reply | hidden              | "Send now" refuses; Regenerate, "Try Again" names the chat and the message follows |

- The two rows differ only in which reply is current: the rejection branch sets the first reply current, the error-answer branch leaves the last one current, and that one is pending.
- Cause: both branches write the failure to `responseMessage`, the first reply of the request (`Chat.svelte`, the `.catch` of the completion call and the `res.error` branch with `handleOpenAIError`). Nothing touches the other replies named in the request's `message_ids`.
- Accepted limit 8 of (#1252) says a rejected request "behaves like a failed first send to one model". The probe shows that is true of the chat, but column B stays an empty pending reply.

## What changes

When a completion request fails as a whole, every reply of that request that is still pending gets the failure and ends.

- One helper in `early-stop.ts`, next to `markRepliesDone`: it takes the ids the request named, and gives each of them that is not done the first reply's `error` and `done: true`.
- `sendMessageSocket` calls it in its two request-failure branches.
- The chat then behaves like a failed first send to one model in both rows: no reply is pending, Stop is hidden, the composer refuses with the usual message, a queued message stays queued, "Send now" refuses, and Regenerate with "Try Again" on the current failed column names the chat and takes the queue along. (A first click on a column that is not current only selects it, as in any chat with several columns. After an error answer the current column is the last one; after a rejection it is the first.)
- A per-model error that arrives over the socket is not a request failure: it still ends only its own reply.

## Stated limits

- **A chat that has an id** gets the same change through the same two branches. It has no browser case of its own: the unit case and code reading.
- **Regenerate re-sends one column.** After the exit the other column still shows the failure; the user can regenerate it too.
- **What a real backend sends** is not known: how often it answers a several-model first send with a request-level error instead of per-model errors over the socket. The cases answer the completion request from a stub.
- The error text the other columns show is the first column's.
- **"Merge Responses"** shows once every column of a send has ended. After this change it can show under columns that all failed, as it does today after per-model errors. Not changed; by code reading.
