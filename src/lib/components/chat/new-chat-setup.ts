import { get, writable } from 'svelte/store';

/**
 * Bound on how long a first send waits for the new chat's setup (draft, URL parameters, model
 * defaults). A hung request inside the setup (a tools, functions or Skills list, a settings save)
 * must not hang the send: after this wait it goes with the selection the page has, which is the
 * behaviour before the wait existed (#1219).
 */
export const NEW_CHAT_SETUP_WAIT_MS = 10_000;

/**
 * Tracks the async steps that set up a new chat's composer selection, so a send can wait until
 * none is in flight. A failing step never rejects a waiter; its own caller still sees the error.
 * `cancelWaiters()` releases every pending waiter at once and leaves the steps in flight alone: a
 * retired send can never be sent, so it must not keep `waiting()` true (#1228).
 */
export function createSetupGate() {
	let inFlight = 0;
	let waiters = 0;
	let releases: (() => void)[] = [];

	const releaseAll = () => {
		const pending = releases;
		releases = [];
		for (const release of pending) release();
	};

	const run = async <T>(fn: () => Promise<T>): Promise<T> => {
		inFlight++;
		try {
			return await fn();
		} finally {
			if (--inFlight === 0) releaseAll();
		}
	};

	const wrap =
		<A extends unknown[], T>(fn: (...args: A) => Promise<T>) =>
		(...args: A): Promise<T> =>
			run(() => fn(...args));

	const ready = (): Promise<void> => {
		if (inFlight === 0) return Promise.resolve();
		waiters++;
		return new Promise<void>((resolve) => {
			const release = () => {
				clearTimeout(timer);
				releases = releases.filter((other) => other !== release);
				waiters--;
				resolve();
			};
			const timer = setTimeout(release, NEW_CHAT_SETUP_WAIT_MS);
			releases.push(release);
		});
	};

	return { run, wrap, ready, waiting: () => waiters > 0, cancelWaiters: releaseAll };
}

/**
 * Moves the requests queued under `from` in front of those under `to`, dropping `from`. Returns
 * `queues` itself when nothing is queued under `from` or the id does not change.
 */
export function moveRequestQueue<T>(
	queues: Record<string, T[]>,
	from: string,
	to: string
): Record<string, T[]> {
	if (from === to || !queues[from]?.length) return queues;
	const { [from]: moved, ...rest } = queues;
	return { ...rest, [to]: [...moved, ...(rest[to] ?? [])] };
}

// All chats share one in-memory queue store. Its entries can follow a chat
// through navigation or adoption, but never a browser login change.
export function createRequestQueues<File extends { status?: string }>(
	bindViewer: () => () => boolean
) {
	type Entry = {
		id: string;
		prompt: string;
		files: File[];
		immediate?: 'send' | 'retry';
		retryStop?: boolean;
	};
	const queues = writable<Record<string, Entry[]>>({});
	let owner: (() => boolean) | undefined;
	function discardExpired() {
		if (owner && !owner()) {
			owner = undefined;
			queues.set({});
		}
	}
	function current(chat: string) {
		discardExpired();
		return get(queues)[chat] ?? [];
	}
	const replace = (chat: string, entries: Entry[]) =>
		queues.update((all) => ({ ...all, [chat]: entries }));
	const blocked = (item: Pick<Entry, 'files'>) =>
		item.files.some((file) => file.status === 'uploading' || file.status === 'error');
	const deselect = (item: Entry) => (item.immediate ? { ...item, immediate: undefined } : item);
	const needsStop = (chat: string) => current(chat).some((item) => item.retryStop);
	return {
		...queues,
		current,
		discardExpired,
		needsStop,
		requireStop(chat: string, retryStop: boolean) {
			const entries = current(chat);
			if (entries.length && (retryStop || needsStop(chat)))
				replace(
					chat,
					entries.map((item) => ({ ...item, retryStop }))
				);
		},
		waitingForFiles: (chat: string, files: File[]) =>
			blocked({ files }) || current(chat).some(blocked),
		enqueue(chat: string, item: Entry) {
			const entries = current(chat);
			owner ??= bindViewer();
			if (owner()) replace(chat, [...entries, item]);
		},
		prioritize(chat: string, id: string, retryFailed = false) {
			const entries = current(chat);
			const chosen = entries.find((item) => item.id === id);
			if (!chosen || (chosen.immediate && !chosen.retryStop && !retryFailed) || blocked(chosen))
				return false;
			replace(
				chat,
				entries.map((item) =>
					item === chosen ? { ...item, immediate: retryFailed ? 'retry' : 'send' } : deselect(item)
				)
			);
			return true;
		},
		take(chat: string, failedReply = false) {
			const entries = current(chat);
			const selected = entries.find((item) => item.immediate);
			// Re-entry after a failed send, upload completion and navigation all
			// use this same gate. Only the explicit retry leaves the queue.
			if (failedReply && (!chat || selected?.immediate !== 'retry')) return null;
			const batch = selected ? [selected] : entries;
			if (!batch.length || batch.some(blocked) || needsStop(chat)) return null;
			const active = owner;
			const index = selected ? entries.indexOf(selected) : 0;
			replace(chat, selected ? entries.filter((item) => item !== selected) : []);
			return {
				prompt: batch.map((item) => item.prompt).join('\n\n'),
				files: batch.flatMap((item) => item.files),
				restore() {
					if (!active?.()) return;
					const remaining = [...current(chat)];
					// A later click owns priority even if this submit failed.
					const restored = remaining.some((item) => item.immediate) ? batch.map(deselect) : batch;
					remaining.splice(index, 0, ...restored);
					replace(chat, remaining);
				}
			};
		}
	};
}
