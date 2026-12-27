import { get, writable } from 'svelte/store';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createAuthBootstrapOwner } from '$lib/utils/auth-bootstrap';
import { createSkillCache } from './skills';

const entry = (key: string) => ({
	kind: 'native',
	key,
	name: key,
	description: null,
	display_name: null,
	owner: null,
	owned: false,
	added: true,
	published: false,
	default_enabled: false,
	enabled: true,
	write_access: false,
	is_active: true,
	updated_at: 1
});
const old = [entry('removed')];
const current = [entry('kept')];
const replyFor = (items: typeof current) => Response.json({ items, total: items.length });

function fixture() {
	const user = writable<{ id: string } | null>({ id: 'owner' });
	const storage = { token: crypto.randomUUID() };
	const fetch = vi.fn<Parameters<typeof globalThis.fetch>, Promise<Response>>();
	vi.stubGlobal('localStorage', storage);
	vi.stubGlobal('fetch', fetch);
	return { user, storage, fetch, cache: createSkillCache(user) };
}

afterEach(() => {
	vi.unstubAllGlobals();
});

describe('the complete manual skill cache', () => {
	it('rechecks a live selection on same-login profile changes, including removal and retry', async () => {
		const { cache, user, fetch } = fixture();
		cache.bindViewer();
		user.set({ id: 'owner' });
		expect(fetch).not.toHaveBeenCalled();
		fetch
			.mockResolvedValueOnce(replyFor(old))
			.mockResolvedValueOnce(replyFor(current))
			.mockRejectedValueOnce(new Error('offline'))
			.mockResolvedValueOnce(replyFor(current));
		await cache.load();
		user.set({ id: 'owner' });
		expect(get(cache)).toBeNull();
		await vi.waitFor(() => expect(get(cache)).toEqual(current));
		user.set({ id: 'owner' });
		await vi.waitFor(() => expect(get(cache.failed)).toBe(true));
		expect(get(cache)).toBeNull();
		user.set({ id: 'owner' });
		await vi.waitFor(() => expect(get(cache)).toEqual(current));
		expect(get(cache.failed)).toBe(false);
		expect(fetch).toHaveBeenCalledTimes(4);
	});

	it('uses the refreshed profile for an overlapping send and lets a write retire both reads', async () => {
		const { cache, user, fetch } = fixture();
		const late = Promise.withResolvers<Response>();
		fetch.mockReturnValueOnce(late.promise).mockResolvedValueOnce(replyFor(current));
		const send = cache.forSend(['kept', 'removed']);
		user.set({ id: 'owner' });
		expect(await send).toEqual(['kept']);
		late.resolve(replyFor(old));
		const finish = cache.beginWrite();
		user.set({ id: 'owner' });
		expect(fetch).toHaveBeenCalledTimes(2);
		expect(finish()).toBe(true);
		fetch.mockResolvedValueOnce(replyFor([]));
		expect(await cache.load()).toBe('ready');
		expect(get(cache)).toEqual([]);
	});

	it('still refreshes a failed visible menu after a write overlaps the profile refresh', async () => {
		const { cache, fetch, user } = fixture();
		fetch.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(replyFor(current));
		expect(await cache.load()).toBe('failed');
		const finish = cache.beginWrite();
		user.set({ id: 'owner' });
		expect(fetch).toHaveBeenCalledTimes(1);
		expect(finish()).toBe(true);
		expect(await cache.load()).toBe('ready');
		expect(get(cache)).toEqual(current);
	});

	it('bounds a shared check even when a 401 confirmation outlives the fetch deadline', async () => {
		const { cache, user, fetch, storage } = fixture();
		const probe = Promise.withResolvers<Response>();
		const abort = new AbortController();
		const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValueOnce(abort.signal);
		const unauthorized = vi.fn();
		const auth = createAuthBootstrapOwner({
			target: globalThis,
			origin: 'https://chat.example',
			backendBaseUrl: '',
			sessionUrl: '/api/v1/auths/',
			getToken: () => storage.token,
			getUser: () => get(user),
			onUnauthorized: unauthorized
		});
		try {
			fetch
				.mockResolvedValueOnce(Response.json({}, { status: 401 }))
				.mockReturnValueOnce(probe.promise)
				.mockResolvedValueOnce(replyFor(current));
			const sending = cache.forSend(['kept']);
			const menu = cache.load();
			await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
			expect(fetch.mock.calls[1][0]).toBe('/api/v1/auths/');
			expect(timeout).toHaveBeenCalledWith(10_000);
			abort.abort();
			const settled = vi.fn();
			void Promise.all([sending, menu]).then(settled);
			await vi.waitFor(() => expect(settled).toHaveBeenCalledWith([null, 'failed']));
			expect(get(cache.failed)).toBe(true);
			expect(await cache.load()).toBe('ready');
			probe.resolve(Response.json({}, { status: 401 }));
			await vi.waitFor(() => expect(unauthorized).toHaveBeenCalledOnce());
			expect(get(cache)).toEqual(current);
			expect(get(cache.failed)).toBe(false);
		} finally {
			auth.dispose();
			timeout.mockRestore();
		}
	});

	it('rechecks previously selected ids at send, retaining only usable ids even beyond page one', async () => {
		const { cache, fetch } = fixture();
		fetch.mockResolvedValueOnce(replyFor([...old, ...current]));
		await cache.load();
		const page = Array.from({ length: 30 }, (_, i) => entry(String(i)));
		fetch
			.mockResolvedValueOnce(Response.json({ items: page, total: 31 }))
			.mockResolvedValueOnce(Response.json({ items: current, total: 31 }));
		expect(await cache.forSend(['removed', 'kept', 'kept', '1'])).toEqual(['kept', '1']);
		expect(get(cache)).toEqual([...page, ...current]);
		expect(fetch.mock.calls[2][0]).toContain('page=2');
	});
	it('never trusts stale ids during a write or after a failed refresh and can recover', async () => {
		const { cache, fetch } = fixture();
		expect(await cache.forSend([])).toEqual([]);
		const finish = cache.beginWrite();
		expect(await cache.forSend(['kept'])).toEqual([]);
		finish();
		expect(fetch).not.toHaveBeenCalled();
		fetch
			.mockResolvedValueOnce(replyFor(current))
			.mockRejectedValueOnce(new Error('offline'))
			.mockResolvedValueOnce(replyFor(current));
		await cache.load();
		// A failed confirmation must be distinguishable from an empty valid selection.
		expect(await cache.forSend(['kept'])).toBeNull();
		expect(get(cache)).toBeNull();
		expect(await cache.forSend(['kept'])).toEqual(['kept']);
	});
	it('hides a warm listing until restored candidates have been checked and distinguishes empty from failed', async () => {
		const { cache, fetch } = fixture();
		fetch
			.mockResolvedValueOnce(replyFor(old))
			.mockResolvedValueOnce(replyFor(current))
			.mockRejectedValueOnce(new Error('offline'))
			.mockResolvedValueOnce(replyFor([]));
		await cache.load();
		expect(cache.restore(['removed', 3, 'kept', 'kept'])).toEqual(['removed', 'kept']);
		expect(get(cache)).toBeNull();
		expect(await cache.load()).toBe('ready');
		expect(get(cache)).toEqual(current);
		expect(cache.restore('invalid')).toEqual([]);
		expect(fetch).toHaveBeenCalledTimes(2);
		expect(cache.restore(['kept'])).toEqual(['kept']);
		expect(await cache.load()).toBe('failed');
		expect(get(cache.failed)).toBe(true);
		expect(await cache.load()).toBe('ready');
		expect(get(cache)).toEqual([]);
		expect(get(cache.failed)).toBe(false);
	});

	it.each(['menu first', 'send first'] as const)(
		'uses the latest successful full read for a concurrent send (%s)',
		async (order) => {
			const { cache, fetch } = fixture();
			const send = Promise.withResolvers<Response>();
			const menu = Promise.withResolvers<Response>();
			fetch.mockReturnValueOnce(send.promise).mockReturnValueOnce(menu.promise);
			const sending = cache.forSend(['removed', 'kept']);
			const refreshing = cache.load(true);
			if (order === 'send first') {
				send.resolve(replyFor([...old, ...current]));
				expect(fetch).toHaveBeenCalledTimes(2);
				await new Promise((resolve) => setTimeout(resolve, 0));
				expect(get(cache)).toBeNull();
			}
			menu.resolve(replyFor(current));
			expect(await refreshing).toBe('ready');
			if (order === 'menu first') send.resolve(replyFor([...old, ...current]));
			expect(await sending).toEqual(['kept']);
			expect(get(cache)).toEqual(current);
		}
	);

	it('keeps both simultaneous sends on the latest read and reports a failed confirmation', async () => {
		const { cache, fetch } = fixture();
		for (const [result, expected] of [
			[replyFor(current), ['kept']],
			[Response.json(null), null]
		] as const) {
			fetch.mockResolvedValueOnce(replyFor(old)).mockResolvedValueOnce(result);
			const first = cache.forSend(['kept']);
			const second = cache.forSend(['kept']);
			expect(await Promise.all([first, second])).toEqual([expected, expected]);
		}
	});

	it.each(['login', 'write', 'later request'])(
		'discards a late selection after a %s',
		async (change) => {
			const { cache, fetch, user } = fixture();
			const held = Promise.withResolvers<Response>();
			fetch.mockReturnValueOnce(held.promise).mockResolvedValueOnce(replyFor(current));
			const sending = cache.forSend(['removed']);
			if (change === 'login') user.set({ id: 'other' });
			if (change === 'write') cache.beginWrite()();
			await cache.load(true);
			held.resolve(replyFor(old));
			expect(await sending).toEqual([]);
			expect(get(cache)).toEqual(current);
		}
	);

	it.each(['label', 'delete'] as const)(
		'tracks pending %s writes without blocking management during other changes',
		(kind) => {
			const { cache, user } = fixture();
			const retired = cache.beginWrite(kind);
			expect(get(cache.itemWrites)).toBe(1);
			user.set({ id: 'other' });
			expect(get(cache.itemWrites)).toBe(0);
			const access = cache.beginWrite();
			const save = cache.beginWrite(kind);
			retired();
			expect(get(cache.itemWrites)).toBe(1);
			save();
			save();
			expect(get(cache.itemWrites)).toBe(0);
			expect(get(cache.writes)).toBe(1);
			access();
		}
	);

	it('binds an active center to the verified user throughout a same-session profile refresh', () => {
		const { cache, user, storage } = fixture();
		const active = cache.bindViewer();
		expect(active()).toBe(true);
		user.set({ id: 'owner' });
		expect(active()).toBe(true);
		user.set(null);
		expect(active()).toBe(false);
		expect(cache.bindViewer()()).toBe(false);
		user.set({ id: 'owner' });
		expect(active()).toBe(false);
		const next = cache.bindViewer();
		storage.token = crypto.randomUUID();
		expect(next()).toBe(false);
	});

	it('cannot bind a new center with an old profile after another tab signs in', () => {
		const { cache, user, storage } = fixture();
		const viewer = { id: 'owner', token: storage.token };
		user.set(viewer);
		storage.token = crypto.randomUUID();
		const old = cache.bindViewer();
		expect(old()).toBe(false);
		user.set({ id: 'reader' });
		expect(old()).toBe(false);
		expect(cache.bindViewer()()).toBe(true);
	});

	it('holds a remounted list until this session finishes writing, independent of old sessions', () => {
		const { cache, user } = fixture();
		const oldWrite = cache.beginWrite();
		expect(get(cache.writes)).toBe(1);
		user.set(null);
		expect(get(cache.writes)).toBe(0);
		user.set({ id: 'other' });
		const first = cache.beginWrite();
		const second = cache.beginWrite();
		oldWrite();
		user.set({ id: 'other' });
		expect(get(cache.writes)).toBe(2);
		first();
		first();
		expect(get(cache.writes)).toBe(1);
		second();
		expect(get(cache.writes)).toBe(0);
	});

	it('shares a single read between chat and its menu and caches an empty result', async () => {
		const { cache, fetch } = fixture();
		fetch.mockResolvedValueOnce(replyFor([]));
		expect(await Promise.all([cache.load(), cache.load()])).toEqual(['ready', 'ready']);
		expect(await cache.load()).toBe('ready');
		expect(get(cache)).toEqual([]);
		expect(fetch).toHaveBeenCalledTimes(1);
		expect(fetch.mock.calls[0][0]).toBe(
			'/api/v1/skill-center/?view=all&page=1&kind=native&usable=true'
		);
	});

	it.each(['success', 'failure'])('drops a pre-write %s after a new read', async (reply) => {
		const { cache, fetch } = fixture();
		const late = Promise.withResolvers<Response>();
		fetch.mockReturnValueOnce(late.promise).mockResolvedValueOnce(replyFor(current));
		const first = cache.load();
		const finish = cache.beginWrite();
		expect(finish()).toBe(true);
		expect(await cache.load()).toBe('ready');
		late.resolve(
			reply === 'success' ? replyFor(old) : Response.json({ detail: 'old' }, { status: 400 })
		);
		expect(await first).toBe('stale');
		expect(get(cache)).toEqual(current);
	});

	it('retires reads started during the write without clearing the subsequent pending read', async () => {
		const { cache, fetch } = fixture();
		const before = Promise.withResolvers<Response>();
		const after = Promise.withResolvers<Response>();
		fetch.mockReturnValueOnce(before.promise).mockReturnValueOnce(after.promise);
		const finish = cache.beginWrite();
		const during = cache.load();
		expect(finish()).toBe(true);
		const next = cache.load();
		before.resolve(replyFor(old));
		expect(await during).toBe('stale');
		expect(get(cache)).toBeNull();
		const menu = cache.load();
		after.resolve(replyFor(current));
		expect(await Promise.all([next, menu])).toEqual(['ready', 'ready']);
		expect(fetch).toHaveBeenCalledTimes(2);
		expect(get(cache)).toEqual(current);
	});

	it('keeps a cold cache lazy and lets consumers retry null and rejected reads', async () => {
		const { cache, fetch } = fixture();
		expect(cache.beginWrite()()).toBe(false);
		expect(fetch).not.toHaveBeenCalled();
		fetch
			.mockResolvedValueOnce(Response.json(null))
			.mockResolvedValueOnce(Response.json({ detail: 'refused' }, { status: 400 }))
			.mockResolvedValueOnce(replyFor(current));
		expect(await cache.load()).toBe('failed');
		expect(await cache.load()).toBe('failed');
		expect(get(cache)).toBeNull();
		expect(await cache.load()).toBe('ready');
		expect(get(cache)).toEqual(current);
		const finish = cache.beginWrite();
		expect(get(cache)).toBeNull();
		expect(finish()).toBe(true);
	});

	it('rejects old reads and write completions across logout and sign-in, even for the same id', async () => {
		const { user, cache, fetch } = fixture();
		const late = Promise.withResolvers<Response>();
		fetch.mockReturnValueOnce(late.promise).mockResolvedValueOnce(replyFor(current));
		const finish = cache.beginWrite();
		const first = cache.load();
		user.set(null);
		expect(await cache.load()).toBe('stale');
		user.set({ id: 'owner' });
		expect(await cache.load()).toBe('ready');
		late.resolve(replyFor(old));
		expect(await first).toBe('stale');
		expect(finish()).toBeNull();
		expect(get(cache)).toEqual(current);
		user.set({ id: 'reader' });
		expect(get(cache)).toBeNull();
	});

	it('still retires a pre-commit read when the current employee updates their profile', async () => {
		const { user, cache, fetch } = fixture();
		fetch.mockResolvedValueOnce(replyFor(old)).mockResolvedValueOnce(replyFor(current));
		const finish = cache.beginWrite();
		user.set({ id: 'owner' });
		expect(await cache.load()).toBe('ready');
		expect(get(cache)).toEqual(old);
		expect(finish()).toBe(true);
		expect(get(cache)).toBeNull();
		expect(await cache.load()).toBe('ready');
		expect(get(cache)).toEqual(current);
	});

	it('keeps the write owner while discarding reads made before a same-session profile refresh', async () => {
		const { user, cache, fetch } = fixture();
		const late = Promise.withResolvers<Response>();
		fetch.mockReturnValueOnce(late.promise);
		const write = cache.beginWrite();
		const before = cache.load();
		user.set({ id: 'owner' });
		late.resolve(replyFor(old));
		expect(await before).toBe('stale');
		expect(get(cache)).toBeNull();
		expect(write()).toBe(false);
	});

	it.each(['user', 'credential'])('does not carry a write across a %s change', async (change) => {
		const { user, cache, fetch, storage } = fixture();
		const finish = cache.beginWrite();
		if (change === 'credential') storage.token = crypto.randomUUID();
		user.set({ id: change === 'user' ? 'other' : 'owner' });
		fetch.mockResolvedValueOnce(replyFor(current));
		expect(await cache.load()).toBe('ready');
		expect(finish()).toBeNull();
		expect(get(cache)).toEqual(current);
	});

	it('does not accept a response after the browser credential changes', async () => {
		const { cache, storage, fetch } = fixture();
		fetch.mockResolvedValueOnce(replyFor(old)).mockResolvedValueOnce(replyFor(current));
		const first = cache.load();
		storage.token = crypto.randomUUID();
		expect(await first).toBe('stale');
		expect(get(cache)).toBeNull();
		expect(await cache.load()).toBe('ready');
		expect(get(cache)).toEqual(current);
	});
});
