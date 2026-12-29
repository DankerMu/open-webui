import { randomBytes } from 'node:crypto';
import { expect, type Browser, type Page, type Request } from '@playwright/test';
import type { Admin } from './ocu-auth';

// Shared rows and checks of the agent specs (openspec/changes/archive/2026-12-18-webui-agent-center, task 14.1).
// Loads in the baseline and the OCU run: it imports nothing that needs OCU_E2E_CONTEXT.
const BASE_URL = process.env.BASE_URL ?? 'http://localhost:5173';
const WILDCARD_READ = { principal_type: 'user', principal_id: '*', permission: 'read' };

/**
 * The models client's `console.error` of a refused body, as Playwright renders the argument's
 * preview (probe of task 23.1 on the create page).
 */
export const MODEL_CLIENT_LOG = '{detail: Object}';

/** A refusal the case provokes: `times` answers of `status` at the pathname `path`. */
type DeclaredRefusal = { status: number; path: string; times: number; clientLog?: boolean };
type Logged = { text: string; url: string };

const failedLoad = (status: number, path?: string) => (error: Logged) =>
	new URL(error.url || 'about:blank').pathname === path &&
	new RegExp(
		`^Failed to load resource: the server responded with a status of ${status}(?:\\b|\\s|\\()`
	).test(error.text);

/**
 * Page errors and console errors. A 400 resource line from `rejectedPath` is the expected trace of
 * a rejection the case provokes; the returned check takes how many of them must have appeared.
 * With a list, the check takes no count: each declaration's resource lines, one client line
 * `MODEL_CLIENT_LOG` per refusal unless the API client handles it without logging, nothing else, and no page error.
 */
export function collectErrors(page: Page, rejectedPath?: string): (expected: number) => void;
export function collectErrors(page: Page, rejected: DeclaredRefusal[]): () => void;
export function collectErrors(page: Page, rejected?: string | DeclaredRefusal[]) {
	const errors: Logged[] = [];
	page.on('pageerror', (error) => errors.push({ text: String(error), url: '' }));
	page.on('console', (message) => {
		if (message.type() === 'error')
			errors.push({ text: message.text(), url: message.location().url });
	});
	if (Array.isArray(rejected))
		return () => {
			// A page error is stored without a url: it is never the client line.
			const client = (error: Logged) => error.url !== '' && error.text === MODEL_CLIENT_LOG;
			const declared = (error: Logged) =>
				client(error) ||
				rejected.some((refusal) => failedLoad(refusal.status, refusal.path)(error));
			for (const refusal of rejected)
				expect(errors.filter(failedLoad(refusal.status, refusal.path)), refusal.path).toHaveLength(
					refusal.times
				);
			const refusals = rejected.reduce(
				(sum, refusal) => sum + (refusal.clientLog === false ? 0 : refusal.times),
				0
			);
			expect(errors.filter(client), MODEL_CLIENT_LOG).toHaveLength(refusals);
			expect(errors.filter((error) => !declared(error))).toEqual([]);
		};
	return (expectedRejections: number) => {
		const isRejected = failedLoad(400, rejected);
		expect(errors.filter(isRejected)).toHaveLength(expectedRejections);
		expect(errors.filter((error) => !isRejected(error))).toEqual([]);
	};
}

// Keep routing until the page closes. Retiring the last route after the 400 can stall the
// immediate list refresh before it reaches the server.
export async function refuseFirstWrite(
	page: Page,
	method: 'POST' | 'DELETE',
	path: string,
	message: string,
	held?: Promise<void>
) {
	let first: Request | undefined;
	await page.route(new URL(path, BASE_URL).href, async (route) => {
		if (first || route.request().method() !== method) return route.fallback();
		first = route.request();
		await held;
		await route.fulfill({ status: 400, json: { detail: { message } } });
	});
	return (request: Request) => request === first;
}

/**
 * One prefix per test, called inside it: a worker evaluates this module once for many files.
 * `[a-z0-9-]` only, since the list search is an ilike where `_` and `%` are wildcards.
 */
export function runPrefix(tag: string) {
	return `e2e-${tag}-${Date.now()}-${randomBytes(4).toString('hex')}`;
}

/** Access update inserts a row without base_model_id for an unknown id, with `grants` only. */
export async function addLlm(api: Admin, id: string, grants: object[]) {
	const response = await api.request.post('/api/v1/models/model/access/update', {
		headers: api.headers,
		data: { id, name: id, access_grants: grants }
	});
	expect(response.status(), id).toBe(200);
}

/** An LLM row public to every user. */
export async function publishLlm(api: Admin, id: string) {
	await addLlm(api, id, [WILDCARD_READ]);
}

/**
 * The baseline stack serves no model, so the base-model selector is empty: the page's answer of
 * `/api/models` gets `ids` appended. A stub of the list the page reads, never of a write.
 */
export async function offerLlms(page: Page, ids: string[]) {
	const offered = ids.map((id) => ({ id, name: id, info: { meta: { capabilities: {} } } }));
	await page.route(
		(url) => url.pathname === '/api/models',
		async (route) => {
			const response = await route.fetch();
			const body: { data: object[] } = await response.json();
			await route.fulfill({ response, json: { ...body, data: [...body.data, ...offered] } });
		}
	);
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
 * A knowledge base of the caller, created with `grants` in one call; returns its server id. The
 * create route filters and stores the grants, and embeds the name against the harness's closed port.
 */
export async function addKnowledge(api: Admin, name: string, grants: object[] = []) {
	const response = await api.request.post('/api/v1/knowledge/create', {
		headers: api.headers,
		data: { name, description: '', access_grants: grants }
	});
	expect(response.status(), name).toBe(200);
	return (await response.json()).id as string;
}

/** A native Skill of the caller, active and without grants; `id` is already `[a-z0-9_-]+`. */
export async function addSkill(api: Admin, skill: { id: string; name: string }) {
	const response = await api.request.post('/api/v1/skills/create', {
		headers: api.headers,
		data: { ...skill, content: `${skill.name}: a Skill row of an e2e run.` }
	});
	expect(response.status(), skill.id).toBe(200);
}

/**
 * Deletes in order: agents, then LLM rows, then knowledge bases and Skills, then groups, then the
 * user; one failure does not stop the rest. Deleting a model removes its grants, deleting a group
 * does not: the agents go first, which also keeps a knowledge delete from rewriting them.
 * The model delete answers 401 for a missing row, an unwritable one and a failed sign-in, so 401
 * is accepted only for the ids in `deleted`, which the spec already deleted through the page.
 */
export async function cleanUp(
	api: Admin,
	rows: {
		agents?: string[];
		llms?: string[];
		knowledge?: string[];
		skills?: string[];
		groups?: string[];
		userId?: string;
		deleted?: string[];
	}
) {
	const outcomes: { row: string; status: number | string; ok: (number | string)[] }[] = [];
	for (const id of [...(rows.agents ?? []), ...(rows.llms ?? [])]) {
		const status = await api.request
			.post('/api/v1/models/model/delete?confirm_dependents=true', {
				headers: api.headers,
				data: { id }
			})
			.then((response) => response.status(), String);
		outcomes.push({ row: id, status, ok: rows.deleted?.includes(id) ? [200, 401] : [200] });
	}
	// `checked`: a knowledge base's and a Skill's delete answer 200 with `false` on a database failure.
	const remove = (row: string, path: string, checked = false) =>
		api.request
			.delete(path, { headers: api.headers })
			.then(async (response) =>
				checked ? `${response.status()} ${await response.text()}` : response.status()
			)
			.catch(String)
			.then((status) => outcomes.push({ row, status, ok: [checked ? '200 true' : 200] }));
	for (const id of rows.knowledge ?? [])
		await remove(`knowledge base ${id}`, `/api/v1/knowledge/${id}/delete`, true);
	for (const id of rows.skills ?? [])
		await remove(`Skill ${id}`, `/api/v1/skills/id/${id}/delete`, true);
	for (const id of rows.groups ?? []) await remove(id, `/api/v1/groups/id/${id}/delete`);
	if (rows.userId) await remove(rows.userId, `/api/v1/users/${rows.userId}`);
	const failed = outcomes.filter((outcome) => !outcome.ok.includes(outcome.status));
	expect(
		failed,
		'cleanup of the agents, LLM rows, knowledge bases, Skills, groups and user'
	).toEqual([]);
}

/** The list's search box, by its zh-CN name. */
export const searchBox = (page: Page) => page.getByRole('textbox', { name: '搜索智能体' });

/**
 * Searches /workspace/models by `query` and expects exactly the rows of `ids`. It types only once
 * the list has rendered, which orders its own steps: the list, then the answer to its query. The
 * rows of `ids` exist, so that list is not empty.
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

// Let the client apply the completed response and paint before inspecting or using it.
export const afterPaint = (page: Page) =>
	page.evaluate(
		() =>
			new Promise<void>((resolve) =>
				requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
			)
	);
