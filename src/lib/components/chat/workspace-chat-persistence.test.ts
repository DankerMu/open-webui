import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { get } from 'svelte/store';
import {
	createWorkspaceChatPersistence,
	FIRST_SEND_EVENT_LIMIT,
	persistInitialChat
} from './workspace-chat-persistence';
import { chatId, settings, temporaryChatEnabled } from '$lib/stores';

const previousSettings = get(settings);
const previousChatId = get(chatId);
const previousTemporary = get(temporaryChatEnabled);
beforeEach(() => {
	settings.set({ autoFollowUps: false });
	chatId.set('');
	temporaryChatEnabled.set(false);
});
afterEach(() => {
	settings.set(previousSettings);
	chatId.set(previousChatId);
	temporaryChatEnabled.set(previousTemporary);
});

describe('workspace chat persistence boundary', () => {
	it('shares an unsaved persistence while blocking first Send until the same server id is adopted', async () => {
		const owner = createWorkspaceChatPersistence();
		let resolveSave: (id: string) => void = () => {};
		let creates = 0;
		let activeId: string | null = null;
		const save = () => {
			creates++;
			return new Promise<string>((resolve) => {
				resolveSave = resolve;
			});
		};
		const options = {
			chatId: null,
			enabled: true,
			temporary: false,
			embedded: false,
			isCurrent: () => activeId === null || activeId === 'server-id',
			wasEmpty: true,
			save
		};
		const first = owner.ensureSavedChat(options);
		const second = owner.ensureSavedChat(options);
		expect(creates).toBe(1);
		const pendingSend = owner.beginSend(
			() => activeId,
			() => false,
			false,
			options,
			() => options
		);
		expect(pendingSend).toBeInstanceOf(Promise);
		activeId = 'server-id';
		resolveSave('server-id');
		await expect(first).resolves.toBe('server-id');
		await expect(second).resolves.toBe('server-id');
		expect(owner.generationTasks('server-id', { messages: {} }, 'first', false)).toEqual({
			title_generation: true,
			tags_generation: true,
			follow_up_generation: false
		});
		const send = await pendingSend;
		expect(send?.first).toBe(false);
		owner.finishSend(send!.epoch);
		expect(
			owner.generationTasks(
				'server-id',
				{
					messages: { first: { role: 'assistant', done: true } }
				},
				'first',
				false
			)
		).toEqual({ follow_up_generation: false });
	});

	it('rejects retired or unsaveable context and leaves newer chat identity untouched', async () => {
		const owner = createWorkspaceChatPersistence();
		let finish: (id: string) => void = () => {};
		let adoptedId: string | null = null;
		const save = async (canAdopt: () => boolean) =>
			persistInitialChat({
				temporary: false,
				create: () =>
					new Promise<{ id: string }>((resolve) => {
						finish = (id) => resolve({ id });
					}),
				createTemporary: async () => 'temporary:session',
				isCurrent: (id) => canAdopt() && adoptedId === id,
				adopt: async (created) => {
					adoptedId = created.id;
				},
				updateUrl: () => {
					throw new Error('retired context changed URL');
				},
				tick: async () => {},
				refreshList: async () => {},
				refreshFolder: async () => {},
				clearFolder: () => {},
				hasFolder: false,
				embedded: false
			});
		const options = {
			chatId: null,
			enabled: true,
			temporary: false,
			embedded: false,
			isCurrent: () => true,
			wasEmpty: true,
			save
		};
		const pending = owner.ensureSavedChat(options);
		owner.retire();
		finish('stale-server-id');
		await expect(pending).resolves.toBeNull();
		expect(adoptedId).toBeNull();
		await expect(
			owner.ensureSavedChat({ ...options, chatId: 'temporary:session' })
		).resolves.toBeNull();
		await expect(owner.ensureSavedChat({ ...options, chatId: 'channel:abc' })).resolves.toBeNull();
		await expect(owner.ensureSavedChat({ ...options, chatId: 'default' })).resolves.toBeNull();
	});

	it('marks an in-flight first Send pending and releases it without parallel persistence', async () => {
		const owner = createWorkspaceChatPersistence();
		const source = {};
		const pending = owner.beginSend(
			() => null,
			() => false,
			false,
			source,
			() => source
		);
		expect(get(owner.firstSendPending)).toBe(true);
		const send = await pending;
		expect(send?.first).toBe(true);
		let saves = 0;
		const result = await owner.ensureSavedChat({
			chatId: null,
			enabled: true,
			temporary: false,
			embedded: false,
			isCurrent: () => true,
			wasEmpty: true,
			save: async () => {
				saves++;
				return 'parallel';
			}
		});
		expect(result).toBeNull();
		expect(saves).toBe(0);
		owner.finishSend(send!.epoch);
		expect(get(owner.firstSendPending)).toBe(false);
	});

	it('retires an in-flight first Send when temporary mode changes', async () => {
		const owner = createWorkspaceChatPersistence();
		owner.observeTemporary(false);
		const source = {};
		const pending = owner.beginSend(
			() => null,
			() => false,
			false,
			source,
			() => source
		);
		expect(get(owner.firstSendPending)).toBe(true);
		owner.observeTemporary(true);
		const first = await pending;
		expect(first?.canAdopt()).toBe(false);
		expect(get(owner.firstSendPending)).toBe(false);
	});
	it('runs the retire callback on every retirement, including a temporary-mode change', () => {
		const onRetire = vi.fn();
		const owner = createWorkspaceChatPersistence(onRetire);
		owner.observeTemporary(false);
		expect(onRetire).not.toHaveBeenCalled();
		owner.retire();
		expect(onRetire).toHaveBeenCalledTimes(1);
		owner.observeTemporary(true);
		owner.observeTemporary(true);
		expect(onRetire).toHaveBeenCalledTimes(2);
	});
	it('reports a later send in a saved or temporary chat as retired once its context retires', () => {
		const owner = createWorkspaceChatPersistence();
		const source = {};
		const send = owner.beginSend(
			() => 'saved-chat',
			() => false,
			false,
			source,
			() => source
		);
		expect(send instanceof Promise).toBe(false);
		const { epoch, first } = send as Exclude<typeof send, Promise<unknown>>;
		expect(first).toBe(false);
		expect(owner.current(epoch)).toBe(true);
		owner.retire();
		expect(owner.current(epoch)).toBe(false);
	});
	it('keeps first-message generation eligible after an unsuccessful workspace-precreated send', async () => {
		const owner = createWorkspaceChatPersistence();
		const id = 'server-chat';
		await owner.ensureSavedChat({
			chatId: null,
			enabled: true,
			temporary: false,
			embedded: false,
			isCurrent: () => true,
			wasEmpty: true,
			save: async () => id
		});
		const source = {};
		const attempt = await owner.beginSend(
			() => id,
			() => false,
			false,
			source,
			() => source
		);
		expect(attempt?.first).toBe(false);
		expect(owner.generationTasks(id, { messages: {} }, 'first', false)).toMatchObject({
			title_generation: true,
			tags_generation: true
		});

		// The first assistant attempt failed; no completed assistant exists yet.
		owner.finishSend(attempt!.epoch);
		const failed = {
			messages: {
				first: {
					role: 'assistant',
					done: true,
					error: { content: 'request failed' }
				}
			}
		};
		expect(owner.generationTasks(id, failed, 'retry', false)).toMatchObject({
			title_generation: true,
			tags_generation: true
		});
		expect(
			owner.generationTasks(
				id,
				{
					messages: { first: { role: 'assistant', done: true } }
				},
				'retry',
				false
			)
		).not.toHaveProperty('title_generation');
	});
	it('settles a rejecting sibling-owned create for concurrent Workspace and Send consumers', async () => {
		const owner = createWorkspaceChatPersistence();
		const history = {};
		let failCreate: (error: Error) => void = () => {};
		let creates = 0;
		let workspaceCreates = 0;
		const sibling = owner.persistSiblingMessages({
			activeHistory: () => history,
			create: () => {
				creates++;
				return new Promise<string>((_resolve, reject) => {
					failCreate = reject;
				});
			},
			update: async () => {
				throw new Error('A failed create cannot update a chat');
			}
		});
		const workspace = owner.ensureSavedChat({
			chatId: null,
			enabled: true,
			temporary: false,
			embedded: false,
			isCurrent: () => true,
			wasEmpty: false,
			save: async () => {
				workspaceCreates++;
				return 'duplicate';
			}
		});
		const send = owner.beginSend(
			() => get(chatId),
			() => get(temporaryChatEnabled),
			false,
			history,
			() => history
		);
		await vi.waitFor(() => expect(creates).toBe(1));
		failCreate(new Error('backend create failed'));
		const outcomes = await Promise.allSettled([sibling, workspace, Promise.resolve(send)]);
		expect(outcomes[0]).toMatchObject({ status: 'fulfilled', value: null });
		expect(outcomes[1]).toMatchObject({ status: 'fulfilled', value: null });
		expect(outcomes[2]).toMatchObject({ status: 'fulfilled', value: { first: true } });
		expect(workspaceCreates).toBe(0);
		expect(creates).toBe(1);
		expect(get(owner.firstSendPending)).toBe(true);
	});

	it('creates once with current generated history after an earlier Workspace save fails', async () => {
		const owner = createWorkspaceChatPersistence();
		const history = {};
		let finishWorkspace: (id: string | null) => void = () => {};
		let creates = 0;
		const workspace = owner.ensureSavedChat({
			chatId: null,
			enabled: true,
			temporary: false,
			embedded: false,
			isCurrent: () => true,
			wasEmpty: true,
			save: () =>
				new Promise<string | null>((resolve) => {
					finishWorkspace = resolve;
				})
		});
		const sibling = owner.persistSiblingMessages({
			activeHistory: () => history,
			create: async () => {
				creates++;
				chatId.set('new-server-id');
				return 'new-server-id';
			},
			update: async () => {
				throw new Error('No accepted id exists to update');
			}
		});
		finishWorkspace(null);
		await expect(workspace).resolves.toBeNull();
		await expect(sibling).resolves.toBe('new-server-id');
		expect(creates).toBe(1);
		expect(get(chatId)).toBe('new-server-id');
	});

	it.each(['navigation', 'temporary mode'] as const)(
		'does not retry or adopt a joined obsolete Workspace save after %s',
		async (transition) => {
			const owner = createWorkspaceChatPersistence();
			owner.observeTemporary(false);
			let history = {};
			let finishWorkspace: (id: string | null) => void = () => {};
			let creates = 0;
			let updates = 0;
			const workspace = owner.ensureSavedChat({
				chatId: null,
				enabled: true,
				temporary: false,
				embedded: false,
				isCurrent: () => true,
				wasEmpty: true,
				save: () =>
					new Promise<string | null>((resolve) => {
						finishWorkspace = resolve;
					})
			});
			const sibling = owner.persistSiblingMessages({
				activeHistory: () => history,
				create: async () => {
					creates++;
					return 'wrong-server-id';
				},
				update: async () => {
					updates++;
				}
			});
			if (transition === 'navigation') {
				history = {};
				chatId.set('other-chat');
				owner.retire();
				finishWorkspace(null);
			} else {
				temporaryChatEnabled.set(true);
				owner.observeTemporary(true);
				finishWorkspace('old-chat');
			}
			const results = await Promise.allSettled([workspace, sibling]);
			expect(results[1]).toMatchObject({ status: 'fulfilled', value: null });
			expect(creates).toBe(0);
			expect(updates).toBe(0);
			expect(get(chatId)).toBe(transition === 'navigation' ? 'other-chat' : '');
		}
	);
});

describe('events that reach a first send before its chat id (#1132)', () => {
	const startFirstSend = async (owner: ReturnType<typeof createWorkspaceChatPersistence>) => {
		const source = {};
		const send = await owner.beginSend(
			() => get(chatId),
			() => false,
			false,
			source,
			() => source
		);
		expect(send?.first).toBe(true);
		return send!;
	};
	const event = (chat_id: string | undefined, n: number) => ({ chat_id, message_id: 'm', n });
	const collect = () => {
		const seen: unknown[][] = [];
		return { seen, handle: (e: unknown, cb: unknown) => void seen.push([e, cb]) };
	};

	it('holds events with a chat id and hands over only the adopted chat, in order, with each cb', async () => {
		const owner = createWorkspaceChatPersistence();
		await startFirstSend(owner);
		const [a, b, other, c] = [
			event('server-id', 1),
			event('server-id', 2),
			event('other', 3),
			event('server-id', 4)
		];
		const cbA = vi.fn();
		const cbC = vi.fn();
		expect(owner.holdFirstSendEvent(a, cbA)).toBe(true);
		expect(owner.holdFirstSendEvent(b, undefined)).toBe(true);
		expect(owner.holdFirstSendEvent(other, vi.fn())).toBe(true);
		expect(owner.holdFirstSendEvent(c, cbC)).toBe(true);
		const { seen, handle } = collect();
		owner.releaseFirstSendEvents('server-id', handle);
		expect(seen).toEqual([
			[a, cbA],
			[b, undefined],
			[c, cbC]
		]);
	});

	it('hands every event over before release returns, and only once', async () => {
		const owner = createWorkspaceChatPersistence();
		await startFirstSend(owner);
		const events = [event('server-id', 1), event('server-id', 2), event('server-id', 3)];
		for (const e of events) owner.holdFirstSendEvent(e, undefined);
		const handed: unknown[] = [];
		const handle = (e: unknown) => {
			handed.push(e);
			owner.releaseFirstSendEvents('server-id', (again) => handed.push(['re-entrant', again]));
			return new Promise<void>(() => {});
		};
		expect(owner.releaseFirstSendEvents('server-id', handle)).toBeUndefined();
		expect(handed).toEqual(events);
		const { seen, handle: second } = collect();
		owner.releaseFirstSendEvents('server-id', second);
		expect(seen).toEqual([]);
	});

	it('holds nothing without a pending first send, with a chat id, or for an event without chat_id', async () => {
		const owner = createWorkspaceChatPersistence();
		expect(owner.holdFirstSendEvent(event('server-id', 1), undefined)).toBe(false);
		const send = await startFirstSend(owner);
		expect(owner.holdFirstSendEvent(event(undefined, 2), undefined)).toBe(false);
		chatId.set('server-id');
		expect(owner.holdFirstSendEvent(event('server-id', 3), undefined)).toBe(false);
		chatId.set('');
		owner.finishSend(send.epoch);
		expect(owner.holdFirstSendEvent(event('server-id', 4), undefined)).toBe(false);
		const { seen, handle } = collect();
		owner.releaseFirstSendEvents('server-id', handle);
		expect(seen).toEqual([]);
	});

	it.each(['retire', 'finishSend'] as const)(
		'drops the buffer on overflow and holds again after %s',
		async (reset) => {
			const owner = createWorkspaceChatPersistence();
			const send = await startFirstSend(owner);
			for (let n = 0; n < FIRST_SEND_EVENT_LIMIT; n++)
				expect(owner.holdFirstSendEvent(event('server-id', n), undefined)).toBe(true);
			expect(owner.holdFirstSendEvent(event('server-id', -1), undefined)).toBe(false);
			expect(owner.holdFirstSendEvent(event('server-id', -2), undefined)).toBe(false);
			const { seen, handle } = collect();
			owner.releaseFirstSendEvents('server-id', handle);
			expect(seen).toEqual([]);
			if (reset === 'retire') owner.retire();
			else owner.finishSend(send.epoch);
			await startFirstSend(owner);
			const next = event('server-id', 0);
			expect(owner.holdFirstSendEvent(next, undefined)).toBe(true);
			owner.releaseFirstSendEvents('server-id', handle);
			expect(seen).toEqual([[next, undefined]]);
		}
	);

	it.each(['retire', 'finishSend'] as const)('%s discards the held events', async (reset) => {
		const owner = createWorkspaceChatPersistence();
		const send = await startFirstSend(owner);
		expect(owner.holdFirstSendEvent(event('server-id', 1), undefined)).toBe(true);
		if (reset === 'retire') owner.retire();
		else owner.finishSend(send.epoch);
		const { seen, handle } = collect();
		owner.releaseFirstSendEvents('server-id', handle);
		expect(seen).toEqual([]);
	});

	it("keeps a newer first send's events when an older send finishes", async () => {
		const owner = createWorkspaceChatPersistence();
		const older = await startFirstSend(owner);
		owner.retire();
		await startFirstSend(owner);
		const held = event('server-id', 1);
		expect(owner.holdFirstSendEvent(held, undefined)).toBe(true);
		owner.finishSend(older.epoch);
		const { seen, handle } = collect();
		owner.releaseFirstSendEvents('server-id', handle);
		expect(seen).toEqual([[held, undefined]]);
	});
});

describe('the chat id of a continuation (#1264)', () => {
	// `r` answers `u`; `u` is under `p` when `under` is set.
	const page = (under: boolean) => ({
		currentId: 'r' as string | null,
		messages: {
			p: { id: 'p', parentId: null },
			u: { id: 'u', parentId: under ? 'p' : null },
			r: { id: 'r', parentId: 'u', done: true }
		} as Record<string, unknown>
	});
	// A held save that adopts the created chat as the page's, as the real save does; `null` fails.
	const setup = (under = true, result: string | null = 'saved') => {
		const owner = createWorkspaceChatPersistence();
		const history = page(under);
		let settle: () => void = () => {};
		const held = new Promise<void>((resolve) => (settle = resolve));
		const save = vi.fn(async () => {
			await held;
			if (result) chatId.set(result);
			return result;
		});
		const onSaveFailed = vi.fn();
		const call = (embedded = false) =>
			owner.continuationChatId({ history: () => history, embedded, save, onSaveFailed });
		// One table row: the answer, then how often `save` and `onSaveFailed` were called.
		const row = (answer: string | null, want: string | null, saves: number, reports: number) => {
			expect(answer, 'the answer').toBe(want);
			expect(save, 'save').toHaveBeenCalledTimes(saves);
			expect(onSaveFailed, 'onSaveFailed').toHaveBeenCalledTimes(reports);
		};
		return { owner, history, call, settle, row };
	};

	it('(U1) answers the id of a chat that has one, without a save', async () => {
		const { call, row } = setup();
		chatId.set('named');
		row(await call(), 'named', 0, 0);
	});

	it('(U2) saves nothing in a temporary chat', async () => {
		const { call, row } = setup();
		temporaryChatEnabled.set(true);
		row(await call(), '', 0, 0);
	});

	it('(U3) saves nothing for a reply to a first message', async () => {
		const { call, row } = setup(false);
		row(await call(), '', 0, 0);
	});

	it('(U4) saves the chat first and answers its id', async () => {
		const { call, settle, row } = setup();
		const answer = call();
		settle();
		row(await answer, 'saved', 1, 0);
	});

	it('(U5) reports a failed save and answers null', async () => {
		const { call, settle, row } = setup(true, null);
		const answer = call();
		settle();
		row(await answer, null, 1, 1);
	});

	it('(U6) answers null without a report when the page left during the save', async () => {
		const { owner, call, settle, row } = setup();
		const answer = call();
		owner.retire();
		settle();
		row(await answer, null, 1, 0);
	});

	it('(U7) answers null without a report when the current reply changed during the save', async () => {
		const { history, call, settle, row } = setup();
		const answer = call();
		history.currentId = 'u';
		settle();
		row(await answer, null, 1, 0);
	});

	it('(U8) answers null to a second call while the save is in flight', async () => {
		const { call, settle, row } = setup();
		const first = call();
		const second = call();
		settle();
		expect(await second, 'the second call').toBeNull();
		row(await first, 'saved', 1, 0);
	});

	it('(U9) refuses in a note chat draft, with a report and no save', async () => {
		const { call, row } = setup();
		row(await call(true), null, 0, 1);
	});
});
