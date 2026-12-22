# Move the queue on after a failed stopped send the page does not show (#1252, item 1)

```text
Issue type: bugfix
Fixture level: expanded
Upstream suggested level: absent
Blast radius: the end of every stopped send and the queue of the chat it held. Wrong: a queued message is sent twice, sent under a failed reply, or left waiting.
Selected risk packs: Concurrency / shared state / ordering; Error handling / partial outputs; Legacy compatibility; Documentation (light)
Evidence floor: unit tests of `early-stop.ts` red then green; browser cases G1 and G2 red on `48a265809a` and green with the change, G3 green on both and red under its mutation; `make test-frontend`; `make verify-ui SHARD=1/3`; `make verify-ui-ocu`
```

Scope: item 1 of #1252 only. Items 2 to 4 and the test tightening of that issue stay open.

## Why

PR #1251 (#1245) holds a chat by its id after a Stop pressed before the answer. A message sent from the composer during the hold is queued. When the stopped send is answered, the instance that shows the chat moves the queue on.

When the stopped send fails, `consume` in `early-stop.ts` ends the hold and tells no instance, so the queue stays. That matches what the page did before #1251 only when the page shows the failed reply as its current reply. It does not in these cases:

- **After a remount of `Chat`.** Both error paths write the failed reply into the `history` of the instance that sent. That instance is destroyed. The live instance shows no failed reply.
- **After a delete, or a return to the chat in the same instance whose reloaded history lacks the reply, when the answer carries an error.** `handleOpenAIError` writes the reply back but leaves `currentId` on the earlier reply.

In those cases the queued message stays under "Send now" until the user acts. Before #1251 it was not queued there at all: it went out at once, and a failed send brings no late stop.

## What changes

1. **`consume` tells the instances after a failed send too.** Its return value is unchanged (false when the reply failed), so the sending instance's own `finally` still does not drain.
2. **The release callback does not drain under a failed current reply.** `Chat.svelte`'s callback becomes `(id) => !loading && id === $chatId && !earlyStop.failed(history) && processNextInQueue(id)`. The new `earlyStop.failed(history)` is true when the page's current reply has an error and no content. That is the composer's own refusal in `submitHandler` (`currentMessage.error && !currentMessage.content`).

Together: after a stopped send ends, the instance that shows the chat moves the queue on unless its own page shows a failed reply as current.

`processNextInQueue` is not changed. It has no such refusal: a drain under a failed reply sends the queued messages as children of that reply, and upstream relies on that for an ordinary send that fails with a provider error (`chat:tasks:cancel` after `chat:message:error`). A first draft of this change put the check there; fixture review round 1 showed that it would change that behaviour for every caller.

`Chat.svelte` goes from 4673 to 4675 lines: the callback no longer fits on one line. The owner approved these two lines for this change (2026-12-22).

## Must preserve

- A failed stopped send whose reply the page shows as current: the hold ends, the release does not move the queue on, nothing is sent (case G3).
- `consume`'s return value in every case; a stopped send that is answered still drains once (cases A8, F3, F4).
- A send dropped at the retire check (`drop`) tells no instance (case F5).
- A chat with no id, another chat, a destroyed instance: as today.
- Every other caller of `processNextInQueue` behaves as today, also under a failed reply.

## Stated limits

- **The check applies to every release, also after an answered stopped send.** In the sending instance that changes nothing: its own `finally` drains as before. After a delete, a remount or a same-instance return, an answered stopped send whose chat page shows an older failed reply as current no longer moves the queue on. That needs a failed reply to be the page's current reply while a stopped send of that chat is answered.
- **A stopped send that was itself sent from the queue** (the shape of case A8) and then fails: `processNextInQueue`'s own re-entry after `await submitPrompt` drains the queue under the failed reply. That is so on `48a265809a` and is not changed.

## Out of scope

- Items 2, 3 and 4 of #1252, and the stub change that would assert the stop is answered before the queued completion.
- "Send now" under a failed reply: it calls `submitPrompt` directly and sends. Not changed.
- The real backend order (a stored placeholder that is not done): unchanged and not provable with the stub.
