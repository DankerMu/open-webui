import { afterEach, describe, expect, it, vi } from 'vitest';

import {
	deleteSkill,
	downloadSkill,
	getAdminSkills,
	getUserSkills,
	publishSkill,
	toggleSkill,
	updateSkillAccess,
	updateSkillDisplayName,
	uploadSkill,
	type OcuSkillGrant,
	type OcuUserSkill
} from './skills';

const TOKEN = 'session-token';

const adminListing = [
	{
		name: 'invoice-builder',
		description: 'Builds invoices.',
		zip_sha256: 'abc',
		size: 12,
		created_by: 'admin-1',
		updated_at: 1700000000,
		access_grants: [{ principal_type: 'user', principal_id: '*', permission: 'read' }]
	}
];

const userListing: OcuUserSkill[] = [
	{ name: 'invoice-builder', description: 'Builds invoices.', display_name: null, enabled: true },
	{ name: 'pdf-tools', description: 'Splits PDFs.', display_name: null, enabled: false }
];

const uploaded = {
	name: 'invoice-builder',
	description: 'Builds invoices.',
	zip_sha256: '1'.repeat(64),
	size: 4
};

type Call = { url: string; init: RequestInit };

const stubFetch = (response: () => Response) => {
	const calls: Call[] = [];
	vi.stubGlobal(
		'fetch',
		vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
			calls.push({ url: String(input), init: init ?? {} });
			return response();
		})
	);
	return calls;
};

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

// Every route, called once for each error case.
const routes: [string, () => Promise<unknown>][] = [
	['getAdminSkills', () => getAdminSkills(TOKEN)],
	['downloadSkill', () => downloadSkill(TOKEN, 'invoice-builder')],
	['publishSkill', () => publishSkill(TOKEN, 'invoice-builder', true)],
	['uploadSkill', () => uploadSkill(TOKEN, new Blob(['zip']))],
	['updateSkillAccess', () => updateSkillAccess(TOKEN, 'invoice-builder', [])],
	['updateSkillDisplayName', () => updateSkillDisplayName(TOKEN, 'invoice-builder', '发票生成')],
	['deleteSkill', () => deleteSkill(TOKEN, 'invoice-builder')],
	['getUserSkills', () => getUserSkills(TOKEN)],
	['toggleSkill', () => toggleSkill(TOKEN, 'invoice-builder', false)]
];

describe('ocu skills client', () => {
	afterEach(() => {
		vi.unstubAllGlobals();
	});

	it('lists the uploaded skills with their grants through an authorized GET', async () => {
		const calls = stubFetch(() => json(adminListing));
		await expect(getAdminSkills(TOKEN)).resolves.toEqual(adminListing);
		expect(calls).toHaveLength(1);
		expect(calls[0].url).toBe('/api/v1/ocu/skills/admin');
		expect(calls[0].init.method).toBe('GET');
		expect(new Headers(calls[0].init.headers).get('Authorization')).toBe(`Bearer ${TOKEN}`);
		expect(calls[0].init.body).toBeUndefined();
	});

	it.each(
		[
			null,
			[null],
			[...adminListing, ...adminListing],
			[{ ...adminListing[0], name: '..' }],
			[{ ...adminListing[0], access_grants: null }],
			[
				{
					...adminListing[0],
					access_grants: [{ principal_type: 'user', principal_id: '', permission: 'read' }]
				}
			],
			[
				{
					...adminListing[0],
					access_grants: [{ principal_type: 'anyone', principal_id: '*', permission: 'read' }]
				}
			],
			[
				{
					...adminListing[0],
					access_grants: [{ principal_type: 'user', principal_id: '*', permission: 'write' }]
				}
			]
		].map((data) => ({ data }))
	)(
		'rejects an unusable access list %# instead of editing an empty grant set',
		async ({ data }) => {
			stubFetch(() => json(data));
			await expect(getAdminSkills(TOKEN)).rejects.toThrow();
		}
	);

	it('uploads the raw ZIP bytes as the request body, not multipart', async () => {
		const calls = stubFetch(() => json(uploaded));
		const zip = new Blob(['PK\u0003\u0004'], { type: 'application/zip' });
		await expect(uploadSkill(TOKEN, zip)).resolves.toEqual(uploaded);
		expect(calls).toHaveLength(1);
		expect(calls[0].url).toBe('/api/v1/ocu/skills/upload');
		expect(calls[0].init.method).toBe('POST');
		const headers = new Headers(calls[0].init.headers);
		expect(headers.get('Authorization')).toBe(`Bearer ${TOKEN}`);
		expect(headers.get('Content-Type')).toBe('application/zip');
		expect(calls[0].init.body).toBe(zip);
	});

	it.each([
		null,
		{ ...uploaded, name: '../bad' },
		{ ...uploaded, size: 5 },
		{ ...uploaded, description: null },
		{ ...uploaded, zip_sha256: 'not-a-digest' }
	])('rejects an invalid ZIP receipt %#', async (reply) => {
		stubFetch(() => json(reply));
		await expect(uploadSkill(TOKEN, new Blob(['data']))).rejects.toThrow();
	});

	describe('downloading a readable package', () => {
		const bytes = new Uint8Array([80, 75, 3, 4, 0, 255]);
		const attachment = (name: string) => ({
			'Content-Type': 'application/zip',
			'Content-Disposition': `attachment; filename="${name}.zip"`
		});

		it.each(['a', 'invoice-builder', '3'.repeat(64)])(
			'requests the unmodified %s attachment using only the current session',
			async (name) => {
				const calls = stubFetch(() => new Response(bytes, { headers: attachment(name) }));
				const file = await downloadSkill(TOKEN, name);
				expect(calls).toHaveLength(1);
				expect(calls[0].url).toBe(`/api/v1/ocu/skills/${name}/download`);
				expect(calls[0].init.method).toBe('GET');
				expect(calls[0].init.body).toBeUndefined();
				expect([...new Headers(calls[0].init.headers)]).toEqual([
					['authorization', `Bearer ${TOKEN}`]
				]);
				expect(file.name).toBe(name + '.zip');
				expect(file.type).toBe('application/zip');
				expect(new Uint8Array(await file.arrayBuffer())).toEqual(bytes);
			}
		);

		it.each(['', '..', 'api/internal', '发票', 'a'.repeat(65)])(
			'rejects invalid package name "%s" before fetching',
			async (name) => {
				const calls = stubFetch(() => json({}));
				await expect(downloadSkill(TOKEN, name)).rejects.toThrow();
				expect(calls).toHaveLength(0);
			}
		);

		const headers = attachment('invoice-builder');
		it.each([
			['partial response', () => new Response(bytes, { status: 206, headers })],
			['empty package', () => new Response(null, { headers })],
			['wrong filename', () => new Response(bytes, { headers: attachment('another') })],
			[
				'missing attachment',
				() => new Response(bytes, { headers: { 'Content-Type': 'application/zip' } })
			],
			[
				'proxy page',
				() => new Response('error', { headers: { ...headers, 'Content-Type': 'text/html' } })
			],
			['revoked access', () => json({}, 404)],
			[
				'network error',
				() => {
					throw new TypeError('Failed to fetch');
				}
			]
		] as const)('does not return a file for %s', async (_, reply) => {
			const calls = stubFetch(reply);
			await expect(downloadSkill(TOKEN, 'invoice-builder')).rejects.toThrow();
			expect(calls).toHaveLength(1);
		});
	});

	it('replaces the read grants with three-key entries, dropping an AccessControl id', async () => {
		const updated = { ...adminListing[0], access_grants: [] };
		const calls = stubFetch(() => json(updated));
		const grants: (OcuSkillGrant & { id?: string })[] = [
			{ id: 'grant-1', principal_type: 'group', principal_id: 'team-a', permission: 'read' },
			{ principal_type: 'user', principal_id: 'user-7', permission: 'read' }
		];
		await expect(updateSkillAccess(TOKEN, 'a b/c', grants)).resolves.toEqual(updated);
		expect(calls).toHaveLength(1);
		expect(calls[0].url).toBe('/api/v1/ocu/skills/a%20b%2Fc/access');
		expect(calls[0].init.method).toBe('POST');
		const headers = new Headers(calls[0].init.headers);
		expect(headers.get('Authorization')).toBe(`Bearer ${TOKEN}`);
		expect(headers.get('Content-Type')).toBe('application/json');
		expect(calls[0].init.body).toBe(
			'{"access_grants":[' +
				'{"principal_type":"group","principal_id":"team-a","permission":"read"},' +
				'{"principal_type":"user","principal_id":"user-7","permission":"read"}]}'
		);
	});

	it('sets a display name with an authorized JSON POST of the exact body', async () => {
		const updated = { ...adminListing[0], display_name: '发票生成' };
		const calls = stubFetch(() => json(updated));
		await expect(updateSkillDisplayName('t', 'invoice-builder', '发票生成')).resolves.toEqual(
			updated
		);
		expect(calls).toHaveLength(1);
		expect(calls[0].url).toBe('/api/v1/ocu/skills/invoice-builder/display-name');
		expect(calls[0].init.method).toBe('POST');
		const headers = new Headers(calls[0].init.headers);
		expect(headers.get('Authorization')).toBe('Bearer t');
		expect(headers.get('Content-Type')).toBe('application/json');
		expect(calls[0].init.body).toBe('{"display_name":"发票生成"}');
	});

	it('encodes the skill name in the display-name route', async () => {
		const calls = stubFetch(() =>
			json({ ...adminListing[0], name: 'a b/c', display_name: '发票生成' })
		);
		await updateSkillDisplayName(TOKEN, 'a b/c', '发票生成');
		expect(calls).toHaveLength(1);
		expect(calls[0].url).toBe('/api/v1/ocu/skills/a%20b%2Fc/display-name');
	});

	it.each([
		null,
		{ ...userListing[0], name: 'other', display_name: '发票生成' },
		{ ...userListing[0], display_name: 'stale' },
		{ ...adminListing[0], display_name: 12 },
		{ ...adminListing[0], display_name: null }
	])('rejects an unconfirmed display name %#', async (reply) => {
		stubFetch(() => json(reply));
		await expect(updateSkillDisplayName(TOKEN, 'invoice-builder', '发票生成')).rejects.toThrow();
	});

	it('sends a cleared display name as null', async () => {
		const calls = stubFetch(() => json({ ...adminListing[0], display_name: null }));
		await updateSkillDisplayName(TOKEN, 'invoice-builder', null);
		expect(calls).toHaveLength(1);
		expect(calls[0].init.body).toBe('{"display_name":null}');
	});

	it('keeps the display-name length reason verbatim', async () => {
		stubFetch(() => json({ detail: 'display name must be at most 32 characters' }, 400));
		await expect(updateSkillDisplayName(TOKEN, 'invoice-builder', '发'.repeat(33))).rejects.toThrow(
			new Error('display name must be at most 32 characters')
		);
	});

	it('deletes a skill by its encoded name', async () => {
		const calls = stubFetch(() => json(true));
		await expect(deleteSkill(TOKEN, 'a b/c')).resolves.toBe(true);
		expect(calls).toHaveLength(1);
		expect(calls[0].url).toBe('/api/v1/ocu/skills/a%20b%2Fc');
		expect(calls[0].init.method).toBe('DELETE');
		expect(new Headers(calls[0].init.headers).get('Authorization')).toBe(`Bearer ${TOKEN}`);
		expect(calls[0].init.body).toBeUndefined();
	});

	it.each([
		{ rows: null },
		{ rows: [userListing[0], userListing[0]] },
		{ rows: [{ ...userListing[0], name: 'other|id' }] },
		{ rows: [{ ...userListing[0], display_name: 0 }] },
		{ rows: [{ ...userListing[0], enabled: 'false' }] }
	])('rejects malformed or ambiguous package metadata before rendering %#', async ({ rows }) => {
		stubFetch(() => json(rows));
		await expect(getUserSkills(TOKEN)).rejects.toThrow(/package/);
	});

	it('lists the readable skills with their enabled state from the trailing-slash route', async () => {
		const calls = stubFetch(() => json(userListing));
		await expect(getUserSkills(TOKEN)).resolves.toEqual(userListing);
		expect(calls).toHaveLength(1);
		expect(calls[0].url).toBe('/api/v1/ocu/skills/');
		expect(calls[0].init.method).toBe('GET');
		expect(new Headers(calls[0].init.headers).get('Authorization')).toBe(`Bearer ${TOKEN}`);
		expect(calls[0].init.body).toBeUndefined();
	});

	it.each([true, false])(
		'toggles an encoded name with the exact body enabled=%s',
		async (enabled) => {
			const item = { name: 'a b/c', description: 'Encoded.', enabled };
			const calls = stubFetch(() => json(item));
			await expect(toggleSkill(TOKEN, 'a b/c', enabled)).resolves.toEqual(item);
			expect(calls).toHaveLength(1);
			expect(calls[0].url).toBe('/api/v1/ocu/skills/a%20b%2Fc/toggle');
			expect(calls[0].init.method).toBe('POST');
			const headers = new Headers(calls[0].init.headers);
			expect(headers.get('Authorization')).toBe(`Bearer ${TOKEN}`);
			expect(headers.get('Content-Type')).toBe('application/json');
			expect(calls[0].init.body).toBe(`{"enabled":${enabled}}`);
		}
	);

	it.each([
		null,
		{ name: 'other', enabled: false },
		{ name: 'invoice', enabled: 0 },
		{ name: 'invoice', enabled: true }
	])('rejects an invalid disable receipt %#', async (stored) => {
		stubFetch(() => json(stored));
		await expect(toggleSkill(TOKEN, 'invoice', false)).rejects.toThrow(/preference/);
	});

	it('keeps the not-found reason of an unreadable toggle verbatim', async () => {
		stubFetch(() => json({ detail: "We could not find what you're looking for :/" }, 404));
		await expect(toggleSkill(TOKEN, 'hidden-skill', true)).rejects.toThrow(
			new Error("We could not find what you're looking for :/")
		);
	});

	it.each(routes)('%s surfaces the server reason of a string detail', async (_name, call) => {
		stubFetch(() => json({ detail: 'SKILL.md is missing' }, 400));
		await expect(call()).rejects.toThrow(new Error('SKILL.md is missing'));
	});

	it.each(routes)('%s reports the status for a list detail (422)', async (_name, call) => {
		stubFetch(() => json({ detail: [{ loc: ['body'], msg: 'field required' }] }, 422));
		await expect(call()).rejects.toThrow(new Error('HTTP 422'));
	});

	it.each(routes)('%s reports the status for a non-JSON error body', async (_name, call) => {
		stubFetch(() => new Response('<html>Bad Gateway</html>', { status: 502 }));
		await expect(call()).rejects.toThrow(new Error('HTTP 502'));
	});

	it('keeps the size and conflict reasons verbatim', async () => {
		stubFetch(() => json({ detail: 'skill ZIP exceeds 50 MB' }, 413));
		await expect(uploadSkill(TOKEN, new Blob(['x']))).rejects.toThrow('skill ZIP exceeds 50 MB');
		stubFetch(() => json({ detail: "skill 'invoice-builder' already exists" }, 409));
		await expect(uploadSkill(TOKEN, new Blob(['x']))).rejects.toThrow(
			"skill 'invoice-builder' already exists"
		);
	});
});
