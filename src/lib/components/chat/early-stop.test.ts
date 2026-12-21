import { describe, expect, it } from 'vitest';
import { createEarlyStop, markRepliesDone } from './early-stop';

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
