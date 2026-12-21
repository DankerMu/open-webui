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
