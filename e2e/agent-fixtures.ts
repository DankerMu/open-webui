import { randomBytes } from 'node:crypto';
import { expect, type Browser, type Page } from '@playwright/test';
import type { Admin } from './ocu-auth';

// Shared rows and checks of the agent specs (openspec/changes/webui-agent-center, task 14.1).
// Loads in the baseline and the OCU run: it imports nothing that needs OCU_E2E_CONTEXT.
const BASE_URL = process.env.BASE_URL ?? 'http://localhost:5173';
const WILDCARD_READ = { principal_type: 'user', principal_id: '*', permission: 'read' };

/**
 * Page errors and console errors. A 400 resource line from `rejectedPath` is the expected trace of
 * a rejection the case provokes; the returned check takes how many of them must have appeared.
 */
export function collectErrors(page: Page, rejectedPath?: string) {
	const errors: { text: string; url: string }[] = [];
	page.on('pageerror', (error) => errors.push({ text: String(error), url: '' }));
	page.on('console', (message) => {
		if (message.type() === 'error')
			errors.push({ text: message.text(), url: message.location().url });
	});
	return (expectedRejections: number) => {
		const rejected = (error: { text: string; url: string }) =>
			new URL(error.url || 'about:blank').pathname === rejectedPath &&
			/^Failed to load resource: the server responded with a status of 400(?:\b|\s|\()/.test(
				error.text
			);
		expect(errors.filter(rejected)).toHaveLength(expectedRejections);
		expect(errors.filter((error) => !rejected(error))).toEqual([]);
	};
}

/**
 * One prefix per test, called inside it: a worker evaluates this module once for many files.
 * `[a-z0-9-]` only, since the list search is an ilike where `_` and `%` are wildcards.
 */
export function runPrefix(tag: string) {
	return `e2e-${tag}-${Date.now()}-${randomBytes(4).toString('hex')}`;
}

/** Access update inserts a row without base_model_id for an unknown id, public to every user. */
export async function publishLlm(api: Admin, id: string) {
	const response = await api.request.post('/api/v1/models/model/access/update', {
		headers: api.headers,
		data: { id, name: id, access_grants: [WILDCARD_READ] }
	});
	expect(response.status(), id).toBe(200);
}

/**
 * An agent row on `baseModelId`; `published` adds the wildcard grant, so the publish rules run.
 * `grants` are sent beside it; a grant to one user does not run them.
 */
export async function createAgent(
	api: Admin,
	agent: {
		id: string;
		name: string;
		baseModelId: string;
		meta?: object;
		published?: boolean;
		grants?: object[];
	}
) {
	const grants = [...(agent.published ? [WILDCARD_READ] : []), ...(agent.grants ?? [])];
	const response = await api.request.post('/api/v1/models/create', {
		headers: api.headers,
		data: {
			id: agent.id,
			name: agent.name,
			base_model_id: agent.baseModelId,
			meta: agent.meta ?? {},
			params: {},
			...(grants.length ? { access_grants: grants } : {})
		}
	});
	expect(response.status(), agent.id).toBe(200);
}

/** A role-`user` account added by the administrator, its address derived from the prefix. */
export async function addMember(api: Admin, prefix: string, name = prefix) {
	const member = { email: `${prefix}@harness.local`, password: `${prefix}-pw` };
	const response = await api.request.post('/api/v1/auths/add', {
		headers: api.headers,
		data: { name, role: 'user', ...member }
	});
	expect(response.status(), member.email).toBe(200);
	return { id: (await response.json()).id as string, ...member };
}

/**
 * A browser context signed in as the member. Sign-in sets a token cookie, so it goes through the
 * member's own context, never the administrator's page.request.
 */
export async function openMemberContext(
	browser: Browser,
	member: { email: string; password: string }
) {
	const context = await browser.newContext({ baseURL: BASE_URL });
	const signin = await context.request.post('/api/v1/auths/signin', {
		data: { email: member.email, password: member.password }
	});
	if (signin.status() !== 200) {
		await context.close();
		expect(signin.status(), member.email).toBe(200);
	}
	await context.addInitScript(
		(value) => localStorage.setItem('token', value),
		(await signin.json()).token
	);
	return context;
}

/** A group under the run prefix; only the administrator may create one. Returns its id. */
export async function addGroup(api: Admin, prefix: string) {
	const name = `${prefix}-group`;
	const response = await api.request.post('/api/v1/groups/create', {
		headers: api.headers,
		data: { name, description: '' }
	});
	expect(response.status(), name).toBe(200);
	return (await response.json()).id as string;
}

/**
 * Deletes in order: agents, then LLM rows, then groups, then the user; one failure does not stop
 * the rest. Deleting a model removes its grants, deleting a group does not: the agents go first.
 * The delete route answers 401 for a missing row, an unwritable one and a failed sign-in, so 401
 * is accepted only for the ids in `deleted`, which the spec already deleted through the page.
 */
export async function cleanUp(
	api: Admin,
	rows: {
		agents?: string[];
		llms?: string[];
		groups?: string[];
		userId?: string;
		deleted?: string[];
	}
) {
	const outcomes: { row: string; status: number | string; ok: number[] }[] = [];
	for (const id of [...(rows.agents ?? []), ...(rows.llms ?? [])]) {
		const status = await api.request
			.post('/api/v1/models/model/delete', { headers: api.headers, data: { id } })
			.then((response) => response.status(), String);
		outcomes.push({ row: id, status, ok: rows.deleted?.includes(id) ? [200, 401] : [200] });
	}
	const remove = (row: string, path: string) =>
		api.request
			.delete(path, { headers: api.headers })
			.then((response) => response.status(), String)
			.then((status) => outcomes.push({ row, status, ok: [200] }));
	for (const id of rows.groups ?? []) await remove(id, `/api/v1/groups/id/${id}/delete`);
	if (rows.userId) await remove(rows.userId, `/api/v1/users/${rows.userId}`);
	const failed = outcomes.filter((outcome) => !outcome.ok.includes(outcome.status as number));
	expect(failed, 'cleanup of the agents, LLM rows, groups and user').toEqual([]);
}

/** The list's search box, by its zh-CN name. */
export const searchBox = (page: Page) => page.getByRole('textbox', { name: '搜索智能体' });

/**
 * Searches /workspace/models by `query` and expects exactly the rows of `ids`. The page applies
 * list answers in arrival order, so it types only once the unfiltered list has landed: a late
 * unfiltered answer would put every row back. The rows of `ids` exist, so that list is not empty.
 */
export async function expectListed(page: Page, query: string, ids: string[]) {
	await expect(page.locator('#model-list')).toBeVisible();
	const listed = page.waitForResponse(
		(response) =>
			response.url().includes('/api/v1/models/list') &&
			new URL(response.url()).searchParams.get('query') === query
	);
	await searchBox(page).fill(query);
	expect((await listed).status()).toBe(200);
	await expect(page.locator('[id^="model-item-"]')).toHaveCount(ids.length);
	for (const id of ids) await expect(page.locator(`[id="model-item-${id}"]`)).toBeVisible();
}
