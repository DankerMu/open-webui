import { afterEach, describe, expect, it, vi } from 'vitest';
import {
	getSkillCenter,
	getReadableNativeSkills,
	getReadablePackages,
	getUsableNativeSkills,
	setSkillAddition,
	setSkillPublication
} from './index';
import { updateSkillAccessGrants } from '$lib/apis/skills';

const native = {
	kind: 'native' as const,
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
	kind: 'uploaded' as const,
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

describe('skill publication', () => {
	const nativePath = '/api/v1/skills/id/invoice/access/update';
	const packagePath = '/api/v1/ocu/skills/invoice/publish';
	const named = { principal_type: 'group', principal_id: 'new', permission: 'read' };
	const open = { principal_type: 'user', principal_id: '*', permission: 'read' };

	it.each([
		[native, true, nativePath, { id: 'invoice', access_grants: [named, open] }],
		[native, false, nativePath, { id: 'invoice', access_grants: [named] }],
		[uploaded, true, packagePath, { name: 'invoice', published: true }],
		[uploaded, false, packagePath, { name: 'invoice', published: false }]
	] as const)(
		'sends only the requested boolean to the matching endpoint %#',
		async (item, published, path, body) => {
			const fetch = serve(body);
			await setSkillPublication('session', item, published);
			expect(fetch).toHaveBeenCalledOnce();
			const [url, init] = fetch.mock.calls[0];
			expect(url).toBe(path);
			expect(init.method).toBe('POST');
			expect(JSON.parse(String(init.body))).toEqual({ published });
			const headers = new Headers(init.headers);
			expect(headers.get('authorization')).toBe('Bearer session');
			expect(headers.get('content-type')).toBe('application/json');
		}
	);

	it.each([
		[native, { id: 'other', access_grants: [open] }],
		[native, { id: 'invoice', access_grants: [named] }],
		[uploaded, { name: 'other', published: true }],
		[uploaded, { name: 'invoice', published: false }],
		[uploaded, { name: 'invoice', published: 1 }],
		[uploaded, null]
	] as const)('rejects an unrelated or unconfirmed publication %#', async (item, body) => {
		serve(body);
		await expect(setSkillPublication('session', item, true)).rejects.toThrow();
	});

	it('still sends the explicit native grant list for a directed replacement', async () => {
		const fetch = serve({ id: 'invoice', access_grants: [named] });
		await updateSkillAccessGrants('session', 'invoice', [named]);
		expect(JSON.parse(String(fetch.mock.calls[0][1].body))).toEqual({ access_grants: [named] });
	});

	it.each([native, uploaded])('does not confirm a lost reply for $kind', async (item) => {
		const fetch = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));
		vi.stubGlobal('fetch', fetch);
		await expect(setSkillPublication('session', item, false)).rejects.toThrow();
		expect(fetch).toHaveBeenCalledOnce();
	});
});

describe('personal skill choices', () => {
	it.each([
		{ ...native, added: true, is_active: false },
		{ ...uploaded, added: true, disabled: true },
		{ ...native, added: false, default_enabled: true, enabled: true },
		{ ...uploaded, added: false, disabled: true }
	])('checks the stored choice even when availability differs %#', async (item) => {
		const fetch = serve(item);
		expect(await setSkillAddition('session', item, item.added)).toEqual(item);
		expect(fetch).toHaveBeenCalledTimes(1);
		const [url, init] = fetch.mock.calls[0];
		expect(url).toBe(`/api/v1/skill-center/${item.kind}/invoice/install`);
		expect(init?.method).toBe('PUT');
		expect(init?.body).toBe(JSON.stringify({ added: item.added }));
		const headers = new Headers(init?.headers);
		expect(headers.get('content-type')).toBe('application/json');
		expect(headers.get('authorization')).toBe('Bearer session');
	});

	it.each([401, 404, 500])('rejects HTTP %d without disclosing server details', async (status) => {
		vi.stubGlobal('fetch', async () => new Response('private details', { status }));
		await expect(setSkillAddition('session', native, true)).rejects.toThrow(`HTTP ${status}`);
	});

	it.each([
		null,
		native,
		{ ...uploaded, added: true },
		{ ...native, key: 'other', added: true },
		{ ...native, added: 'true' },
		{ ...native, added: true, enabled: null }
	])('rejects an invalid or unrelated receipt %#', async (body) => {
		serve(body);
		await expect(setSkillAddition('session', native, true)).rejects.toThrow();
	});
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

describe('personally usable native skills', () => {
	const own = { ...native, enabled: true, owned: true, default_enabled: true };

	it.each(['', '月报 + A&B'])('reads every usable page for query "%s"', async (query) => {
		const first = Array.from({ length: 30 }, (_, i) => ({ ...own, key: 'mine-' + i }));
		const last = [
			{ ...native, added: true, enabled: true },
			{ ...own, owned: false, key: 'default' }
		];
		const fetch = serve({ items: last, total: 32 });
		fetch.mockResolvedValueOnce(Response.json({ items: first, total: 32 }));
		expect(await getUsableNativeSkills('reader', query)).toEqual([...first, ...last]);
		expect(fetch).toHaveBeenCalledTimes(2);
		for (const [index, [path, options]] of fetch.mock.calls.entries()) {
			const url = new URL(path, 'http://localhost');
			expect(url.pathname).toBe('/api/v1/skill-center/');
			expect(Object.fromEntries(url.searchParams)).toEqual({
				kind: 'native',
				usable: 'true',
				view: 'all',
				page: String(index + 1),
				...(query ? { query } : {})
			});
			expect(new Headers(options.headers).get('authorization')).toBe('Bearer reader');
		}
	});

	it('accepts a complete empty list', async () => {
		serve({ items: [], total: 0 });
		expect(await getUsableNativeSkills('reader')).toEqual([]);
	});

	it.each([uploaded, native, { ...own, is_active: false }, { ...native, enabled: true }])(
		'rejects a package, unavailable or contradictory native row %#',
		async (item) => {
			serve({ items: [item], total: 1 });
			await expect(getUsableNativeSkills('reader')).rejects.toThrow();
		}
	);

	it('never offers a partial first page when the next read fails', async () => {
		const items = Array.from({ length: 30 }, (_, i) => ({ ...own, key: String(i) }));
		const fetch = serve({});
		fetch.mockResolvedValueOnce(Response.json({ items, total: 31 }));
		fetch.mockResolvedValueOnce(new Response(null, { status: 403 }));
		await expect(getUsableNativeSkills('reader')).rejects.toThrow('HTTP 403');
	});

	it.each(['missing', 'duplicate', 'changed'])(
		'rejects %s pages instead of publishing a partial list',
		async (problem) => {
			const items = Array.from({ length: 30 }, (_, i) => ({ ...own, key: 'item-' + i }));
			const fetch = serve({
				items: problem === 'missing' ? [] : [items[0]],
				total: problem === 'changed' ? 32 : 31
			});
			fetch.mockResolvedValueOnce(Response.json({ items, total: 31 }));
			await expect(getUsableNativeSkills('reader')).rejects.toThrow(/native skill/);
			expect(fetch).toHaveBeenCalledTimes(2);
		}
	);
});

describe('native skills for agent authors', () => {
	it('includes unadded and inactive skills beyond the first page without requesting personal availability', async () => {
		const first = Array.from({ length: 30 }, (_, i) => ({ ...native, key: 'item-' + i }));
		const last = { ...native, is_active: false };
		const fetch = serve({ items: [last], total: 31 });
		fetch.mockResolvedValueOnce(Response.json({ items: first, total: 31 }));
		const { signal } = new AbortController();
		expect(await getReadableNativeSkills('author', signal)).toEqual([...first, last]);
		expect(fetch).toHaveBeenCalledTimes(2);
		for (const [i, [url, options]] of fetch.mock.calls.entries()) {
			expect(url).toBe('/api/v1/skill-center/?view=all&page=' + (i + 1) + '&kind=native');
			expect(options.signal).toBe(signal);
			expect(options.method).toBe('GET');
			expect(new Headers(options.headers).get('authorization')).toBe('Bearer author');
		}
	});

	it('does not offer a package as a native binding', async () => {
		serve({ items: [uploaded], total: 1 });
		await expect(getReadableNativeSkills('author')).rejects.toThrow(/native skill/);
	});

	it('rejects a repeated page instead of publishing a partial list', async () => {
		const items = Array.from({ length: 30 }, (_, i) => ({ ...native, key: 'item-' + i }));
		const fetch = serve({ items: [items[0]], total: 31 });
		fetch.mockResolvedValueOnce(Response.json({ items, total: 31 }));
		await expect(getReadableNativeSkills('author')).rejects.toThrow(/native skill/);
	});
});

describe('readable packages for agent authors', () => {
	it('reads the complete package catalog without a personal availability filter', async () => {
		const items = Array.from({ length: 30 }, (_, i) => ({ ...uploaded, key: 'pack-' + i }));
		const last = { ...uploaded, disabled: true, added: true };
		const fetch = serve({ items: [last], total: 31 });
		fetch.mockResolvedValueOnce(Response.json({ items, total: 31 }));
		const { signal } = new AbortController();
		expect(await getReadablePackages('author', signal)).toEqual([...items, last]);
		expect(fetch.mock.calls.map(([url]) => url)).toEqual([
			'/api/v1/skill-center/?view=all&page=1&kind=uploaded',
			'/api/v1/skill-center/?view=all&page=2&kind=uploaded'
		]);
		for (const [, options] of fetch.mock.calls) {
			expect(options.method).toBe('GET');
			expect(options.signal).toBe(signal);
		}
	});

	it.each(['missing', 'duplicate', 'changed', 'wrong kind'])(
		'rejects a %s second page without exposing a partial package list',
		async (failure) => {
			const items = Array.from({ length: 30 }, (_, i) => ({ ...uploaded, key: 'pack-' + i }));
			const last =
				failure === 'duplicate' ? items[0] : failure === 'wrong kind' ? native : uploaded;
			const fetch = serve({
				items: failure === 'missing' ? [] : [last],
				total: failure === 'changed' ? 32 : 31
			});
			fetch.mockResolvedValueOnce(Response.json({ items, total: 31 }));
			await expect(getReadablePackages('author')).rejects.toThrow(/package/);
			expect(fetch).toHaveBeenCalledTimes(2);
		}
	);
});
