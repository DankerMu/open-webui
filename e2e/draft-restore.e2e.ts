import { expect, type Page } from '@playwright/test';
import {
	createChat,
	MODEL,
	openNewChat,
	sendLog,
	sendText,
	stubSend,
	token,
	uiSettings,
	type Body,
	type Fixture
} from './chat-send-fixtures';
import { test } from './ocu-auth';

// Restoring a saved draft writes nothing (openspec webui-draft-restore-writes, #1259). The send
// fixture (chat-send-fixtures.ts stubSend) stubs the models list and the completion boundary;
// chats and their stored params are the real backend. The user's setting is `full` in every case.

// Same seeded owner defaults as smoke.e2e.ts; owner-sign-in.ts signs in once per run.
process.env.SEED_EMAIL ??= 'admin@harness.local';
process.env.SEED_PASSWORD ??= 'harness-admin-pw';

const soft = expect.configure({ soft: true });
const TEXT = 'seeded draft';

type Write = { path: string; body: { ui?: { params?: Params }; chat?: { params?: Params } } };
type Params = { tool_approval_mode?: string };

let fx: Fixture;
let writes: Write[];

test.beforeEach(async ({ page }) => {
	fx = await stubSend(page);
	await uiSettings(page, { params: { tool_approval_mode: 'full' } });
	writes = record(page);
});

test.afterEach(({ page }, testInfo) => sendLog(page, testInfo));

// Every settings write and every write of one chat (`POST /api/v1/chats/{id}`), with its body.
function record(page: Page) {
	const seen: Write[] = [];
	page.on('request', (request) => {
		if (request.method() !== 'POST') return;
		const path = new URL(request.url()).pathname;
		if (path === '/api/v1/users/user/settings/update' || /^\/api\/v1\/chats\/[^/]+$/.test(path))
			seen.push({ path, body: request.postDataJSON() });
	});
	return seen;
}

// Seeds the draft for the next page load only: the composer saves its own draft after it mounts,
// and a later load must not get the seed back.
async function seedDraft(page: Page, key: string, mode: string) {
	const draft = {
		prompt: TEXT,
		files: [],
		selectedToolIds: [],
		selectedSkillIds: [],
		selectedFilterIds: [],
		toolApprovalMode: mode
	};
	await page.addInitScript(
		({ key, draft }) => {
			if (sessionStorage.getItem('e2e-draft-seeded')) return;
			sessionStorage.setItem('e2e-draft-seeded', '1');
			sessionStorage.setItem(key, JSON.stringify(draft));
		},
		{ key, draft }
	);
}

// The writes made on open: read once the composer shows the draft, plus 2 s, before the send.
async function writesOnOpen(page: Page) {
	await expect(page.locator('#chat-input')).toContainText(TEXT);
	await page.waitForTimeout(2000);
	return [...writes];
}

async function storedParams(page: Page, id: string): Promise<Params> {
	const response = await page.request.get(`/api/v1/chats/${id}`, {
		headers: { Authorization: `Bearer ${await token(page)}` }
	});
	return (await response.json()).chat.params;
}

// Sends one message and returns the mode its completion request carries.
async function sentMode(page: Page, text: string) {
	await sendText(page, text);
	await expect.poll(() => fx.bodies.length).toBe(1);
	return (fx.bodies[0] as Body & { params?: Params }).params?.tool_approval_mode;
}

test('(R1) a new chat opened with a saved draft writes nothing and is created with the draft mode', async ({
	page
}) => {
	await seedDraft(page, 'chat-input', 'ask');
	await openNewChat(page);
	soft(await writesOnOpen(page), 'nothing is written on open').toEqual([]);
	soft(await sentMode(page, 'r1'), 'the request carries the draft mode').toBe('ask');
	await fx.release(0);
	await expect(page).toHaveURL(`/c/${fx.created[0]}`);
	await soft
		.poll(async () => (await storedParams(page, fx.created[0])).tool_approval_mode, {
			message: 'the created chat stores the draft mode'
		})
		.toBe('ask');
});

test('(R2) a saved chat with its own mode opened with a draft of another mode keeps its mode', async ({
	page
}) => {
	const id = await createChat(page, MODEL, { tool_approval_mode: 'ask' }, 'Draft restore R2');
	await seedDraft(page, `chat-input-${id}`, 'full');
	await openNewChat(page, `/c/${id}`);
	soft(await writesOnOpen(page), 'nothing is written on open').toEqual([]);
	soft(await storedParams(page, id), 'the chat still stores its mode').toEqual({
		tool_approval_mode: 'ask'
	});
	soft(await sentMode(page, 'r2'), 'the request carries the chat mode').toBe('ask');
	await fx.release(0);
});

test('(R3) a saved chat without a mode opened with a draft stays without one and sends the setting', async ({
	page
}) => {
	const id = await createChat(page, MODEL, {}, 'Draft restore R3');
	await seedDraft(page, `chat-input-${id}`, 'ask');
	await openNewChat(page, `/c/${id}`);
	soft(await writesOnOpen(page), 'nothing is written on open').toEqual([]);
	soft(await storedParams(page, id), 'the chat stores no mode').not.toHaveProperty(
		'tool_approval_mode'
	);
	soft(await sentMode(page, 'r3'), 'the request carries the user setting').toBe('full');
	await fx.release(0);
});

test('(R4) a mode chosen in the menu of a saved chat is saved for the user and the chat', async ({
	page
}) => {
	// The Tool Permissions menu shows only with the feature on.
	await page.route('**/api/config', async (route) => {
		const response = await route.fetch();
		const body = await response.json();
		body.features = { ...body.features, enable_tool_permissions: true };
		await route.fulfill({ response, json: body });
	});
	const id = await createChat(page, MODEL, {}, 'Draft restore R4');
	await openNewChat(page, `/c/${id}`);
	await expect(page.getByText('hello', { exact: true })).toBeVisible();
	await page.locator('#input-menu-button').click();
	await page.getByRole('button', { name: /Tool Permissions/ }).click();
	await page.getByRole('button', { name: 'Ask for approval' }).click();
	// On bodies, not counts: the params autosave can add a second chat write.
	await expect
		.poll(() => writes.some((write) => write.body.ui?.params?.tool_approval_mode === 'ask'), {
			message: 'a settings write carries the choice'
		})
		.toBe(true);
	await expect
		.poll(
			() =>
				writes.some(
					(write) =>
						write.path === `/api/v1/chats/${id}` &&
						write.body.chat?.params?.tool_approval_mode === 'ask'
				),
			{ message: 'a chat write carries the choice' }
		)
		.toBe(true);
	await page.keyboard.press('Escape');
	expect(await sentMode(page, 'r4'), 'the request carries the choice').toBe('ask');
	await fx.release(0);
});
