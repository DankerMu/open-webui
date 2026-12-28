import { afterEach, describe, expect, it, vi } from 'vitest';
import {
	NEW_CHAT_SETUP_WAIT_MS,
	createSetupGate,
	createRequestQueues,
	moveRequestQueue
} from './new-chat-setup';

const deferred = <T = void>() => {
	let resolve!: (value: T) => void;
	let reject!: (error: unknown) => void;
	const promise = new Promise<T>((ok, fail) => {
		resolve = ok;
		reject = fail;
	});
	return { promise, resolve, reject };
};

// Lets every pending promise reaction run, so a resolved ready() has been observed.
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

const track = (promise: Promise<unknown>) => {
	const state = { settled: false };
	promise.then(() => (state.settled = true));
	return state;
};

afterEach(() => {
	vi.useRealTimers();
});

describe('new chat setup gate', () => {
	it('lets a send go at once when no setup step is running', async () => {
		const gate = createSetupGate();
		const ready = track(gate.ready());
		await settle();
		expect(ready.settled).toBe(true);
		expect(gate.waiting()).toBe(false);
	});

	it('holds a send until the running setup step finishes', async () => {
		const gate = createSetupGate();
		const step = deferred<string>();
		const result = gate.run(() => step.promise);
		const ready = track(gate.ready());
		await settle();
		expect(ready.settled).toBe(false);
		step.resolve('defaults written');
		await expect(result).resolves.toBe('defaults written');
		await settle();
		expect(ready.settled).toBe(true);
	});

	it('also waits for a setup step that starts while the send is held', async () => {
		const gate = createSetupGate();
		const first = deferred();
		const second = deferred();
		gate.run(() => first.promise);
		const ready = track(gate.ready());
		gate.run(() => second.promise);
		first.resolve();
		await settle();
		expect(ready.settled).toBe(false);
		second.resolve();
		await settle();
		expect(ready.settled).toBe(true);
	});

	it('releases the send when a setup step fails, and the step caller still sees the error', async () => {
		const gate = createSetupGate();
		const step = deferred();
		const result = gate.run(() => step.promise);
		const ready = gate.ready();
		step.reject(new Error('functions list failed'));
		await expect(result).rejects.toThrow('functions list failed');
		await expect(ready).resolves.toBeUndefined();
	});

	it('releases the send when a setup step throws before its first await', async () => {
		const gate = createSetupGate();
		const result = gate.run(() => {
			throw new Error('bad draft');
		});
		await expect(result).rejects.toThrow('bad draft');
		const ready = track(gate.ready());
		await settle();
		expect(ready.settled).toBe(true);
	});

	it('tracks every call of a wrapped setup function and passes its arguments and result', async () => {
		const gate = createSetupGate();
		const steps = [deferred<number>(), deferred<number>()];
		const calls: string[] = [];
		const setDefaults = gate.wrap(async (model: string) => {
			calls.push(model);
			return steps[calls.length - 1].promise;
		});
		const first = setDefaults('qwen');
		const second = setDefaults('deepseek');
		expect(calls).toEqual(['qwen', 'deepseek']);
		const ready = track(gate.ready());
		steps[0].resolve(1);
		await expect(first).resolves.toBe(1);
		await settle();
		expect(ready.settled).toBe(false);
		steps[1].resolve(2);
		await expect(second).resolves.toBe(2);
		await settle();
		expect(ready.settled).toBe(true);
	});

	it('reports waiting only while a held send is pending', async () => {
		const gate = createSetupGate();
		const step = deferred();
		gate.run(() => step.promise);
		expect(gate.waiting()).toBe(false);
		const ready = gate.ready();
		expect(gate.waiting()).toBe(true);
		step.resolve();
		await ready;
		expect(gate.waiting()).toBe(false);
		await gate.ready();
		expect(gate.waiting()).toBe(false);
	});

	it('sends anyway after the bounded wait when a setup step hangs', async () => {
		vi.useFakeTimers();
		expect(NEW_CHAT_SETUP_WAIT_MS).toBe(10_000);
		const gate = createSetupGate();
		const hung = deferred();
		gate.run(() => hung.promise);
		const ready = track(gate.ready());
		await vi.advanceTimersByTimeAsync(9_999);
		expect(ready.settled).toBe(false);
		expect(gate.waiting()).toBe(true);
		await vi.advanceTimersByTimeAsync(1);
		expect(ready.settled).toBe(true);
		expect(gate.waiting()).toBe(false);
		// A later send still waits on a step that is in flight, with its own bound.
		const later = track(gate.ready());
		await vi.advanceTimersByTimeAsync(0);
		expect(later.settled).toBe(false);
		hung.resolve();
		await vi.advanceTimersByTimeAsync(0);
		expect(later.settled).toBe(true);
		expect(vi.getTimerCount()).toBe(0);
	});

	it('releases every concurrently held send when setup finishes', async () => {
		const gate = createSetupGate();
		const step = deferred();
		gate.run(() => step.promise);
		const first = gate.ready();
		const second = gate.ready();
		const firstState = track(first);
		const secondState = track(second);
		expect(gate.waiting()).toBe(true);
		await settle();
		expect([firstState.settled, secondState.settled]).toEqual([false, false]);
		step.resolve();
		await Promise.all([first, second]);
		expect(gate.waiting()).toBe(false);
	});

	it('keeps a live waiter counted while the step runs and nothing cancels it', async () => {
		const gate = createSetupGate();
		const step = deferred();
		gate.run(() => step.promise);
		const ready = track(gate.ready());
		await settle();
		expect(ready.settled).toBe(false);
		expect(gate.waiting()).toBe(true);
		step.resolve();
		await settle();
		expect(ready.settled).toBe(true);
	});

	it('releases every pending waiter on cancel while the step still runs', async () => {
		const gate = createSetupGate();
		const step = deferred<string>();
		const result = gate.run(() => step.promise);
		const first = track(gate.ready());
		const second = track(gate.ready());
		gate.cancelWaiters();
		expect(gate.waiting()).toBe(false);
		await settle();
		expect([first.settled, second.settled]).toEqual([true, true]);
		step.resolve('still running');
		await expect(result).resolves.toBe('still running');
	});

	it('holds a send that starts after a cancel until the running step ends', async () => {
		const gate = createSetupGate();
		const step = deferred();
		gate.run(() => step.promise);
		gate.ready();
		gate.cancelWaiters();
		const later = track(gate.ready());
		expect(gate.waiting()).toBe(true);
		await settle();
		expect(later.settled).toBe(false);
		step.resolve();
		await settle();
		expect(later.settled).toBe(true);
		expect(gate.waiting()).toBe(false);
	});

	it('leaves no timer to fire after a cancel, so a later waiter is counted once', async () => {
		vi.useFakeTimers();
		const gate = createSetupGate();
		const step = deferred();
		gate.run(() => step.promise);
		const cancelled = track(gate.ready());
		gate.cancelWaiters();
		await vi.advanceTimersByTimeAsync(0);
		expect(cancelled.settled).toBe(true);
		expect(vi.getTimerCount()).toBe(0);
		await vi.advanceTimersByTimeAsync(NEW_CHAT_SETUP_WAIT_MS + 1);
		expect(gate.waiting()).toBe(false);
		// A double release would leave the count at -1, which also reads as not waiting.
		const fresh = track(gate.ready());
		expect(gate.waiting()).toBe(true);
		step.resolve();
		await vi.advanceTimersByTimeAsync(0);
		expect(fresh.settled).toBe(true);
		expect(gate.waiting()).toBe(false);
		expect(vi.getTimerCount()).toBe(0);
	});

	it('does nothing on cancel when no send is waiting', async () => {
		const gate = createSetupGate();
		gate.cancelWaiters();
		expect(gate.waiting()).toBe(false);
		const step = deferred();
		gate.run(() => step.promise);
		gate.cancelWaiters();
		expect(gate.waiting()).toBe(false);
		const ready = track(gate.ready());
		expect(gate.waiting()).toBe(true);
		step.resolve();
		await settle();
		expect(ready.settled).toBe(true);
		expect(gate.waiting()).toBe(false);
	});
});

describe('moving a request queue to the chat id a send settles on', () => {
	const queued = (id: string) => ({ id, prompt: id, files: [] });

	it('puts the queued requests in front of those already under the new id and drops the old key', () => {
		const queues = {
			'': [queued('second'), queued('third')],
			'local:a': [queued('later')],
			other: [queued('elsewhere')]
		};
		expect(moveRequestQueue(queues, '', 'local:a')).toEqual({
			'local:a': [queued('second'), queued('third'), queued('later')],
			other: [queued('elsewhere')]
		});
		expect(queues[''].map((m) => m.id)).toEqual(['second', 'third']);
	});

	it('creates the new key when nothing is queued under it yet', () => {
		expect(moveRequestQueue({ '': [queued('second')] }, '', 'chat-1')).toEqual({
			'chat-1': [queued('second')]
		});
	});

	it('returns the same queues when nothing is queued under the old id or the id does not change', () => {
		const empty = { '': [], 'chat-1': [queued('kept')] };
		expect(moveRequestQueue(empty, '', 'chat-1')).toBe(empty);
		const missing = { 'chat-1': [queued('kept')] };
		expect(moveRequestQueue(missing, '', 'chat-1')).toBe(missing);
		const same = { '': [queued('second')] };
		expect(moveRequestQueue(same, '', '')).toBe(same);
	});
});

describe('deferred direct sends in a saved chat', () => {
	const fixture = () => {
		let login = 1;
		const queues = createRequestQueues<{ status: string }>(() => {
			const owner = login;
			return () => owner === login;
		});
		const add = (id: string, status = 'ready') =>
			queues.enqueue('A', { id, prompt: id, files: [{ status }] });
		return { queues, add, changeLogin: () => login++ };
	};

	it('sends the requested item alone, retaining order and attachments on retry', () => {
		const { queues, add } = fixture();
		add('first');
		add('second');
		add('third');
		expect(queues.prioritize('B', 'second')).toBe(false);
		expect(queues.prioritize('A', 'second')).toBe(true);
		expect(queues.prioritize('A', 'second')).toBe(false);
		const batch = queues.take('A')!;
		expect(batch.prompt).toBe('second');
		expect(batch.files).toEqual([{ status: 'ready' }]);
		add('fourth');
		batch.restore();
		expect(queues.current('A').map((item) => item.id)).toEqual([
			'first',
			'second',
			'third',
			'fourth'
		]);
		expect(queues.take('A')?.prompt).toBe('second');
		expect(queues.take('A')?.prompt).toBe('first\n\nthird\n\nfourth');
		expect(queues.take('A')).toBeNull();
	});

	it.each(['uploading', 'error'])(
		'holds a %s file without blocking an explicit ready send',
		(status) => {
			const { queues, add } = fixture();
			add('blocked', status);
			add('ready');
			expect(queues.prioritize('A', 'blocked')).toBe(false);
			expect(queues.take('A')).toBeNull();
			expect(queues.prioritize('A', 'ready')).toBe(true);
			expect(queues.take('A')?.prompt).toBe('ready');
			expect(queues.take('A')).toBeNull();
		}
	);

	it('holds all requests after a rejected stop until an explicit retry succeeds', () => {
		const { queues, add } = fixture();
		add('older');
		add('chosen');
		expect(queues.prioritize('A', 'chosen')).toBe(true);
		queues.requireStop('A', true);
		expect(queues.needsStop('A')).toBe(true);
		expect(queues.needsStop('B')).toBe(false);
		expect(queues.take('A')).toBeNull();
		expect(queues.prioritize('A', 'chosen')).toBe(true);
		expect(queues.take('A')).toBeNull();
		queues.requireStop('A', false);
		expect(queues.take('A')?.prompt).toBe('chosen');
		expect(queues.take('A')?.prompt).toBe('older');
	});

	it('keeps exactly the last valid priority across a failed stop and a rollback', () => {
		const { queues, add } = fixture();
		add('A');
		add('B');
		add('C');
		add('waiting', 'uploading');
		expect(queues.waitingForFiles('A', [])).toBe(true);
		expect(queues.waitingForFiles('B', [])).toBe(false);
		expect(queues.prioritize('A', 'A')).toBe(true);
		queues.requireStop('A', true);
		expect(queues.prioritize('A', 'B')).toBe(true);
		expect(queues.prioritize('A', 'waiting')).toBe(false);
		queues.requireStop('A', false);
		const first = queues.take('A')!;
		expect(first.prompt).toBe('B');
		queues.prioritize('A', 'C');
		first.restore();
		expect(
			queues
				.current('A')
				.filter((entry) => entry.immediate)
				.map((entry) => entry.id)
		).toEqual(['C']);
		expect(queues.take('A')?.prompt).toBe('C');
		expect(queues.current('A').map((entry) => entry.id)).toEqual(['A', 'B', 'waiting']);
	});

	it('a priority selected before a failure waits for an explicit retry in the saved chat', () => {
		const { queues, add } = fixture();
		add('retained');
		add('chosen');
		expect(queues.prioritize('A', 'chosen')).toBe(true);
		expect(queues.prioritize('A', 'chosen')).toBe(false);
		expect(queues.take('A', true)).toBeNull();
		expect(queues.prioritize('A', 'chosen', true)).toBe(true);
		expect(queues.take('A', true)?.prompt).toBe('chosen');
		expect(queues.take('A', true)).toBeNull();
		expect(queues.current('A').map((entry) => entry.id)).toEqual(['retained']);
		expect(queues.take('A', false)?.prompt).toBe('retained');
	});

	it('a failed explicit retry does not authorize draining any other message', () => {
		const { queues, add } = fixture();
		add('retained');
		add('chosen');
		expect(queues.prioritize('A', 'chosen', true)).toBe(true);
		queues.requireStop('A', true);
		expect(queues.take('A', true)).toBeNull();
		queues.requireStop('A', false);
		expect(queues.take('A', true)?.prompt).toBe('chosen');
		expect(queues.take('A', true)).toBeNull();
		expect(queues.prioritize('A', 'retained', true)).toBe(true);
		expect(queues.take('A', true)?.prompt).toBe('retained');
		expect(queues.take('A', true)).toBeNull();
	});

	it('does not send or reinsert a prior login’s requests after a switch', () => {
		const { queues, add, changeLogin } = fixture();
		add('in flight');
		const batch = queues.take('A')!;
		add('held');
		changeLogin();
		add('current');
		batch.restore();
		expect(queues.take('A')?.prompt).toBe('current');
		expect(queues.take('A')).toBeNull();
	});
});

it('removes visible queued text on logout before another chat action can use it', async () => {
	const { user, chatRequestQueues } = await import('$lib/stores');
	const { get } = await import('svelte/store');
	const profile = {
		id: 'reader',
		role: 'user',
		name: 'Reader',
		email: 'reader@example.test',
		profile_image_url: '',
		permissions: {}
	};
	const previous = get(user);
	vi.stubGlobal('localStorage', { token: crypto.randomUUID() });
	try {
		user.set(profile);
		const item = { id: 'one', prompt: 'only for reader', files: [] };
		chatRequestQueues.enqueue('saved', item);
		user.set({ ...profile });
		expect(get(chatRequestQueues)).toEqual({ saved: [item] });
		user.set(undefined);
		expect(get(chatRequestQueues)).toEqual({});
	} finally {
		chatRequestQueues.set({});
		user.set(previous);
		vi.unstubAllGlobals();
	}
});
