# Design

Line numbers are in `src/lib/components/chat/Chat.svelte` on `main` `a5798b1c9c` unless another file is named.

## Change surface

- `sendMessage`, the exit before the request (`:3311-3320`) and the embedded create branch (`:3323-3340`).
- `src/lib/components/chat/early-stop.ts` `drop`.

## Must add/change

```js
const abandon = () => {
	earlyStop.drop(ids, history === held && history.messages);
	if (history === held) history = history;
	workspaceChat.finishSend(sendEpoch);
};
try {
	await setupGate.ready();
	if (firstSend ? !canAdoptSend() : !workspaceChat.current(sendEpoch) || history !== held)
		return abandon();
	…
			const createdChat = await onCreateEmbeddedChat();
			if (!workspaceChat.current(sendEpoch) || history !== held) return abandon();
			if (!createdChat?.id) {
```

- `earlyStop.drop(ids, messages?)`: removes the ids as today. When `messages` is given, it also marks each id's reply in it done; an id that is not in `messages` is skipped.
- The re-check is the first statement after the `await`, before the failed-create toast. Nothing of the created chat is read before it.
- The re-check uses the predicate of a send that is not a first send. An embedded send is never a first send (`workspace-chat-persistence.ts:207`). `canAdoptSend` is not used: it also requires "not temporary", which the existing line avoids for such sends.
- `Chat.svelte` stays at exactly 4675 lines. The shape above was measured with prettier on a scratch copy.

## Governing invariant

A send adopts a chat, selects it, moves the `''` queue and sends only while its context is the one it started in. This is checked after every wait that the user can act in before the request: the setup wait and the embedded create.

## States: what the user does during the create

| #   | Action during the create                                                                             | Epoch / history when the create resolves                              | `main`                                                                                                                           | With the change                                                                                                                   |
| --- | ---------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Nothing                                                                                              | current / the send's                                                  | S1 adopts the chat and is sent.                                                                                                  | Same.                                                                                                                             |
| 2   | New Chat (`initEmbeddedDraft`, `:909-947`)                                                           | retired / replaced (one step, `:926`)                                 | D2 bound to S1's chat; TypeError; S3 goes to S1's chat.                                                                          | S1 is abandoned. D2 stays a draft. S3 creates D2's own chat.                                                                      |
| 3   | A saved chat picked (`navigateHandler`, `:839`)                                                      | retired (`:842`); history replaced when the load ends, possibly later | C's messages bound to S1's chat; TypeError; S3 goes to S1's chat with a parent id of C.                                          | S1 is abandoned. The panel stays on C. S3 is sent in C.                                                                           |
| 4a  | Panel closed with its Close button: the `Chat` unmounts (`:1644-1646`), the note editor stays        | retired / the send's                                                  | The destroyed instance adopts the chat and S1 is sent. The note editor reopens the panel (`NoteEditor.svelte:732`) on S1's chat. | S1 is abandoned: no completion. The note editor still reopens the panel, on the draft, which is empty. The typed message is gone. |
| 4b  | The note page left: the note editor unmounts too                                                     | retired / the send's                                                  | The destroyed instance sets the shared `$chatId` and `$chatTitle` stores, and S1 is sent.                                        | S1 is abandoned; no store is written.                                                                                             |
| 5   | Temporary-chat shortcut (`(app)/+layout.svelte:345-353`): it toggles the flag, then navigates to `/` | retired (`observeTemporary`, `:185`), then row 4b                     | As row 4b.                                                                                                                       | As row 4b.                                                                                                                        |
| 6   | The create fails, user stayed                                                                        | current / the send's                                                  | "Failed to create chat".                                                                                                         | Same.                                                                                                                             |
| 7   | The create fails, user left                                                                          | retired                                                               | "Failed to create chat" shows in the view the user moved to.                                                                     | S1 is abandoned without that toast. The note editor's own error toast is unchanged.                                               |

Row 3, the window between the retirement and the end of C's load: `history` is still the send's. The exit then marks S1's replies done in a history that the load is about to replace. Harmless.

Rows 4a and 4b are a behaviour change, accepted: on `main` a first message is still sent when the user closes the panel or leaves the page during the create. With the change it is abandoned, as a first message that waits for the setup already is when its context is retired (the same retirement at the setup wait; the living spec's "Leaving during the wait" states it for opening another chat). One rule covers both waits. The window is the create's round trip. In row 4a the reopened panel is the note editor's doing (`showNoteChat = true` after every successful create) and is not changed.

## Must preserve

- The exit before the create does what it does today: the ids are dropped; the replies are marked done and `history` is reassigned only when `history === held`; `finishSend` runs. `history` is not reassigned when it was replaced (a reassignment would run `onHistoryChange`, `:1923`, on the new view).
- Old loop: `for (const { message_id } of messageIdsList) history.messages[message_id].done = true`. `ids` holds exactly those message ids (`:3310`). The one difference: an id missing from `messages` is skipped where the old loop would throw.
- N1–N4 of `e2e/note-chat-draft.e2e.ts` and the send specs pass unchanged.
- A draft's first send with no leave creates one chat, adopts it and is sent (S3 of N1, N2 and N5).

## The exit in the outer `finally`

`return abandon()` runs inside the `try`. The `finally` (`:3413`) then calls `earlyStop.consume(ids, history.messages)`: the ids are already dropped, so nothing is released and it returns false. No queue is moved on. This is the path the exit before the create already takes.

## Sibling surfaces

- The temporary-chat branch (`:3341-3343`): no macrotask gap (issue Evidence 7). Unchanged.
- First sends of the main chat (`canAdopt`, `persistInitialChat`): they re-check adoption in `sendMessageSocket` (`canAdopt`). Unchanged.
- `NoteEditor.svelte` `createNoteChatOnFirstMessage` (`:713-739`): unchanged. It has already put the created chat into the note's chat list when the send is abandoned.
- `NoteEditor.svelte` `onSelectEmbeddedChat` (`:1486`): no longer called by an abandoned send.
- The `''` queue move (`:3346`): not reached by an abandoned send. After New Chat the queue is already empty (#1242).
- `earlyStop.drop`'s only caller is this exit.
- Later waits of the send (`getChatEventEmitter`, `sendMessageSocket`): after the adoption, not part of this window.

## Seams under test

- `early-stop.ts` `drop` (unit).
- The note chat panel in a browser against the real notes and chats backend, with the completion stubbed (`e2e/chat-send-fixtures.ts`) and the create `POST` held with `hold`.

## Required evidence

Unit, `early-stop.test.ts`:

- **U11** `drop(ids, messages)`: each id's reply in `messages` is done; an id not in `messages` is skipped without a throw; a reply whose id is not in `ids` is untouched; the ids no longer count (`unnamed` is false). `drop(ids)` and `drop(ids, false)` mark nothing. Red before the change: the replies are not marked.

Browser, `e2e/note-chat-draft.e2e.ts`. Both cases share one helper for the common flow:

1. Open draft D1 (`openDraft`), then release the held functions request, so S1 does not wait for the setup.
2. Hold `POST /api/v1/notes/{id}/chat`. Send S1 and wait until the hold is reached. S1 is shown and no completion has gone out.
3. Leave D1 (the case's action).
4. Register the waits for the `POST` response (S1's chat id is read from it) and for the list `GET /api/v1/notes/{id}/chats` that follows it, then release the create and await both, so that the note editor's create has fully ended before S3.
5. Wait `SETTLE_MS`. Assert "no page error after the create" (`fx.errors` is empty).
6. Send S3, wait for its completion request, release it, press Stop, wait `SETTLE_MS` (the pattern of N1). S3's request is found by its text, not by its index.
7. Assert "no completion carries S1" and "S1's chat stays listed" (the accepted empty row).

- **N5, New Chat during the create.** Step 3: New Chat; D2 does not show S1. After step 5: the history menu lists two chats, counted whatever their label (the current one reads "Chat Current"), and "no chat is marked Current". After step 6: "a second note chat is created" (two creations), "S3 is not sent in S1's chat", and S3's chat id is the note chat that is neither C nor S1's.
- **N6, a saved chat picked during the create.** Step 3: pick C in the history menu; `#message-a1` shows. After step 6: "S3 is sent in C" (its chat id is C's) and one creation in all.
- **N7, the panel closed during the create** (row 4a). Step 3: the panel's Close button; the panel is gone. After step 5: the panel is open again and shows neither S1 nor C's messages. After step 6: "a second note chat is created" and "S3 is not sent in S1's chat", as in N5. "no completion carries S1" is the case's red; N7 asserts it after step 5 too, so the red does not depend on what `main` does with S3.

Red on `main` `a5798b1c9c`: N5 (probe) fails at "no page error after the create", "no chat is marked Current", "a second note chat is created" and "S3 is not sent in S1's chat". N6 (probe) fails at "no page error after the create" and "S3 is sent in C". N7 (code reading, no probe) fails at "no completion carries S1"; what else `main` does there is not known, so the case may also fail at later steps. The assertions are soft, so each is reported.

## Non-goals

- Deleting the empty chat (issue alternative).
- A D2 send during S1's create (`noteChatCreating`).
- Rows 4b, 5 and 7 at runtime. Row 4b needs a second page and a chat of the main page to observe the shared stores; the changed line is the one N5–N7 exercise.

## Review focus

1. The shared exit equals the old one for the setup wait, in every branch (`history === held` or not, first send or not).
2. The re-check sits before any use of the created chat, and no `await` lies between it and the adoption that the user can act in.
3. Rows 4a, 4b, 5 and 7: is each described correctly?
4. N5 and N6 cannot pass without the re-check, and S3 is sent only after the create has fully ended.
