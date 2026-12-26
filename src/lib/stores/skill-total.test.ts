import { writable } from 'svelte/store';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSkillTotal } from './skill-total';

const employee = { id: 'employee', role: 'user' };
const response = (total: number) =>
	Response.json({
		total,
		items: Array.from({ length: Math.min(total, 30) }, (_, i) => ({
			kind: 'native',
			key: String(i),
			name: 'Instructions',
			display_name: null,
			description: null,
			owner: null,
			owned: false,
			published: true,
			added: false,
			default_enabled: false,
			enabled: false,
			is_active: true,
			write_access: false,
			updated_at: 1
		}))
	});

function fixture() {
	const viewer = writable<typeof employee | undefined>(employee);
	const show = vi.fn<[number | null], void>();
	const fetch = vi.fn<[string, RequestInit], Promise<Response>>();
	const storage = { token: crypto.randomUUID() };
	vi.stubGlobal('fetch', fetch);
	vi.stubGlobal('localStorage', storage);
	return { viewer, show, fetch, storage, count: createSkillTotal(viewer, show) };
}

afterEach(() => {
	vi.unstubAllGlobals();
});

describe('the workspace skill tab total', () => {
	it('shares one unfiltered first page, including all readable but unavailable skills', async () => {
		const { count, show, fetch, storage } = fixture();
		fetch.mockResolvedValueOnce(response(31));
		const stop = count.watch();
		expect((await count.firstPage()).items).toHaveLength(30);
		expect(fetch).toHaveBeenCalledTimes(1);
		const [url, init] = fetch.mock.calls[0];
		expect(url).toBe('/api/v1/skill-center/?view=all&page=1');
		expect(new Headers(init?.headers).get('authorization')).toBe('Bearer ' + storage.token);
		expect(show).toHaveBeenLastCalledWith(31);
		stop();
		count.refresh();
		expect(fetch).toHaveBeenCalledTimes(1);
	});

	it.each([200, 403])('retires a delayed %i after a mutation refresh', async (status) => {
		const { count, show, fetch } = fixture();
		const held = Promise.withResolvers<Response>();
		fetch.mockReturnValueOnce(held.promise).mockResolvedValueOnce(response(0));
		const stop = count.watch();
		const original = count.firstPage();
		count.refresh();
		await count.firstPage();
		held.resolve(status === 200 ? response(1) : new Response(null, { status }));
		await original.catch(() => null);
		expect(show).toHaveBeenLastCalledWith(0);
		expect(fetch).toHaveBeenCalledTimes(2);
		stop();
	});

	it('starts a fresh All read when a later navigation overtakes an unfinished page', async () => {
		const { count, show, fetch } = fixture();
		const held = Promise.withResolvers<Response>();
		fetch.mockReturnValueOnce(held.promise).mockResolvedValueOnce(response(32));
		const stop = count.watch();
		const old = count.firstPage();
		await Promise.resolve();
		const next = count.firstPage();
		held.resolve(response(31));
		expect((await next).total).toBe(32);
		await old;
		expect(show).toHaveBeenLastCalledWith(32);
		stop();
	});

	it('shows an unknown total on failure, and a new read recovers without a reload', async () => {
		const { count, show, fetch } = fixture();
		fetch
			.mockResolvedValueOnce(response(2))
			.mockResolvedValueOnce(new Response(null, { status: 500 }))
			.mockResolvedValueOnce(response(1));
		const stop = count.watch();
		await count.firstPage();
		count.refresh();
		await expect(count.firstPage()).rejects.toThrow('HTTP 500');
		expect(show).toHaveBeenLastCalledWith(null);
		await count.firstPage();
		expect(show).toHaveBeenLastCalledWith(1);
		stop();
	});

	it('clears on sign-out, ignores old reads even after re-entry and never counts for pending users', async () => {
		const { viewer, count, show, fetch } = fixture();
		const held = Promise.withResolvers<Response>();
		fetch
			.mockResolvedValueOnce(response(5))
			.mockReturnValueOnce(held.promise)
			.mockResolvedValueOnce(response(3));
		const stop = count.watch();
		await count.firstPage();
		expect(show).toHaveBeenLastCalledWith(5);
		const old = count.firstPage();
		viewer.set(undefined);
		expect(show).toHaveBeenLastCalledWith(null);
		viewer.set({ id: 'other', role: 'pending' });
		count.refresh();
		expect(fetch).toHaveBeenCalledTimes(2);
		viewer.set({ id: 'other', role: 'user' });
		await count.firstPage();
		held.resolve(response(4));
		await old;
		expect(show).toHaveBeenLastCalledWith(3);
		stop();
	});

	it('rejects replies after a credential change or leaving the workspace', async () => {
		const { count, show, fetch, storage } = fixture();
		fetch.mockResolvedValueOnce(response(8)).mockResolvedValueOnce(response(2));
		const stop = count.watch();
		const old = count.firstPage();
		storage.token = crypto.randomUUID();
		await old;
		expect(show).not.toHaveBeenCalledWith(8);
		const next = count.firstPage();
		stop();
		await next;
		expect(show).not.toHaveBeenCalledWith(2);
	});
});
