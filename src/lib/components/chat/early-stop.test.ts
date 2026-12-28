import { afterEach, describe, expect, it, vi } from 'vitest';
import { createEarlyStop, endInterruptedReplies, failReplies, markRepliesDone } from './early-stop';

// A user message u1 with replies a1 and a2 (a multi-model send), and an older turn u0/a0.
const history = () => ({
	u0: { id: 'u0', role: 'user', parentId: null, childrenIds: ['a0'] },
	a0: { id: 'a0', role: 'assistant', parentId: 'u0', childrenIds: [], done: true },
	u1: { id: 'u1', role: 'user', parentId: 'a0', childrenIds: ['a1', 'a2'] },
	a1: { id: 'a1', role: 'assistant', parentId: 'u1', childrenIds: [], done: false },
	a2: { id: 'a2', role: 'assistant', parentId: 'u1', childrenIds: [], done: false }
});

describe('early stop', () => {
	it('records a stop only for a send marked pending', () => {
		const early = createEarlyStop();
		const messages = history();
		expect(early.stop(messages, messages.a1)).toBe(false);
		expect(early.stopped('a1')).toBe(false);
		expect(early.busy({ messages })).toBe(false);

		early.mark(['a1', 'a2']);
		expect(early.stop(messages, messages.a1)).toBe(true);
		expect(early.stopped('a1')).toBe(true);
		expect(early.busy({ messages })).toBe(true);
	});

	it('records the stop for every pending reply of a multi-model send', () => {
		const early = createEarlyStop();
		const messages = history();
		early.mark(['a1', 'a2']);
		early.stop(messages, messages.a2);
		expect(early.stopped('a1')).toBe(true);
		expect(early.stopped('a2')).toBe(true);
		expect(early.stopped('a0')).toBe(false);
	});

	it('reports no stop for a reply with no parent or no reply at all', () => {
		const early = createEarlyStop();
		early.mark(['a1']);
		expect(early.stop(history(), { id: 'a1', parentId: null })).toBe(false);
		expect(early.stop(history(), null)).toBe(false);
		expect(early.stopped('a1')).toBe(false);
	});

	it('an answer consumes both marks and asks the queue to move on', () => {
		const early = createEarlyStop();
		const messages = history();
		early.mark(['a1', 'a2']);
		early.stop(messages, messages.a1);
		expect(early.consume(['a1', 'a2'], messages)).toBe(true);
		expect(early.stopped('a1')).toBe(false);
		expect(early.stopped('a2')).toBe(false);
		expect(early.busy({ messages })).toBe(false);
		// Consumed: a later Stop for the same ids records nothing, and a second consume is a no-op.
		expect(early.stop(messages, messages.a1)).toBe(false);
		expect(early.consume(['a1', 'a2'], messages)).toBe(false);
	});

	it('an error answer consumes the marks but does not move the queue', () => {
		const early = createEarlyStop();
		const messages = history();
		early.mark(['a1', 'a2']);
		early.stop(messages, messages.a1);
		const failed = { ...messages, a1: { ...messages.a1, error: { content: 'boom' } } };
		expect(early.consume(['a1', 'a2'], failed)).toBe(false);
		expect(early.stopped('a1')).toBe(false);
		expect(early.busy({ messages: failed })).toBe(false);
	});

	it('an early return without a stop consumes the pending mark', () => {
		const early = createEarlyStop();
		const messages = history();
		early.mark(['a1', 'a2']);
		expect(early.consume(['a1', 'a2'], messages)).toBe(false);
		expect(early.stop(messages, messages.a1)).toBe(false);
		expect(early.busy({ messages })).toBe(false);
	});

	it('a retired send keeps its stop but no longer holds another chat or moves its queue', () => {
		const early = createEarlyStop();
		const messages = history();
		early.mark(['a1', 'a2']);
		early.stop(messages, messages.a1);
		const otherChat = { n0: { id: 'n0', parentId: null, childrenIds: [] } };
		expect(early.busy({ messages: otherChat })).toBe(false);
		expect(early.stopped('a1')).toBe(true);
		expect(early.consume(['a1', 'a2'], otherChat)).toBe(false);
		expect(early.stopped('a1')).toBe(false);
	});

	it('keeps sends apart: consuming one leaves the other pending', () => {
		const early = createEarlyStop();
		const messages = history();
		early.mark(['a0']);
		early.mark(['a1', 'a2']);
		early.consume(['a0'], messages);
		expect(early.stop(messages, messages.a1)).toBe(true);
		expect(early.stopped('a0')).toBe(false);
	});
});

describe('early stop busy', () => {
	it('is busy while the current reply is generating, as before the early stop existed', () => {
		const early = createEarlyStop();
		const messages = history();
		expect(early.busy({ messages, currentId: 'a1' })).toBe(true);
		expect(early.busy({ messages, currentId: 'a0' })).toBe(false);
		expect(early.busy({ messages, currentId: 'u1' })).toBe(false);
		expect(early.busy({ messages, currentId: null })).toBe(false);
	});

	it('stays busy after the stopped reply is done, until the answer consumes it', () => {
		const early = createEarlyStop();
		const messages = history();
		early.mark(['a1', 'a2']);
		early.stop(messages, messages.a1);
		markRepliesDone(messages, messages.a1);
		expect(early.busy({ messages, currentId: 'a2' })).toBe(true);
		early.consume(['a1', 'a2'], messages);
		expect(early.busy({ messages, currentId: 'a2' })).toBe(false);
	});

	it('holds only while a stopped send of this history is unanswered, generating or not', () => {
		const early = createEarlyStop();
		const messages = history();
		expect(early.held(messages)).toBe(false);
		early.mark(['a1', 'a2']);
		expect(early.held(messages), 'pending without a stop').toBe(false);
		early.stop(messages, messages.a1);
		expect(early.held(messages)).toBe(true);
		expect(early.held({ n0: { id: 'n0', parentId: null, childrenIds: [] } })).toBe(false);
		early.consume(['a1', 'a2'], messages);
		expect(early.held(messages)).toBe(false);
		expect(early.busy({ messages, currentId: 'a1' }), 'generating is not held').toBe(true);
		expect(early.held(messages)).toBe(false);
	});

	it('mark returns the ids it marked', () => {
		expect(createEarlyStop().mark(['a1', 'a2'])).toEqual(['a1', 'a2']);
	});
});

describe('early stop unnamed', () => {
	it('is true only while the chat has no id and a send of this history is pending (#1236)', () => {
		const early = createEarlyStop();
		const messages = history();
		expect(early.unnamed('', { messages }), 'nothing pending').toBe(false);
		early.mark(['a1', 'a2']);
		expect(early.unnamed('', { messages }), 'no id, a pending send').toBe(true);
		expect(early.unnamed('chat-1', { messages }), 'the chat has its id').toBe(false);
		expect(early.unnamed('', { messages: { n0: { id: 'n0' } } }), 'another history').toBe(false);
		early.consume(['a1', 'a2'], messages);
		expect(early.unnamed('', { messages }), 'the send exited').toBe(false);
	});

	it('covers a send stopped before its answer', () => {
		const early = createEarlyStop();
		const messages = history();
		early.mark(['a1', 'a2']);
		early.stop(messages, messages.a1);
		markRepliesDone(messages, messages.a1);
		expect(early.held(messages)).toBe(true);
		expect(early.unnamed('', { messages })).toBe(true);
	});
});

describe('early stop waits', () => {
	it('waits while a stopped send of this history is unanswered, in a chat with its id', () => {
		const early = createEarlyStop();
		const messages = history();
		early.mark(['a1', 'a2']);
		early.stop(messages, messages.a1);
		expect(early.waits('chat-1', { messages }), 'held').toBe(true);
		early.consume(['a1', 'a2'], messages);
		expect(early.waits('chat-1', { messages }), 'answered').toBe(false);
	});

	it('waits while a chat without an id has a pending send, stopped or not', () => {
		const early = createEarlyStop();
		const messages = history();
		early.mark(['a1', 'a2']);
		expect(early.waits('', { messages }), 'unnamed').toBe(true);
	});

	it('does not wait when nothing is pending', () => {
		const early = createEarlyStop();
		const messages = history();
		expect(early.waits('', { messages })).toBe(false);
		expect(early.waits('chat-1', { messages })).toBe(false);
	});

	it('does not wait for a send pending without a stop in a chat with its id', () => {
		const early = createEarlyStop();
		const messages = history();
		early.mark(['a1', 'a2']);
		expect(early.waits('chat-1', { messages })).toBe(false);
	});
});

describe('markRepliesDone', () => {
	it('marks every reply of the parent done and leaves other turns alone', () => {
		const messages = history();
		markRepliesDone(messages, messages.a1);
		expect([messages.a1.done, messages.a2.done]).toEqual([true, true]);
		expect(messages.a0.done).toBe(true);
	});

	it('does nothing for a reply without a parent or a missing reply', () => {
		const messages = history();
		markRepliesDone(messages, { id: 'a1', parentId: null });
		markRepliesDone(messages, null);
		expect([messages.a1.done, messages.a2.done]).toEqual([false, false]);
	});
});

describe('failReplies', () => {
	const error = { content: 'boom' };
	// u1's replies a1 (failed and done) and a2 with `a2` applied; u0's reply a0 is done.
	const failedA1 = (a2: Record<string, unknown> = {}) => {
		const messages = history();
		return {
			...messages,
			a1: { ...messages.a1, error, done: true },
			a2: { ...messages.a2, ...a2 }
		};
	};

	it('(U13) ends every pending reply the request named, and only those', () => {
		const pending = failedA1();
		failReplies(pending, ['a1', 'a2'], error);
		expect(pending.a2, 'a pending reply gets the error').toEqual({
			...history().a2,
			error,
			done: true
		});
		expect(pending.a1, 'the failed reply keeps its error').toEqual(failedA1().a1);

		const answered = failedA1({ done: true, content: 'hello' });
		failReplies(answered, ['a1', 'a2'], error);
		expect(answered.a2, 'a finished reply keeps its content').toEqual(
			failedA1({ done: true, content: 'hello' }).a2
		);

		const otherRequest = failedA1();
		failReplies(otherRequest, ['a1'], error);
		expect(otherRequest.a2, "another request's pending reply").toEqual(history().a2);

		const stopped = failedA1({ done: true });
		failReplies(stopped, ['a1', 'a2'], error);
		expect(stopped.a2, 'a column that Stop ended').toEqual({ ...history().a2, done: true });

		const missing = failedA1();
		expect(() => failReplies(missing, ['a1', 'x'], error), 'an id with no message').not.toThrow();
		expect(missing, 'nothing is added').toEqual(failedA1());

		const unnamed = failedA1();
		failReplies(unnamed, undefined, error);
		expect(unnamed, 'a request that named no list').toEqual(failedA1());
	});
});

describe('endInterruptedReplies', () => {
	// The history of a loaded chat with every reply done (a0 has the child u1, a2 is current), and
	// `message` in place of the message with its id.
	const loaded = (message: { id: string } & Record<string, unknown>) => {
		const messages = history();
		return {
			...messages,
			a0: { ...messages.a0, childrenIds: ['u1'] },
			a1: { ...messages.a1, done: true },
			a2: { ...messages.a2, done: true },
			[message.id]: message
		};
	};
	const notSet = { id: 'a2', role: 'assistant', parentId: 'u1', childrenIds: [] };
	const upper = { ...loaded(history().a0).a0, done: false };
	const finished = { ...history().a2, done: true, content: 'hello' };
	// A call that is not the one `waits` accepts: a reply paused for a tool approval.
	const call = { type: 'function_call', call_id: 'call-1', name: 'run_command', arguments: '{}' };
	const approval = { ...history().a2, output: [call] };

	it('(U14) a load with no active task ends every reply that is not done, unless it waits', () => {
		const ended = (message: object) => ({ ...message, done: true });
		const rows = [
			{ row: 'a: the current reply', message: history().a2, after: ended(history().a2) },
			{ row: 'b: another column', message: history().a1, after: ended(history().a1) },
			{ row: 'c: a reply further up', message: upper, after: ended(upper) },
			{ row: 'd: done not set', message: notSet, after: ended(notSet) },
			{ row: 'e: a reply that waits', message: history().a2, waits: true, after: history().a2 },
			{ row: 'f: a finished reply', message: finished, after: finished, asked: false },
			{ row: 'g: a user message', message: history().u1, after: history().u1, asked: false },
			{ row: 'h: a pending tool approval', message: approval, after: ended(approval) },
			// The current reply and another column are not done, and the chat has a task id.
			{
				row: 'i: a task id',
				message: history().a2,
				column: history().a1,
				tasks: ['task-1'],
				after: history().a2,
				asked: false
			}
		];
		// Rows a–h pass an empty task list.
		for (const { row, message, column, tasks = [], waits = false, after, asked = true } of rows) {
			const before = { ...loaded(message), ...(column && { [column.id]: column }) };
			const messages = structuredClone(before);
			const stub = vi.fn(() => waits);
			endInterruptedReplies(messages, tasks, stub);
			expect(messages, row).toStrictEqual({ ...before, [message.id]: after });
			if (!asked) expect(stub, `${row}: waits is not asked`).not.toHaveBeenCalled();
			else expect(stub.mock.calls, `${row}: waits is asked about it`).toEqual([[after]]);
		}
	});
});

// The chat record and the release callbacks are module-level, shared by every case of this file:
// each case consumes or drops what it records, and its instances are disposed after it (#1245).
describe('early stop held by chat id', () => {
	const created: { dispose: () => void }[] = [];
	const instance = (onRelease?: (chatId: string) => void) => {
		const early = createEarlyStop(onRelease);
		created.push(early);
		return early;
	};
	afterEach(() => created.splice(0).forEach((early) => early.dispose()));
	const idle = { messages: {}, currentId: null };
	// Marks u1's replies pending and stops them in `chatId`.
	const stopIn = <M extends ReturnType<typeof history>>(
		early: ReturnType<typeof createEarlyStop>,
		chatId: string,
		messages: M
	) => {
		early.mark(['a1', 'a2']);
		early.stop(messages, messages.a1, chatId);
		return messages;
	};
	// A second send in C: user message u2 with reply b1.
	const second = () => ({
		...history(),
		u2: { id: 'u2', role: 'user', parentId: 'a0', childrenIds: ['b1'] },
		b1: { id: 'b1', role: 'assistant', parentId: 'u2', childrenIds: [], done: false }
	});

	it('keeps continuations of the same reply ID in different saved chats independent', () => {
		const onRelease = vi.fn();
		const early = instance(onRelease);
		const messages = history();
		const a = early.mark(['a1'], 'A');
		const b = early.mark(['a1'], 'B');
		expect(early.stop(messages, messages.a1, 'A')).toBe(true);
		expect(early.held(messages, 'B')).toBe(false);
		expect(early.stopped('a1', 'B')).toBe(false);
		expect(early.stop(messages, messages.a1, 'B')).toBe(true);
		expect(early.stopped('a1', 'B')).toBe(true);
		early.consume(a, {});
		expect(onRelease.mock.calls).toEqual([['A']]);
		expect(early.held(messages, 'B')).toBe(true);
		early.consume(b, {});
		expect(onRelease.mock.calls).toEqual([['A'], ['B']]);
	});

	it('a retired continuation cannot clear a later attempt on the same reply', () => {
		const early = instance();
		const messages = history();
		const first = early.mark(['a1'], 'C');
		const next = early.mark(['a1'], 'C');
		early.drop(first);
		expect(early.stop(messages, messages.a1, 'C')).toBe(true);
		expect(early.consume(first, messages)).toBe(false);
		expect(early.held(messages, 'C')).toBe(true);
		expect(early.consume(next, messages)).toBe(true);
	});

	it.each(['first', 'last'])(
		'waits for both stops when the initial stop completes %s',
		async (order) => {
			const release = vi.fn();
			const early = instance(release);
			const messages = stopIn(early, 'A', history());
			const initial = Promise.withResolvers<void>();
			const waiting = early.duringStop('A', () => initial.promise);
			if (order === 'first') {
				initial.resolve();
				await waiting;
			} else {
				early.consume(['a1', 'a2'], messages);
			}
			expect(early.held({}, 'A')).toBe(true);
			expect(early.held({}, 'B')).toBe(false);
			expect(release).not.toHaveBeenCalled();
			if (order === 'first') early.consume(['a1', 'a2'], messages);
			else initial.resolve();
			await waiting;
			expect(early.held({}, 'A')).toBe(false);
			expect(release.mock.calls).toEqual([['A']]);
		}
	);

	it('an adopted answer still defers normal drain until its refresh ends, but can receive cancellation', async () => {
		const release = vi.fn();
		const early = instance(release);
		const messages = history();
		const ids = early.mark(['a1', 'a2']);
		early.answered(ids);
		expect(early.stop(messages, messages.a1, 'A')).toBe(false);
		const response = Promise.withResolvers<void>();
		const stopping = early.duringStop(
			'A',
			async (active) => {
				await response.promise;
				return active();
			},
			'a1'
		);
		early.consume(ids, {});
		expect(early.held(messages, 'A')).toBe(true);
		early.cancelled('B', 'a1');
		early.cancelled('A', 'a0');
		expect(early.held(messages, 'A')).toBe(true);
		early.cancelled('A', 'a1');
		expect(early.held(messages, 'A')).toBe(false);
		response.resolve();
		expect(await stopping).toBe(false);
		expect(release).not.toHaveBeenCalled();
	});

	it('an explicit cancel cannot end a stop issued before the HTTP answer', async () => {
		const early = instance();
		const messages = history();
		const ids = early.mark(['a1'], 'A');
		expect(early.stop(messages, messages.a1, 'A')).toBe(true);
		const response = Promise.withResolvers<void>();
		const stopping = early.duringStop('A', () => response.promise);
		early.answered(ids);
		early.cancelled('A', 'a1');
		expect(early.held(messages, 'A')).toBe(true);
		early.consume(ids, {});
		expect(early.held(messages, 'A')).toBe(true);
		response.resolve();
		await stopping;
		expect(early.held(messages, 'A')).toBe(false);
	});

	it('(U1) holds the stopped chat whatever its history shows, and no other chat', () => {
		const early = instance();
		const messages = stopIn(early, 'C', history());
		expect(early.held({}, 'C'), 'C, an empty history').toBe(true);
		expect(early.held({}, 'B'), 'another chat').toBe(false);
		expect(early.held({}, ''), 'no chat id').toBe(false);
		early.consume(['a1', 'a2'], messages);
	});

	it('(U2) holds the stopped chat in another instance', () => {
		const early = instance();
		const other = instance();
		const messages = stopIn(early, 'C', history());
		expect(other.held({}, 'C'), 'held').toBe(true);
		expect(other.busy(idle, 'C'), 'busy').toBe(true);
		expect(other.waits('C', { messages: {} }), 'waits').toBe(true);
		early.consume(['a1', 'a2'], messages);
	});

	it('(U3) the answer releases the chat to every instance once, already unheld', () => {
		const seen: unknown[] = [];
		const onRelease = vi.fn((chatId: string) =>
			seen.push([early.held({}, chatId), early.busy(idle, chatId)])
		);
		const otherRelease = vi.fn();
		const early = instance(onRelease);
		const other = instance(otherRelease);
		stopIn(early, 'C', history());
		expect(early.consume(['a1', 'a2'], {}), 'the reply is gone: no own advance').toBe(false);
		expect([early.held({}, 'C'), other.held({}, 'C')], 'released in both').toEqual([false, false]);
		expect(onRelease.mock.calls).toEqual([['C']]);
		expect(otherRelease.mock.calls).toEqual([['C']]);
		expect(seen, 'neither held nor busy inside the callback').toEqual([[false, false]]);
	});

	it('(U4) two stopped sends in C: the chat is released by the second answer only', () => {
		const onRelease = vi.fn();
		const early = instance(onRelease);
		const messages = stopIn(early, 'C', second());
		early.mark(['b1']);
		early.stop(messages, messages.b1, 'C');
		early.consume(['a1', 'a2'], {});
		expect(early.held({}, 'C'), 'the second send still holds C').toBe(true);
		expect(onRelease).not.toHaveBeenCalled();
		early.consume(['b1'], {});
		expect(early.held({}, 'C'), 'released').toBe(false);
		expect(onRelease.mock.calls).toEqual([['C']]);
	});

	it('(U5) a chat with no id records nothing for the chat and keeps the reply-id match', () => {
		const onRelease = vi.fn();
		const early = instance(onRelease);
		const messages = stopIn(early, '', history());
		expect(early.held({}, ''), 'no chat record').toBe(false);
		expect(early.held(messages, ''), 'the reply-id match').toBe(true);
		early.consume(['a1', 'a2'], messages);
		expect(onRelease).not.toHaveBeenCalled();
	});

	it('(U6) a disposed instance is not told of a release', () => {
		const disposedRelease = vi.fn();
		const liveRelease = vi.fn();
		const disposed = instance(disposedRelease);
		const early = instance(liveRelease);
		disposed.dispose();
		stopIn(early, 'C', history());
		early.consume(['a1', 'a2'], {});
		expect(liveRelease.mock.calls).toEqual([['C']]);
		expect(disposedRelease).not.toHaveBeenCalled();
	});

	it('(U7) the exit of a send that was never stopped releases nothing', () => {
		const onRelease = vi.fn();
		const early = instance(onRelease);
		stopIn(early, 'C', second());
		early.mark(['b1']);
		expect(early.consume(['b1'], {})).toBe(false);
		expect(early.held({}, 'C'), 'the stopped send still holds C').toBe(true);
		expect(onRelease).not.toHaveBeenCalled();
		early.consume(['a1', 'a2'], {});
		expect(onRelease.mock.calls, 'the stopped send releases C').toEqual([['C']]);
	});

	it('(U8) a failed stopped send ends the hold and releases the chat to every instance', () => {
		const onRelease = vi.fn();
		const otherRelease = vi.fn();
		const early = instance(onRelease);
		instance(otherRelease);
		const messages = stopIn(early, 'C', history());
		expect(early.held({}, 'C'), 'held before the answer').toBe(true);
		const failed = { ...messages, a1: { ...messages.a1, error: { content: 'boom' } } };
		expect(early.consume(['a1', 'a2'], failed), 'no own advance after a failure').toBe(false);
		expect(early.held({}, 'C'), 'the hold ended').toBe(false);
		expect(onRelease.mock.calls).toEqual([['C']]);
		expect(otherRelease.mock.calls).toEqual([['C']]);
	});

	it('(U9) a dropped send ends the hold quietly, and its later exit releases nothing', () => {
		const onRelease = vi.fn();
		const early = instance(onRelease);
		const messages = stopIn(early, 'C', history());
		expect(early.held({}, 'C'), 'held before the drop').toBe(true);
		early.drop(['a1', 'a2']);
		expect(early.held({}, 'C'), 'no chat record').toBe(false);
		expect(early.held(messages, ''), 'no reply-id record').toBe(false);
		expect(onRelease).not.toHaveBeenCalled();
		expect(early.consume(['a1', 'a2'], messages)).toBe(false);
		expect(onRelease).not.toHaveBeenCalled();
	});

	it('(U11) a drop with the history marks each dropped reply in it done, and only those', () => {
		const early = instance();
		const messages = history();
		early.mark(['a1', 'gone']);
		early.drop(['a1', 'gone'], messages);
		expect([messages.a1.done, messages.a2.done], 'a1 done, a2 not dropped').toEqual([true, false]);
		expect('gone' in messages, 'an id not in the history is skipped').toBe(false);
		expect(early.unnamed('', { messages }), 'the ids no longer count').toBe(false);
		for (const without of [undefined, false] as const) {
			const untouched = history();
			early.mark(['a1', 'a2']);
			early.drop(['a1', 'a2'], without);
			expect([untouched.a1.done, untouched.a2.done], `drop(ids, ${without})`).toEqual([
				false,
				false
			]);
			expect(early.unnamed('', { messages: untouched }), 'dropped').toBe(false);
		}
	});
});

describe('early stop failed', () => {
	const { failed, orphan } = createEarlyStop();
	const error = { content: 'boom' };
	// u1's reply a1 is the current reply unless `currentId` says otherwise.
	const withA1 = (a1: Record<string, unknown>, currentId = 'a1') => ({
		messages: { ...history(), a1: { ...history().a1, done: true, ...a1 } },
		currentId
	});

	it('(U10) is true only when the current reply has an error and no content', () => {
		expect(failed(withA1({ error })), 'an error, no content').toBe(true);
		expect(failed(withA1({ error, content: 'partial' })), 'an error with content').toBe(false);
		expect(failed(withA1({ content: 'hello' })), 'a finished reply').toBe(false);
		expect(failed(withA1({ error }, 'a0')), 'the failed reply is not current').toBe(false);
		expect(failed({ messages: {}, currentId: null }), 'an empty history').toBe(false);
	});

	it('(U12) orphan: no chat id, a failed reply anywhere, and a send that names nothing', () => {
		const pendingColumn = withA1({ error }, 'a2');
		const pair = withA1({ content: 'pair' });
		const pairUnder = { ...pair, messages: { ...pair.messages, a0: { ...history().a0, error } } };
		expect(orphan('', withA1({ error }), false), 'a failed current reply').toBe(true);
		expect(orphan('', pendingColumn, false), 'a failed column, another pending').toBe(true);
		expect(orphan('', pairUnder, false), 'a done reply under a failed one').toBe(true);
		expect(orphan('c1', withA1({ error }), false), 'a chat with an id').toBe(false);
		expect(orphan('', withA1({ error }), true), 'a note draft or temporary chat').toBe(false);
		expect(orphan('', withA1({ content: 'hello' }, 'u1'), false), 'a user message').toBe(false);
		expect(orphan('', withA1({ content: 'hello' }), false), 'a reply with no error').toBe(false);
		expect(orphan('', withA1({ error, content: 'partial' }), false), 'an error with content').toBe(
			false
		);
	});
});
