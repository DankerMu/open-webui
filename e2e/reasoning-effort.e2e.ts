import { expect, type Page } from '@playwright/test';
import * as fs from 'node:fs';
import { NEW_CHAT_SETUP_WAIT_MS } from '../src/lib/components/chat/new-chat-setup';
import { finishOnboarding, openAuthenticatedPage, test } from './ocu-auth';

// Composer thinking-strength selector (openspec chat-reasoning-effort, evidence d). Models and the completion
// endpoint are stubbed at the network boundary; chats, params saves and reloads are real.

// Same seeded owner defaults as smoke.e2e.ts; owner-sign-in.ts signs in once per run (sign-in is rate limited).
process.env.SEED_EMAIL ??= 'admin@harness.local';
process.env.SEED_PASSWORD ??= 'harness-admin-pw';
const evidence = '.run/ui-evidence';
fs.mkdirSync(evidence, { recursive: true });

const MODELS = [
	{ id: 'qwen3.8-27b', name: 'Qwen3.8 27B' },
	{ id: 'deepseek-v4.1-flash-1017', name: 'DeepSeek V4.1 Flash' },
	{ id: 'fixture-generic', name: 'Generic fixture' },
	{ id: 'fixture-generic-two', name: 'Generic fixture two' }
];
const MEDIUM = { reasoning_effort: 'medium', thinking: null };
const HIGH = { reasoning_effort: 'high', thinking: null };
const OFF = { reasoning_effort: null, thinking: { type: 'disabled' } };

type Sent = {
	chat_id?: string;
	model: string;
	params: Record<string, unknown>;
	tool_ids?: string[];
	skill_ids?: string[];
	filter_ids?: string[];
};
const sent = new WeakMap<Page, Sent[]>();
const problems = new WeakMap<Page, string[]>();

async function token(page: Page) {
	return page.evaluate(() => localStorage.token as string);
}

async function createChat(
	page: Page,
	model: string,
	params: Record<string, unknown>,
	title: string
) {
	const user = {
		id: 'u1',
		parentId: null,
		childrenIds: ['a1'],
		role: 'user',
		content: 'hi',
		timestamp: 1,
		models: [model]
	};
	const reply = {
		id: 'a1',
		parentId: 'u1',
		childrenIds: [],
		role: 'assistant',
		content: 'hello',
		model,
		done: true,
		timestamp: 2
	};
	const response = await page.request.post('/api/v1/chats/new', {
		headers: { Authorization: `Bearer ${await token(page)}` },
		data: {
			chat: {
				title,
				models: [model],
				params,
				history: { messages: { u1: user, a1: reply }, currentId: 'a1' },
				messages: [user, reply]
			}
		}
	});
	expect(response.ok()).toBe(true);
	return (await response.json()).id as string;
}

async function savedParams(page: Page, id: string) {
	const response = await page.request.get(`/api/v1/chats/${id}`, {
		headers: { Authorization: `Bearer ${await token(page)}` }
	});
	return (await response.json()).chat?.params ?? {};
}

// The Dropdown wrapper (span role=button) takes its name from this button; target the button itself.
const trigger = (page: Page) => page.locator('button[aria-label^="Thinking strength: "]');

async function pick(page: Page, label: string) {
	await trigger(page).click();
	await page.getByRole('menuitemradio', { name: label, exact: true }).click();
	await expect(page.getByRole('menu')).toBeHidden();
	await expect(trigger(page)).toHaveAttribute('aria-label', `Thinking strength: ${label}`);
}

async function selectModel(page: Page, name: string) {
	await page.locator('#model-selector-model-button').click();
	await page.getByRole('option', { name: `Select ${name} model` }).click();
	await expect(page.locator('#model-selector-model-button')).toHaveAttribute(
		'aria-label',
		`Selected model: ${name}`
	);
}

// Sends one message, returns the intercepted request, and ends the stubbed turn with Stop.
async function send(page: Page, text: string) {
	const requests = sent.get(page)!;
	const count = requests.length;
	await page.locator('#chat-input').fill(text);
	await page.locator('#send-message-button').click();
	await expect.poll(() => requests.length).toBe(count + 1);
	await expect(page).toHaveURL(/\/c\/[^/]+$/);
	const stop = page.getByRole('button', { name: 'Stop', exact: true });
	await stop.click();
	await expect(stop).toBeHidden();
	return requests[count];
}

const effortKeys = (params: Record<string, unknown>) =>
	Object.fromEntries(
		Object.entries(params).filter(([key]) => key === 'reasoning_effort' || key === 'thinking')
	);

test.beforeEach(async ({ page }) => {
	const errors: string[] = [];
	problems.set(page, errors);
	page.on('console', (message) => {
		if (message.type() === 'error') errors.push(message.text());
	});
	page.on('pageerror', (error) => errors.push(String(error)));
	const requests: Sent[] = [];
	sent.set(page, requests);
	await page.route('**/api/models*', (route) =>
		route.fulfill({
			contentType: 'application/json',
			body: JSON.stringify({
				data: MODELS.map((model) => ({
					...model,
					owned_by: 'openai',
					info: { meta: { capabilities: {} } }
				}))
			})
		})
	);
	await page.route('**/api/chat/completions', async (route) => {
		const body = route.request().postDataJSON() as Sent;
		requests.push(body);
		// The completion boundary is stubbed; a new chat gets a real id from the authenticated backend.
		// Any sent id, temporary or saved, is answered with itself, as the backend does; a chat is created only when no id is sent.
		const chatId = body.chat_id
			? body.chat_id
			: await createChat(page, body.model, {}, 'Thinking strength fixture');
		await route.fulfill({
			contentType: 'application/json',
			body: JSON.stringify({ chat_id: chatId })
		});
	});
	await openAuthenticatedPage(page);
});

test.afterEach(async ({ page }) => {
	expect(problems.get(page), 'console and page errors').toEqual([]);
});

test('new Qwen chat sends Medium, then Off and High as mapped, and reopens with High', async ({
	page
}) => {
	await page.goto('/?models=qwen3.8-27b');
	await finishOnboarding(page);
	await expect(trigger(page)).toHaveAttribute('aria-label', 'Thinking strength: Medium');
	const model = await page.locator('#model-selector-model-button').boundingBox();
	const effort = await trigger(page).boundingBox();
	expect(effort!.x).toBeGreaterThanOrEqual(model!.x + model!.width - 1);
	expect(Math.abs(effort!.y + effort!.height / 2 - (model!.y + model!.height / 2))).toBeLessThan(4);

	expect(effortKeys((await send(page, 'first')).params)).toEqual(MEDIUM);
	const id = page.url().split('/c/')[1];
	await pick(page, 'Off');
	expect(effortKeys((await send(page, 'second')).params)).toEqual(OFF);
	await pick(page, 'High');
	expect(effortKeys((await send(page, 'third')).params)).toEqual({
		reasoning_effort: 'high',
		thinking: null
	});
	await expect
		.poll(async () => effortKeys(await savedParams(page, id)))
		.toEqual({
			reasoning_effort: 'high',
			thinking: null
		});
	await page.goto(`/c/${id}`);
	await expect(trigger(page)).toHaveAttribute('aria-label', 'Thinking strength: High');
});

test('model switches carry, default or clear the choice and keep a generic pick', async ({
	page
}) => {
	await page.goto('/?models=qwen3.8-27b');
	await finishOnboarding(page);
	await expect(trigger(page)).toHaveAttribute('aria-label', 'Thinking strength: Medium');
	await selectModel(page, 'DeepSeek V4.1 Flash');
	await expect(trigger(page)).toHaveAttribute('aria-label', 'Thinking strength: High');
	await pick(page, 'Max');
	await selectModel(page, 'Qwen3.8 27B');
	await expect(trigger(page)).toHaveAttribute('aria-label', 'Thinking strength: Medium');
	await selectModel(page, 'Generic fixture');
	await expect(trigger(page)).toHaveAttribute('aria-label', 'Thinking strength: Default');
	const generic = await send(page, 'generic before a pick');
	expect(generic.model).toBe('fixture-generic');
	expect(effortKeys(generic.params)).toEqual({});
	await pick(page, 'XHigh');
	expect(effortKeys((await send(page, 'generic after a pick')).params)).toEqual({
		reasoning_effort: 'xhigh',
		thinking: null
	});
	await selectModel(page, 'Generic fixture two');
	await expect(trigger(page)).toHaveAttribute('aria-label', 'Thinking strength: XHigh');
	expect(effortKeys((await send(page, 'second generic')).params)).toEqual({
		reasoning_effort: 'xhigh',
		thinking: null
	});
});

test('a new chat opened in place on a generic model does not inherit the family default', async ({
	page
}) => {
	await page.goto('/?models=qwen3.8-27b');
	await finishOnboarding(page);
	expect(effortKeys((await send(page, 'qwen first')).params)).toEqual(MEDIUM);
	// An in-app link is a client-side navigation: Chat.svelte resets params in place (initNewChat).
	await page.evaluate(() => {
		const link = document.createElement('a');
		link.href = '/?models=fixture-generic';
		link.textContent = 'new generic chat';
		document.body.append(link);
		link.click();
		link.remove();
	});
	await expect(page.locator('#model-selector-model-button')).toHaveAttribute(
		'aria-label',
		'Selected model: Generic fixture'
	);
	await expect(trigger(page)).toHaveAttribute('aria-label', 'Thinking strength: Default');
	const generic = await send(page, 'generic first');
	expect(generic.model).toBe('fixture-generic');
	expect(effortKeys(generic.params)).toEqual({});
});

test('New Chat in place on a generic default leaves the previous chat saved choice alone', async ({
	page
}) => {
	await page.goto('/?models=qwen3.8-27b');
	await finishOnboarding(page);
	await pick(page, 'High');
	expect(effortKeys((await send(page, 'qwen with high')).params)).toEqual(HIGH);
	const id = page.url().split('/c/')[1];
	await expect.poll(async () => effortKeys(await savedParams(page, id))).toEqual(HIGH);
	// An unsent draft in an in-place chat is stored under the new-chat key and restored by New Chat,
	// whose restore writes params for the chat id it still sees.
	await page.locator('#chat-input').fill('unsent draft');
	await expect
		.poll(() => page.evaluate(() => sessionStorage.getItem('chat-input')))
		.toContain('unsent draft');
	// The session's last selection is the model a new chat starts with (Chat.svelte initNewChat).
	await page.evaluate(() => (sessionStorage.selectedModels = JSON.stringify(['fixture-generic'])));
	await page.locator('a[href="/"][aria-label="New Chat"]:visible').first().click();
	await expect(page.locator('#model-selector-model-button')).toHaveAttribute(
		'aria-label',
		'Selected model: Generic fixture'
	);
	await expect(trigger(page)).toHaveAttribute('aria-label', 'Thinking strength: Default');
	// Past the 400 ms params save and the draft restore's params write.
	await page.waitForTimeout(1000);
	expect(effortKeys(await savedParams(page, id))).toEqual(HIGH);
});

test('auto-submitted ?q= request on a Qwen model carries Medium', async ({ page }) => {
	await page.goto('/?q=hello&models=qwen3.8-27b');
	const requests = sent.get(page)!;
	await expect.poll(() => requests.length).toBe(1);
	await expect(page).toHaveURL(/\/c\/[^/]+$/);
	await page.getByRole('button', { name: 'Stop', exact: true }).click();
	expect(requests[0].model).toBe('qwen3.8-27b');
	expect(effortKeys(requests[0].params)).toEqual(MEDIUM);
});

test('switching between a saved Qwen chat and a saved generic XHigh chat keeps both values', async ({
	page
}) => {
	const qwen = await createChat(page, 'qwen3.8-27b', { ...MEDIUM }, 'Saved Qwen chat');
	const generic = await createChat(
		page,
		'fixture-generic',
		{ reasoning_effort: 'xhigh', thinking: null },
		'Saved generic chat'
	);
	await page.goto(`/c/${qwen}`);
	await finishOnboarding(page);
	await expect(trigger(page)).toHaveAttribute('aria-label', 'Thinking strength: Medium');
	const sidebar = page.getByRole('button', { name: 'Open Sidebar' }).first();
	if (await sidebar.isVisible()) await sidebar.click();
	// Client-side navigation keeps the composer mounted, so chat id, params and model update in place.
	for (const [id, label] of [
		[generic, 'XHigh'],
		[qwen, 'Medium'],
		[generic, 'XHigh']
	]) {
		await page.locator(`a[href="/c/${id}"]`).first().click();
		await expect(page).toHaveURL(`/c/${id}`);
		await expect(trigger(page)).toHaveAttribute('aria-label', `Thinking strength: ${label}`);
	}
	expect(effortKeys((await send(page, 'saved generic')).params)).toEqual({
		reasoning_effort: 'xhigh',
		thinking: null
	});
	// Past the 400 ms params save: neither chat's saved value was rewritten by the switches.
	await page.waitForTimeout(1000);
	expect(effortKeys(await savedParams(page, generic))).toEqual({
		reasoning_effort: 'xhigh',
		thinking: null
	});
	expect(effortKeys(await savedParams(page, qwen))).toEqual(MEDIUM);
});

test('a first message sent while the new chat is still opening stays and adopts its chat', async ({
	page
}) => {
	// A draft makes the mount init and initNewChat each await a settings save (Chat.svelte restoreChatInput).
	await page.evaluate(() =>
		sessionStorage.setItem('chat-input', JSON.stringify({ prompt: '', toolApprovalMode: 'full' }))
	);
	let release!: () => void;
	const released = new Promise<void>((resolve) => (release = resolve));
	let reach!: () => void;
	const reached = new Promise<void>((resolve) => (reach = resolve));
	let held = 0;
	const settingsSave = '**/api/v1/users/user/settings/update';
	await page.route(settingsSave, async (route) => {
		if (++held === 2) reach();
		await released;
		await route.fallback();
	});
	// One waiter counting answers: two identical waitForResponse calls would both settle on the first.
	let answers = 0;
	const bothAnswered = page.waitForResponse(
		(response) => response.url().includes('/api/v1/users/user/settings/update') && ++answers === 2
	);
	// Registered after the beforeEach stub, so it runs first: the completion (and with it adoption)
	// waits until both held saves have answered, past the point where initNewChat resumes.
	await page.route('**/api/chat/completions', async (route) => {
		await released;
		await bothAnswered;
		await route.fallback();
	});
	await page.goto('/?models=qwen3.8-27b');
	await reached;
	await finishOnboarding(page);
	await page.locator('#chat-input').fill('sent while opening');
	await page.locator('#send-message-button').click();
	release();
	await expect(page).toHaveURL(/\/c\/[^/]+$/);
	await expect(page.getByText('sent while opening', { exact: true })).toBeVisible();
	const stop = page.getByRole('button', { name: 'Stop', exact: true });
	await stop.click();
	await expect(stop).toBeHidden();
});

// A model with default tools, Skills and filters (Chat.svelte setDefaults), and the lists they are
// checked against. Registered after the beforeEach stubs, so these answer first.
const DEFAULTS = {
	tool_ids: ['fixture-tool'],
	skill_ids: ['fixture-skill'],
	filter_ids: ['fixture-filter']
};
// A default tool that needs OAuth sign-in; a colon-free id opens this URL (initiateOAuthRedirect).
const OAUTH_TOOL = 'fixture-oauth-tool';
const OAUTH_START = `/oauth/clients/mcp:${OAUTH_TOOL}/authorize`;
const selection = ({ tool_ids, skill_ids, filter_ids }: Sent) => ({
	tool_ids,
	skill_ids,
	filter_ids
});

async function stubDefaults(page: Page) {
	const defaultsModel = {
		id: 'fixture-defaults',
		name: 'Defaults fixture',
		owned_by: 'openai',
		info: {
			meta: {
				capabilities: {},
				toolIds: DEFAULTS.tool_ids,
				skillIds: DEFAULTS.skill_ids,
				defaultFilterIds: DEFAULTS.filter_ids
			}
		},
		filters: [{ id: 'fixture-filter', name: 'Fixture filter' }]
	};
	const oauthModel = { id: 'fixture-oauth', name: 'OAuth fixture', owned_by: 'openai' };
	await page.route('**/api/models*', (route) =>
		route.fulfill({
			json: {
				data: [
					...MODELS.map((model) => ({
						...model,
						owned_by: 'openai',
						info: { meta: { capabilities: {} } }
					})),
					defaultsModel,
					{ ...oauthModel, info: { meta: { capabilities: {}, toolIds: [OAUTH_TOOL] } } }
				]
			}
		})
	);
	// The list URLs end in `/?`: match on the path.
	await page.route(
		(url) => url.pathname === '/api/v1/tools/',
		(route) =>
			route.fulfill({
				json: [
					{ id: 'fixture-tool', name: 'Fixture tool', meta: {} },
					{ id: OAUTH_TOOL, name: 'Fixture OAuth tool', meta: {}, authenticated: false }
				]
			})
	);
	await page.route(
		(url) => url.pathname === '/api/v1/skills/',
		(route) =>
			route.fulfill({ json: [{ id: 'fixture-skill', name: 'Fixture skill', is_active: true }] })
	);
}

// Holds every matching request until release(); reached settles on the reachAt-th one.
async function hold(page: Page, path: string, method: string, reachAt = 1) {
	let seen = 0;
	let release!: () => void;
	const released = new Promise<void>((resolve) => (release = resolve));
	let reach!: () => void;
	const reached = new Promise<void>((resolve) => (reach = resolve));
	await page.route(
		(url) => url.pathname === path,
		async (route) => {
			if (route.request().method() === method) {
				if (++seen === reachAt) reach();
				await released;
			}
			await route.fallback();
		}
	);
	return { reached, release };
}

// A fresh load whose setup is held at the first list setDefaults awaits (tools come from the layout).
async function freshLoadHeld(page: Page, path = '/?models=fixture-defaults') {
	await stubDefaults(page);
	const functions = await hold(page, '/api/v1/functions/', 'GET');
	await page.goto(path);
	await functions.reached;
	await finishOnboarding(page);
	return functions;
}

async function sendNow(page: Page, text: string) {
	await page.locator('#chat-input').fill(text);
	await page.locator('#send-message-button').click();
	await expect(page.getByText(text, { exact: true })).toBeVisible();
}

const carrying = (requests: Sent[], text: string) =>
	requests.filter((request) => JSON.stringify(request).includes(text));

// Records each OAuth start the page opens in place; a 204 answer leaves the page where it is.
async function stubOAuthStart(page: Page) {
	const starts: string[] = [];
	await page.route(
		(url) => url.pathname === OAUTH_START,
		(route) => (starts.push(route.request().url()), route.fulfill({ status: 204 }))
	);
	return starts;
}
const redirectFlag = (page: Page) =>
	page.evaluate(() => sessionStorage.getItem('oauthRedirectInProgressToolId'));

test('a first message sent while New Chat restores a draft carries the model defaults', async ({
	page
}) => {
	await stubDefaults(page);
	const saved = await createChat(page, 'fixture-defaults', {}, 'Saved defaults chat');
	const skillsLoaded = page.waitForResponse(
		(response) => new URL(response.url()).pathname === '/api/v1/skills/'
	);
	await page.goto(`/c/${saved}`);
	await finishOnboarding(page);
	await skillsLoaded;
	await page.evaluate(() =>
		sessionStorage.setItem(
			'chat-input',
			JSON.stringify({
				prompt: '',
				selectedToolIds: ['fixture-draft-tool'],
				selectedSkillIds: [],
				selectedFilterIds: [],
				toolApprovalMode: 'full'
			})
		)
	);
	// New Chat from /c/<id> mounts a new Chat: its mount init() and initNewChat both restore the
	// draft and each save the settings. Both saves are held; the second means initNewChat is in it.
	const save = '/api/v1/users/user/settings/update';
	const settingsSave = await hold(page, save, 'POST', 2);
	let savesReleased = false;
	const releasedAtSend: boolean[] = [];
	await page.route('**/api/chat/completions', async (route) => {
		releasedAtSend.push(savesReleased);
		await route.fallback();
	});
	const sidebar = page.getByRole('button', { name: 'Open Sidebar' }).first();
	if (await sidebar.isVisible()) await sidebar.click();
	await page.locator('a[href="/"][aria-label="New Chat"]:visible').first().click();
	await settingsSave.reached;
	await sendNow(page, 'sent while the draft restores');
	await page.screenshot({ path: `${evidence}/first-send-defaults-draft.png` });
	savesReleased = true;
	settingsSave.release();
	const requests = sent.get(page)!;
	await expect.poll(() => requests.length).toBe(1);
	// The request left only after the held saves were let go: it waited for initNewChat's.
	expect(releasedAtSend).toEqual([true]);
	expect(selection(requests[0])).toEqual(DEFAULTS);
	await expect(page).toHaveURL(/\/c\/[^/]+$/);
	expect(page.url()).not.toContain(saved);
	const stop = page.getByRole('button', { name: 'Stop', exact: true });
	await stop.click();
	await expect(stop).toBeHidden();
});

test('a first message sent while a fresh load fetches its lists carries the model defaults', async ({
	page
}) => {
	const functions = await freshLoadHeld(page);
	await sendNow(page, 'sent while the lists load');
	await page.screenshot({ path: `${evidence}/first-send-defaults-fresh.png` });
	functions.release();
	const requests = sent.get(page)!;
	await expect.poll(() => requests.length).toBe(1);
	expect(selection(requests[0])).toEqual(DEFAULTS);
	await expect(page).toHaveURL(/\/c\/[^/]+$/);
	const stop = page.getByRole('button', { name: 'Stop', exact: true });
	await stop.click();
	await expect(stop).toBeHidden();
});

test('a second message sent while the first waits for setup follows it into the same chat', async ({
	page
}) => {
	const functions = await freshLoadHeld(page);
	await sendNow(page, 'first while held');
	await page.locator('#chat-input').fill('second while held');
	await page.locator('#send-message-button').click();
	await page.screenshot({ path: `${evidence}/first-send-defaults-queued.png` });
	functions.release();
	const requests = sent.get(page)!;
	await expect.poll(() => requests.length).toBe(1);
	await expect(page).toHaveURL(/\/c\/[^/]+$/);
	const adopted = page.url().split('/c/')[1];
	// The stubbed completion sends no done event: Stop ends the turn and drains the moved queue.
	await page.getByRole('button', { name: 'Stop', exact: true }).click();
	await expect.poll(() => requests.length).toBe(2);
	expect(carrying(requests, 'first while held')).toEqual([requests[0]]);
	expect(carrying(requests, 'second while held')).toEqual([requests[1]]);
	expect(requests.map(selection)).toEqual([DEFAULTS, DEFAULTS]);
	expect(requests[1].chat_id).toBe(adopted);
	// The beforeEach stub creates a chat only for a request without a chat id.
	expect(requests.filter((r) => !r.chat_id)).toHaveLength(1);
	await expect(page.getByText('second while held', { exact: true })).toBeVisible();
	const stop = page.getByRole('button', { name: 'Stop', exact: true });
	await stop.click();
	await expect(stop).toBeHidden();
});

test('leaving for a saved chat while the first message waits for setup sends neither message', async ({
	page
}) => {
	const other = await createChat(page, 'qwen3.8-27b', {}, 'Chat opened while held');
	const functions = await freshLoadHeld(page);
	await sendNow(page, 'leave first');
	await page.locator('#chat-input').fill('leave second');
	await page.locator('#send-message-button').click();
	await expect(page.getByText('leave second', { exact: true })).toBeVisible();
	const sidebar = page.getByRole('button', { name: 'Open Sidebar' }).first();
	if (await sidebar.isVisible()) await sidebar.click();
	await page.locator(`a[href="/c/${other}"]`).first().click();
	await expect(page).toHaveURL(`/c/${other}`);
	await expect(page.getByText('hello', { exact: true })).toBeVisible();
	const answered = page.waitForResponse(
		(response) => new URL(response.url()).pathname === '/api/v1/functions/'
	);
	functions.release();
	await answered;
	// Past the held send's drop: nothing is sent and nothing joins the opened chat.
	await page.waitForTimeout(1500);
	await page.screenshot({ path: `${evidence}/first-send-defaults-left.png` });
	const requests = sent.get(page)!;
	expect(carrying(requests, 'leave first')).toEqual([]);
	expect(carrying(requests, 'leave second')).toEqual([]);
	await expect(page).toHaveURL(`/c/${other}`);
	await expect(page.getByText('leave first', { exact: true })).toBeHidden();
	await expect(page.getByText('leave second', { exact: true })).toBeHidden();
	await expect(page.getByRole('button', { name: 'Stop', exact: true })).toBeHidden();
	// The message queued behind the dropped send does not wait in the next new chat either.
	await page.locator('a[href="/"][aria-label="New Chat"]:visible').first().click();
	await expect(page).toHaveURL('/');
	await expect(page.locator('#chat-input')).toBeVisible();
	await expect(page.getByText('leave second', { exact: true })).toBeHidden();
	await send(page, 'sent in the next new chat');
	// Past the drain that Stop starts: a queue carried over would have been sent by now.
	await page.waitForTimeout(1000);
	expect(carrying(requests, 'leave first')).toEqual([]);
	expect(carrying(requests, 'leave second')).toEqual([]);
	expect(carrying(requests, 'sent in the next new chat')).toHaveLength(1);
});

test('toggling a temporary chat while the first message waits for setup drops it and frees the composer', async ({
	page
}) => {
	const functions = await freshLoadHeld(page);
	await sendNow(page, 'sent before the toggle');
	const requests = sent.get(page)!;
	expect(carrying(requests, 'sent before the toggle')).toEqual([]);
	await page.locator('#temporary-chat-button').click();
	const answered = page.waitForResponse(
		(response) => new URL(response.url()).pathname === '/api/v1/functions/'
	);
	functions.release();
	await answered;
	const stop = page.getByRole('button', { name: 'Stop', exact: true });
	await expect(stop).toBeHidden();
	await page.waitForTimeout(1500);
	expect(carrying(requests, 'sent before the toggle')).toEqual([]);
	await page.screenshot({ path: `${evidence}/first-send-defaults-temporary.png` });
	await page.locator('#chat-input').fill('sent after the toggle');
	// Stop after the completion answers: a Stop before it does not end the stubbed turn.
	const completed = page.waitForResponse(
		(response) => new URL(response.url()).pathname === '/api/chat/completions'
	);
	await page.locator('#send-message-button').click();
	await completed;
	await expect.poll(() => requests.length).toBe(1);
	expect(carrying(requests, 'sent after the toggle')).toEqual([requests[0]]);
	expect(selection(requests[0])).toEqual(DEFAULTS);
	await stop.click();
	await expect(stop).toBeHidden();
});

test('turning a temporary chat off while its first message waits for setup sends nothing and creates no chat', async ({
	page
}) => {
	const functions = await freshLoadHeld(page, '/?temporary-chat=true&models=fixture-defaults');
	await sendNow(page, 'sent in the temporary chat');
	const requests = sent.get(page)!;
	expect(carrying(requests, 'sent in the temporary chat')).toEqual([]);
	await page.locator('#temporary-chat-button').click();
	const answered = page.waitForResponse(
		(response) => new URL(response.url()).pathname === '/api/v1/functions/'
	);
	functions.release();
	await answered;
	// Past the held send's drop: it neither goes out nor creates a saved chat.
	await page.waitForTimeout(1500);
	expect(carrying(requests, 'sent in the temporary chat')).toEqual([]);
	expect(page.url()).not.toMatch(/\/c\//);
	const stop = page.getByRole('button', { name: 'Stop', exact: true });
	await expect(stop).toBeHidden();
	await page.screenshot({ path: `${evidence}/first-send-defaults-temporary-off.png` });
	await page.locator('#chat-input').fill('sent after turning temporary off');
	await page.locator('#send-message-button').click();
	await expect.poll(() => requests.length).toBe(1);
	expect(carrying(requests, 'sent after turning temporary off')).toEqual([requests[0]]);
	expect(selection(requests[0])).toEqual(DEFAULTS);
	// As send(): Stop once the new chat is adopted, after the completion has answered.
	await expect(page).toHaveURL(/\/c\/[^/]+$/);
	await stop.click();
	await expect(stop).toBeHidden();
});

test("a second message sent while a temporary chat's first message waits for setup follows it into the same temporary chat", async ({
	page
}) => {
	const requests = sent.get(page)!;
	const functions = await freshLoadHeld(page, '/?temporary-chat=true&models=fixture-defaults');
	await sendNow(page, 'temporary first while held');
	await page.locator('#chat-input').fill('temporary second while held');
	await page.locator('#send-message-button').click();
	await expect(page.getByText('temporary second while held', { exact: true })).toBeVisible();
	await page.screenshot({ path: `${evidence}/first-send-defaults-temporary-queued.png` });
	const completed = page.waitForResponse(
		(response) => new URL(response.url()).pathname === '/api/chat/completions'
	);
	functions.release();
	await completed;
	expect(requests).toHaveLength(1);
	// The stubbed completion sends no done event: Stop ends the turn and drains the queue.
	const stop = page.getByRole('button', { name: 'Stop', exact: true });
	await stop.click();
	await expect.poll(() => requests.length).toBe(2);
	// The beforeEach stub answers a temporary id with itself, as the backend does: no chat is created.
	expect(requests[0].chat_id).toMatch(/^temporary:/);
	expect(requests[1].chat_id).toBe(requests[0].chat_id);
	expect(carrying(requests, 'temporary second while held')).toEqual([requests[1]]);
	expect(requests.map(selection)).toEqual([DEFAULTS, DEFAULTS]);
	expect(page.url()).not.toMatch(/\/c\//);
	await stop.click();
	await expect(stop).toBeHidden();
});

test('New Chat in place while a first message waits for setup starts the OAuth redirect for the next chat', async ({
	page
}) => {
	const starts = await stubOAuthStart(page);
	const functions = await freshLoadHeld(page, '/?models=fixture-oauth');
	expect(await redirectFlag(page)).toBeNull();
	const sentAt = Date.now();
	await sendNow(page, 'dropped by New Chat');
	// submitPrompt saved the selection in sessionStorage.selectedModels; New Chat on `/` reads it back.
	await page.locator('a[href="/"][aria-label="New Chat"]:visible').first().click();
	await expect(page).toHaveURL(/\/$/);
	await expect(page.getByText('dropped by New Chat', { exact: true })).toBeHidden();
	await expect(page.locator('#model-selector-model-button')).toHaveAttribute(
		'aria-label',
		'Selected model: OAuth fixture'
	);
	// Released past the wait bound, the dropped send would let the redirect go without the fix.
	expect(Date.now() - sentAt).toBeLessThan(NEW_CHAT_SETUP_WAIT_MS);
	functions.release();
	await expect(page.getByRole('button', { name: 'Fixture OAuth tool' })).toBeVisible();
	await page.waitForTimeout(1000);
	expect(carrying(sent.get(page)!, 'dropped by New Chat')).toEqual([]);
	await expect.poll(() => starts.length).toBe(1);
	expect(await redirectFlag(page)).toBe(OAUTH_TOOL);
});

test('a first message waiting for setup defers the OAuth redirect until it is sent', async ({
	page
}) => {
	const starts = await stubOAuthStart(page);
	const functions = await freshLoadHeld(page, '/?models=fixture-oauth');
	await sendNow(page, 'sent before the redirect');
	const completed = page.waitForResponse(
		(response) => new URL(response.url()).pathname === '/api/chat/completions'
	);
	// setDefaults is held before it reads the tools: only from here on can it start the redirect.
	functions.release();
	await completed;
	// Past the send's own settle: still no OAuth start, so the redirect waited for the send.
	await page.waitForTimeout(1000);
	expect(starts).toEqual([]);
	expect(carrying(sent.get(page)!, 'sent before the redirect')).toHaveLength(1);
	await expect(page).toHaveURL(/\/c\/[^/]+$/);
	const stop = page.getByRole('button', { name: 'Stop', exact: true });
	await stop.click();
	await expect(stop).toBeHidden();
});

test('composer screenshots in light and dark and at 390 px', async ({ page }) => {
	const composer = page.locator('#message-input-container');
	for (const theme of ['light', 'dark']) {
		await page.evaluate((value) => localStorage.setItem('theme', value), theme);
		await page.goto('/?models=qwen3.8-27b');
		await finishOnboarding(page);
		await expect(trigger(page)).toHaveAttribute('aria-label', 'Thinking strength: Medium');
		await trigger(page).click();
		await expect(page.getByRole('menuitemradio', { name: 'Medium' })).toHaveAttribute(
			'aria-checked',
			'true'
		);
		const box = (await composer.boundingBox())!;
		await page.screenshot({
			path: `${evidence}/reasoning-effort-qwen-${theme}.png`,
			clip: { x: box.x, y: Math.max(0, box.y - 260), width: box.width, height: box.height + 260 }
		});
		await page.keyboard.press('Escape');
		await selectModel(page, 'Generic fixture');
		await expect(trigger(page)).toHaveAttribute('aria-label', 'Thinking strength: Default');
		await composer.screenshot({ path: `${evidence}/reasoning-effort-generic-${theme}.png` });
	}
	await page.evaluate(() => localStorage.setItem('theme', 'light'));
	await page.setViewportSize({ width: 390, height: 844 });
	await page.goto('/?models=qwen3.8-27b');
	await finishOnboarding(page);
	await expect(trigger(page)).toHaveAttribute('aria-label', 'Thinking strength: Medium');
	await expect(trigger(page).getByText('Medium')).toBeHidden();
	const model = (await page.locator('#model-selector-model-button').boundingBox())!;
	const effort = (await trigger(page).boundingBox())!;
	expect(effort.x).toBeGreaterThanOrEqual(model.x + model.width - 1);
	expect(effort.x + effort.width).toBeLessThanOrEqual(390);
	await page.screenshot({ path: `${evidence}/reasoning-effort-390.png` });
});
