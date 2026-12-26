import { afterEach, describe, expect, it, vi } from 'vitest';
import { getSkillCenter } from './index';

const native = {
	kind: 'native',
	key: 'invoice',
	name: 'Invoice',
	display_name: null,
	description: null,
	owner: null,
	owned: false,
	added: false,
	published: true,
	default_enabled: false,
	enabled: false,
	write_access: false,
	updated_at: 0,
	is_active: true
};
const { is_active, ...common } = native;
const uploaded = {
	...common,
	kind: 'uploaded',
	disabled: !is_active,
	display_name: '开票',
	owner: { id: 'a', name: 'Ada' }
};

function serve(body: unknown) {
	const fetch = vi
		.fn<[string, RequestInit], Promise<Response>>()
		.mockResolvedValue(Response.json(body));
	vi.stubGlobal('fetch', fetch);
	return fetch;
}

afterEach(() => {
	vi.unstubAllGlobals();
});

describe('the merged skill center', () => {
	it('loads both kinds of a shared key in server order using the current session', async () => {
		const page = { items: [uploaded, native], total: 2 };
		const fetch = serve(page);
		expect(await getSkillCenter('session')).toEqual(page);
		const [url, init] = fetch.mock.calls[0];
		expect(url).toBe('/api/v1/skill-center/?view=all&page=1');
		expect(new Headers(init?.headers).get('authorization')).toBe('Bearer session');
		expect(init?.method).toBe('GET');
		expect(init?.body).toBeUndefined();
	});

	it('keeps search literal across pages, and returns a successful empty page with its total', async () => {
		const fetch = serve({ items: [], total: 30 });
		const query = '开票 + A&B';
		expect(await getSkillCenter('session', { view: 'mine', page: 2, query })).toEqual({
			items: [],
			total: 30
		});
		const url = new URL(String(fetch.mock.calls[0][0]), 'http://localhost');
		expect(Object.fromEntries(url.searchParams)).toEqual({ view: 'mine', page: '2', query });
	});

	it.each([401, 403, 500])('does not treat HTTP %d as an empty page', async (status) => {
		vi.stubGlobal('fetch', async () => new Response('private details', { status }));
		await expect(getSkillCenter('session')).rejects.toThrow(`HTTP ${status}`);
	});

	it.each([
		null,
		{ items: null, total: 0 },
		{ items: [], total: -1 },
		{ items: [native], total: 0 },
		{ items: [native, native], total: 2 },
		{ items: [{ ...native, kind: 'other' }], total: 1 },
		{ items: [{ ...native, write_access: 'false' }], total: 1 },
		{ items: [{ ...uploaded, disabled: null }], total: 1 },
		{ items: [{ ...native, owner: {} }], total: 1 }
	])('refuses an invalid or ambiguous page %#', async (body) => {
		serve(body);
		await expect(getSkillCenter('session')).rejects.toThrow();
	});
});
