type Message = {
	id: string;
	role?: string;
	parentId?: string | null;
	childrenIds?: string[];
	done?: boolean;
};
type Messages = Record<string, Message & { error?: unknown }>;

/** Every reply of `message`'s parent: all the columns of one multi-model send. */
const replies = (messages: Messages, message: Message | null | undefined): string[] =>
	(message?.parentId ? messages[message.parentId]?.childrenIds : undefined) ?? [];

/** Marks every reply of `message`'s parent done (a Stop, or the backend cancelling the tasks). */
export function markRepliesDone(messages: Messages, message: Message | null | undefined) {
	for (const id of replies(messages, message)) if (messages[id]) messages[id].done = true;
}

/**
 * A Stop pressed before a send's completion request answers (#1229). `sendMessage` marks its
 * response ids pending before the setup wait; `stopResponse` records a stop for a pending send.
 * Until the answer names the chat, the stopped send holds its chat's queue: a new message queues
 * instead of going out as a second first send. The answer requests the stop for the answered chat;
 * every exit of the send consumes its ids. Response ids are fresh uuids, so an entry cannot match a
 * later send, and a retired send keeps its stop until its own answer.
 */
export function createEarlyStop() {
	const pending = new Set<string>();
	const stops = new Set<string>();
	const held = (messages: Messages) => [...stops].some((id) => id in messages);
	const unnamed = (chatId: string, { messages }: { messages: Messages }) =>
		!chatId && [...pending].some((id) => id in messages);

	return {
		mark: (ids: string[]) => {
			ids.forEach((id) => pending.add(id));
			return ids;
		},
		/** Records a stop for the pending replies of `message`; true when one was pending. */
		stop: (messages: Messages, message: Message | null | undefined) => {
			const ids = replies(messages, message).filter((id) => pending.has(id));
			ids.forEach((id) => stops.add(id));
			return ids.length > 0;
		},
		stopped: (id: string) => stops.has(id),
		/**
		 * A send in `messages` was stopped before its answer and is not answered yet. Its reply is
		 * done, so Regenerate and Continue show; they wait for the answer, which names the chat.
		 */
		held,
		/**
		 * The chat's current reply is still generating, or the chat is `held`: a new message queues
		 * and the queue waits.
		 */
		busy: ({ messages, currentId }: { messages: Messages; currentId?: string | null }) => {
			const last = currentId ? messages[currentId] : null;
			return (last?.role === 'assistant' && !last.done) || held(messages);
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
			held(history.messages) || unnamed(chatId, history),
		/**
		 * Every exit of the send consumes its ids. True when its stop was recorded and its reply,
		 * still in `messages` (not retired), did not fail: the caller then moves the adopted chat's
		 * queue on.
		 */
		consume: (ids: string[], messages: Messages) => {
			const stopped = ids.some((id) => stops.has(id));
			for (const id of ids) {
				pending.delete(id);
				stops.delete(id);
			}
			return stopped && !!messages[ids[0]] && !messages[ids[0]].error;
		}
	};
}
