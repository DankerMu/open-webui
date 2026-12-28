type Message = {
	id: string;
	role?: string;
	parentId?: string | null;
	childrenIds?: string[];
	done?: boolean;
};
type Messages = Record<string, Message & { error?: unknown; content?: string }>;

/** A reply that failed: an error and no content. */
const failedReply = (message?: Messages[string] | null) => !!message?.error && !message.content;

/** Every reply of `message`'s parent: all the columns of one multi-model send. */
const replies = (messages: Messages, message: Message | null | undefined): string[] =>
	(message?.parentId ? messages[message.parentId]?.childrenIds : undefined) ?? [];

/** Marks every reply of `message`'s parent done (a Stop, or the backend cancelling the tasks). */
export function markRepliesDone(messages: Messages, message: Message | null | undefined) {
	for (const id of replies(messages, message)) if (messages[id]) messages[id].done = true;
}

/**
 * A request that failed as a whole (#1258): every reply it named in `ids` that is not done gets
 * `error` and ends. A reply that ended, an id not in `messages` and another request's reply are
 * left alone; no `ids` (a request that named no list) changes nothing.
 */
export function failReplies(messages: Messages, ids: string[] | undefined, error: unknown) {
	for (const id of ids ?? [])
		if (messages[id] && !messages[id].done) Object.assign(messages[id], { error, done: true });
}

/**
 * A chat loaded with no active task (#1266): a reply that is not done was interrupted, so it ends,
 * the current one and every other (another column, a reply further up). `loaded` holds the
 * messages the load found, taken before it read `taskIds`: the page's history can change during
 * that read. A task id changes nothing. `waits` keeps a reply that waits for the user's answer.
 */
export function endInterruptedReplies(
	loaded: Messages,
	taskIds: string[],
	waits: (message: Message) => boolean
) {
	if (taskIds.length) return;
	for (const message of Object.values(loaded))
		if (message?.role === 'assistant' && !message.done && !waits(message)) message.done = true;
}

// A continuation reuses a reply id. The array returned by mark identifies one
// attempt even after a reload or when imported histories share reply ids.
type Send = { ids: string[]; chat: string; stoppedIn?: string; answered?: boolean };
const chatStops = new Set<{ stoppedIn?: string; cancelOn?: string }>();
/** The release callback of every live `Chat` instance. */
const releases = new Set<(chatId: string) => unknown>();

/**
 * A Stop pressed before a send's completion request answers (#1229). `sendMessage` marks its
 * response ids pending before the setup wait; `stopResponse` records a stop for a pending send.
 * Until the answer names the chat, the stopped send holds its chat's queue: a new message queues
 * instead of going out as a second first send. The answer requests the stop for the answered chat;
 * every exit consumes its own attempt. A retired send keeps its stop until its own answer.
 *
 * In a chat that has an id, the stop is also recorded for that chat id at module level (#1245): the
 * chat stays held in every instance, whatever its history shows, after a delete, a history reload
 * in the same instance or a remount. When a chat's last stop is consumed, every instance's
 * `onRelease` gets its id, also when the send failed (#1252): the instance that shows the chat
 * moves its queue on unless its page shows a `failed` reply as current.
 */
export function createEarlyStop(onRelease?: (chatId: string) => unknown) {
	const pending = new Set<Send>();
	if (onRelease) releases.add(onRelease);
	const heldByChat = (chatId: string) =>
		!!chatId && [...chatStops].some((send) => send.stoppedIn === chatId);
	const held = (messages: Messages, chatId = '') =>
		heldByChat(chatId) ||
		[...pending].some((send) => send.stoppedIn === '' && send.ids.some((id) => id in messages));
	const unnamed = (chatId: string, { messages }: { messages: Messages }) =>
		!chatId && [...pending].some((send) => !send.chat && send.ids.some((id) => id in messages));
	const remove = (ids: string[]) => {
		// Unnamed sends have fresh response UUIDs and can also be consumed by value.
		const send = [...pending].find((s) => s.ids === ids || (!s.chat && s.ids[0] === ids[0]));
		if (!send) return;
		pending.delete(send);
		chatStops.delete(send);
		return send.stoppedIn;
	};
	const release = (chatId: string | undefined) => {
		if (chatId && !heldByChat(chatId)) [...releases].forEach((notify) => notify(chatId));
	};

	return {
		/** Drops this instance's `onRelease` (on unmount). */
		dispose: () => {
			if (onRelease) releases.delete(onRelease);
		},
		mark: (ids: string[], chat = '') => {
			pending.add({ ids, chat });
			return ids;
		},
		// The chat may already have its server answer while its sidebar refresh
		// is still pending. Only a stop before that answer needs a second stop.
		answered(ids: string[]) {
			for (const send of pending) if (send.ids === ids) send.answered = true;
		},
		stop: (messages: Messages, message: Message | null | undefined, chatId = '') => {
			const ids = replies(messages, message);
			const matches = [...pending].filter(
				(send) => (!send.chat || send.chat === chatId) && send.ids.some((id) => ids.includes(id))
			);
			for (const send of matches) {
				send.stoppedIn = chatId;
				if (chatId) chatStops.add(send);
			}
			return matches.some((send) => !send.answered);
		},
		// A natural completion does not confirm cancellation. Only the exact
		// reply's cancel event can retire an ordinary stop before its HTTP reply.
		cancelled(chatId: string, replyId: string) {
			for (const stop of chatStops)
				if (stop.stoppedIn === chatId && stop.cancelOn === replyId) chatStops.delete(stop);
		},
		async duringStop<T>(
			chatId: string,
			stop: (active: () => boolean) => Promise<T>,
			cancelOn?: string
		) {
			const request = { stoppedIn: chatId, cancelOn };
			chatStops.add(request);
			try {
				return await stop(() => chatStops.has(request));
			} finally {
				if (chatStops.delete(request)) release(chatId);
			}
		},
		stopped: (id: string, chatId = '') =>
			[...pending].some(
				(send) =>
					send.stoppedIn !== undefined &&
					(!send.chat || send.chat === chatId) &&
					send.ids.includes(id)
			),
		/**
		 * A send in `messages`, or in chat `chatId` in any instance, was stopped before its answer and
		 * is not answered yet. Its reply is done, so Regenerate and Continue show; they wait for the
		 * answer, which names the chat.
		 */
		held,
		/**
		 * The chat's current reply is still generating, or the chat is `held`: a new message queues
		 * and the queue waits.
		 */
		busy: (
			{ messages, currentId }: { messages: Messages; currentId?: string | null },
			chatId = ''
		) => {
			const last = currentId ? messages[currentId] : null;
			return (last?.role === 'assistant' && !last.done) || held(messages, chatId);
		},
		/**
		 * The chat has no id yet and a send of `messages` is pending: its answer has not named the
		 * chat. A second message queues and follows that send into the named chat (#1236). Stopped
		 * ids are pending too, so a `held` chat is covered.
		 */
		unnamed,
		/**
		 * The chat is `held` or `unnamed`: a send that bypasses the queue (Edit then Send on a user
		 * message, a follow-up click) waits. Otherwise the answer's stop by chat id would cancel it,
		 * or it would go out as a second first send (#1239).
		 */
		waits: (chatId: string, history: { messages: Messages }) =>
			held(history.messages, chatId) || unnamed(chatId, history),
		/**
		 * Every exit of the send consumes its ids (none are left after a `drop`). True when its stop
		 * was recorded and its reply, still in `messages` (not retired), did not fail: the caller then
		 * moves the adopted chat's queue on. Each chat this leaves unheld is passed to every
		 * `onRelease`, also when the reply failed; the chat is already unheld then.
		 */
		consume: (ids: string[], messages: Messages) => {
			const stoppedIn = remove(ids);
			release(stoppedIn);
			return stoppedIn !== undefined && !!messages[ids[0]] && !messages[ids[0]].error;
		},
		/**
		 * The current reply has an error and no content: the composer refuses to send under it
		 * (`submitHandler`), so a release does not move the queue on either (#1252).
		 */
		failed: ({ messages, currentId }: { messages: Messages; currentId?: string | null }) =>
			failedReply(currentId ? messages[currentId] : null),
		/**
		 * The chat has no id, a send would not give it one, and it holds a failed reply: its first send
		 * failed and nothing has named it since. A failed reply anywhere counts: the current one,
		 * another column of the same send, or one further up (a message pair generated under it). A
		 * send from its queue would carry a parent and no chat id, which the backend answers without a
		 * chat row, so the queue and "Send now" stop (#1243, #1252). `namesItself`: a note chat draft
		 * or a temporary chat, whose send creates the id.
		 */
		orphan: (chatId: string, { messages }: { messages: Messages }, namesItself: boolean) =>
			!chatId && !namesItself && Object.values(messages).some(failedReply),
		/**
		 * A send that leaves before its request (a retired setup wait or note chat create) drops its
		 * ids: no release. With `messages`, the history still on screen, it also marks each id's
		 * reply in it done; an id not in `messages` is skipped.
		 */
		drop: (ids: string[], messages?: Messages | false) => {
			const stoppedIn = remove(ids);
			if (messages) for (const id of ids) if (messages[id]) messages[id].done = true;
			// Only the sender can verify the login and explicitly wake a re-entered chat.
			return () => release(stoppedIn);
		}
	};
}
