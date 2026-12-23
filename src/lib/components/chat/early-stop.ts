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

/** Reply id → chat id, for stops recorded in a chat that has an id; shared by every `Chat`. */
const chatStops = new Map<string, string>();
/** The release callback of every live `Chat` instance. */
const releases = new Set<(chatId: string) => unknown>();

/**
 * A Stop pressed before a send's completion request answers (#1229). `sendMessage` marks its
 * response ids pending before the setup wait; `stopResponse` records a stop for a pending send.
 * Until the answer names the chat, the stopped send holds its chat's queue: a new message queues
 * instead of going out as a second first send. The answer requests the stop for the answered chat;
 * every exit of the send consumes its ids. Response ids are fresh uuids, so an entry cannot match a
 * later send, and a retired send keeps its stop until its own answer.
 *
 * In a chat that has an id, the stop is also recorded for that chat id at module level (#1245): the
 * chat stays held in every instance, whatever its history shows, after a delete, a history reload
 * in the same instance or a remount. When a chat's last stop is consumed, every instance's
 * `onRelease` gets its id, also when the send failed (#1252): the instance that shows the chat
 * moves its queue on unless its page shows a `failed` reply as current.
 */
export function createEarlyStop(onRelease?: (chatId: string) => unknown) {
	const pending = new Set<string>();
	const stops = new Set<string>();
	if (onRelease) releases.add(onRelease);
	const held = (messages: Messages, chatId = '') =>
		[...stops].some((id) => id in messages) ||
		(!!chatId && [...chatStops.values()].includes(chatId));
	const unnamed = (chatId: string, { messages }: { messages: Messages }) =>
		!chatId && [...pending].some((id) => id in messages);
	/** Removes `ids` from this instance and from the chat record; returns the chats left unheld. */
	const remove = (ids: string[]) => {
		const chats = new Set(ids.flatMap((id) => chatStops.get(id) ?? []));
		for (const id of ids) {
			pending.delete(id);
			stops.delete(id);
			chatStops.delete(id);
		}
		return [...chats].filter((chatId) => ![...chatStops.values()].includes(chatId));
	};

	return {
		/** Drops this instance's `onRelease` (on unmount). */
		dispose: () => {
			if (onRelease) releases.delete(onRelease);
		},
		mark: (ids: string[]) => {
			ids.forEach((id) => pending.add(id));
			return ids;
		},
		/**
		 * Records a stop for the pending replies of `message`, also for `chatId` when it is not
		 * empty; true when one was pending.
		 */
		stop: (messages: Messages, message: Message | null | undefined, chatId = '') => {
			const ids = replies(messages, message).filter((id) => pending.has(id));
			ids.forEach((id) => stops.add(id));
			if (chatId) ids.forEach((id) => chatStops.set(id, chatId));
			return ids.length > 0;
		},
		stopped: (id: string) => stops.has(id),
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
			const stopped = ids.some((id) => stops.has(id));
			const released = remove(ids);
			const failed = !!messages[ids[0]]?.error;
			for (const chatId of released) [...releases].forEach((release) => release(chatId));
			return stopped && !!messages[ids[0]] && !failed;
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
			remove(ids);
			if (messages) for (const id of ids) if (messages[id]) messages[id].done = true;
		}
	};
}
