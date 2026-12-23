import { expect, type Page } from '@playwright/test';
import {
	failureLogged,
	FAILURE_TEXT,
	fixtures,
	hold,
	MODEL,
	openNewChat,
	prompt,
	sendAndStop,
	sendLog,
	sendText,
	stopButton,
	stubSend,
	token,
	type Body,
	type Fixture,
	type PageError
} from './chat-send-fixtures';
import { test } from './ocu-auth';

// A message sent under an existing message in a chat without an id saves the chat first and goes
// out with its id (openspec webui-unnamed-chat-send, #1260). The page's create requests pass
// through a route on `/api/v1/chats/new`; the stub's own creates use `page.request` and do not.

// Same seeded owner defaults as smoke.e2e.ts; owner-sign-in.ts signs in once per run.
process.env.SEED_EMAIL ??= 'admin@harness.local';
process.env.SEED_PASSWORD ??= 'harness-admin-pw';

const CREATE_FAILURE = 'Fixture create failure';
type Sent = Body & { user_message: { id: string } };
type Saved = Record<string, { content: string; parentId: string | null }>;

test.afterEach(({ page }, testInfo) => sendLog(page, testInfo));

// Counts the page's create requests; the first `failing` are answered 500. `ids` holds the id each
// successful create returned, once the page has its answer. The `holdAt`-th create waits for
// `release()`; `reached` settles when it arrives.
async function routeCreates(page: Page, failing = 0, holdAt = 0) {
	let release!: () => void;
	const released = new Promise<void>((resolve) => (release = resolve));
	let reach!: () => void;
	const reached = new Promise<void>((resolve) => (reach = resolve));
	const creates = { count: 0, ids: [] as string[], reached, release };
	await page.route('**/api/v1/chats/new', async (route) => {
		const index = ++creates.count;
		if (index === holdAt) {
			reach();
			await released;
		}
		if (index <= failing) return route.fulfill({ status: 500, json: { detail: CREATE_FAILURE } });
		const response = await route.fetch();
		const json = await response.json();
		await route.fulfill({ response, json });
		creates.ids.push(json.id);
	});
	return creates;
}

// Waits for the two console errors of one failed create and removes them, so `sendLog` checks the
// rest: the failed-resource line and the `console.error` of createNewChat.
async function createFailureLogged(page: Page) {
	const fx = fixtures.get(page)!;
	const kinds = [
		({ text, url }: PageError) =>
			url.endsWith('/api/v1/chats/new') && text.includes('status of 500'),
		({ text, url }: PageError) =>
			url.includes('/apis/chats/index.ts') && text.includes(CREATE_FAILURE)
	];
	for (const kind of kinds) {
		await expect
			.poll(() => fx.errors.filter(kind).length, { message: 'the failed create is logged once' })
			.toBe(1);
		fx.errors.splice(fx.errors.findIndex(kind), 1);
	}
}

// The ids of the messages on the page.
const shown = (page: Page) =>
	page
		.locator('[id^="message-"]')
		.evaluateAll((els) =>
			els.map((el) => el.id.slice('message-'.length)).filter((id) => /^[0-9a-f-]{36}$/.test(id))
		);

async function savedMessages(page: Page, id: string) {
	const response = await page.request.get(`/api/v1/chats/${id}`, {
		headers: { Authorization: `Bearer ${await token(page)}` }
	});
	expect(response.ok(), 'the saved chat reads back').toBe(true);
	return (await response.json()).chat.history.messages as Saved;
}

// Generate Message Pair (its button is hidden; the shortcut clicks it) adds `text` and a reply.
async function messagePair(page: Page, text: string) {
	await page.locator('#chat-input').fill(text);
	await page.locator('#generate-message-pair-button').evaluate((el) => (el as HTMLElement).click());
	await expect(page.getByText(/^\[RESPONSE\] /), "the pair's reply shows").toBeVisible();
}

const noToast = (page: Page) =>
	expect(page.locator('[data-sonner-toast]'), 'no toast shows').toHaveCount(0, { timeout: 10000 });

// Sends `text` from the composer: one completion goes out with a parent and the chat id that the
// page's `total`-th create returned, the page is on that chat, and the saved chat holds the
// messages that were on the page before the send and the sent message.
async function sentWithChatId(
	page: Page,
	fx: Fixture,
	creates: Awaited<ReturnType<typeof routeCreates>>,
	text: string,
	total: number
) {
	const before = await shown(page);
	const sent = fx.bodies.length;
	await sendText(page, text);
	await expect.poll(() => fx.bodies.length, { message: 'a completion goes out' }).toBe(sent + 1);
	const body = fx.bodies[sent] as Sent;
	expect(prompt(body), 'it carries the message').toBe(text);
	expect(before, 'it carries a parent on the page').toContain(body.parent_id);
	expect(body.chat_id, 'it carries a chat id').toBeTruthy();
	expect(creates.count, 'create requests').toBe(total);
	const id = creates.ids.at(-1)!;
	expect(body.chat_id, 'the chat id is the created one').toBe(id);
	await expect(page, 'the page is on the created chat').toHaveURL(`/c/${id}`);
	const saved = await savedMessages(page, id);
	expect(Object.keys(saved), 'the saved chat holds the messages before the send').toEqual(
		expect.arrayContaining(before)
	);
	expect(saved[body.user_message.id], 'and the sent message').toMatchObject({
		content: text,
		parentId: body.parent_id
	});
	expect(fx.bodies.map(prompt), 'one completion goes out').toHaveLength(sent + 1);
}

test('(P1) a message under a message pair below a failed first reply names the chat', async ({
	page
}) => {
	const fx = await stubSend(page);
	const creates = await routeCreates(page);
	await openNewChat(page);
	await sendText(page, 'p1 S1');
	await expect.poll(() => fx.bodies.length).toBe(1);
	await fx.release(0, 'reject');
	await failureLogged(page, 'reject');
	const reply = (fx.bodies[0] as Body & { id: string }).id;
	await expect(page.locator(`#message-${reply}`), 'S1 failed').toContainText(FAILURE_TEXT.reject);
	await messagePair(page, 'p1 pair');
	await sentWithChatId(page, fx, creates, 'p1 S2', 1);
});

test('(P2) a message after a temporary chat turned off during its first send names the chat', async ({
	page
}) => {
	const fx = await stubSend(page);
	const creates = await routeCreates(page);
	const functions = await hold(page, '/api/v1/functions/', 'GET');
	await page.goto(`/?temporary-chat=true&models=${MODEL}`);
	await functions.reached;
	await sendText(page, 'p2 S1');
	await expect(stopButton(page), 'S1 waits for the setup').toBeVisible();
	await page.locator('#temporary-chat-button').click();
	functions.release();
	await expect(stopButton(page), 'S1 is abandoned: its reply ends').toBeHidden();
	expect(fx.bodies, 'S1 sends nothing').toEqual([]);
	await sentWithChatId(page, fx, creates, 'p2 S2', 1);
});

test('(P3) a message under a message pair whose save failed names the chat', async ({ page }) => {
	const fx = await stubSend(page);
	const creates = await routeCreates(page, 1);
	await openNewChat(page);
	await messagePair(page, 'p3 pair');
	await createFailureLogged(page);
	await sentWithChatId(page, fx, creates, 'p3 S1', 2);
});

test('(P4) a failed save sends nothing, and the next message saves the chat', async ({ page }) => {
	const fx = await stubSend(page);
	const creates = await routeCreates(page, 2);
	await openNewChat(page);
	await messagePair(page, 'p4 pair');
	await createFailureLogged(page);
	const failed = page.getByText('Failed to create chat', { exact: true });
	await sendText(page, 'p4 S1');
	await expect
		.poll(async () => fx.bodies.length > 0 || (await failed.isVisible()), {
			message: 'the send settles'
		})
		.toBe(true);
	expect(fx.bodies.map(prompt), 'no completion goes out').toEqual([]);
	await expect(failed, 'the failure message shows').toBeVisible();
	expect(creates.count, 'create requests').toBe(2);
	await expect(stopButton(page), 'the reply ends').toBeHidden();
	await expect(page, 'the page stays on the new chat').toHaveURL(`/?models=${MODEL}`);
	await createFailureLogged(page);
	await noToast(page);
	await sentWithChatId(page, fx, creates, 'p4 S2', 3);
});

test('(P5) a message after two models stopped before an error answer names the chat', async ({
	page
}) => {
	const models = ['fixture-a', 'fixture-b'];
	const fx = await stubSend(
		page,
		models.map((id) => ({ id, name: id }))
	);
	const creates = await routeCreates(page);
	await openNewChat(page, `/?models=${models.join(',')}`);
	await sendAndStop(page, 'p5 S1');
	await fx.release(0, 'error');
	await failureLogged(page, 'error');
	const replies = (fx.bodies[0] as Body & { message_ids: { message_id: string }[] }).message_ids;
	await expect(
		page.locator(`#message-${replies[0].message_id}`),
		'the first column shows the error'
	).toContainText(FAILURE_TEXT.error);
	await expect(stopButton(page), 'no reply is pending').toBeHidden();
	await noToast(page);
	await sentWithChatId(page, fx, creates, 'p5 S2', 1);
});

test('(P6) a user who leaves while the chat is saved sees no failure message', async ({ page }) => {
	const fx = await stubSend(page);
	const creates = await routeCreates(page, 1, 2);
	await openNewChat(page);
	await messagePair(page, 'p6 pair');
	await createFailureLogged(page);
	await sendText(page, 'p6 S1');
	await creates.reached;
	await page.locator('a[href="/"][aria-label="New Chat"]:visible').first().click();
	await expect(page.getByText('p6 pair', { exact: true }), 'New Chat is shown').toBeHidden();
	creates.release();
	await expect
		.poll(() => creates.ids.length, { message: 'the released create has answered' })
		.toBe(1);
	await sendText(page, 'p6 S2');
	await expect.poll(() => fx.bodies.length, { message: 'a completion goes out' }).toBe(1);
	const body = fx.bodies[0];
	expect(prompt(body), "it carries the new chat's message").toBe('p6 S2');
	expect(body.parent_id, 'it carries no parent').toBeNull();
	expect(body.chat_id, 'it carries no chat id').toBeFalsy();
	// A toast stays for seconds: checked once, as a retrying check would outlast it.
	const failed = page.getByText('Failed to create chat', { exact: true });
	expect(await failed.isVisible(), 'the failure message does not show').toBe(false);
	expect(creates.count, 'create requests').toBe(2);
	// The stub creates a root request's row before it holds the answer; the case ends after that.
	await expect.poll(() => fx.created.length, { message: 'the stub has created the row' }).toBe(1);
});
