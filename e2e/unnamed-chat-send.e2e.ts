import { expect, type Page } from '@playwright/test';
import {
	createChat,
	editUserMessage,
	failureLogged,
	FAILURE_TEXT,
	fixtures,
	hold,
	inChat,
	MODEL,
	openNewChat,
	prompt,
	readOnlyRow,
	rejectRead,
	routeSocket,
	savedTurn,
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
// Continue Response under an existing message does the same (#1264).

// Same seeded owner defaults as smoke.e2e.ts; owner-sign-in.ts signs in once per run.
process.env.SEED_EMAIL ??= 'admin@harness.local';
process.env.SEED_PASSWORD ??= 'harness-admin-pw';

const CREATE_FAILURE = 'Fixture create failure';
type Sent = Body & { user_message: { id: string } };
type Continued = Body & { assistant_message_id?: string };
type Saved = Record<string, { content: string; parentId: string | null; done?: boolean }>;
type Replied = Body & { message_ids: { message_id: string }[] };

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

// A first send that failed, then a message pair under its reply (S1 of #1260, C-S1 of #1264).
async function pairUnderFailedSend(page: Page, fx: Fixture, tag: string) {
	await openNewChat(page);
	await sendText(page, `${tag} S1`);
	await expect.poll(() => fx.bodies.length).toBe(1);
	await fx.release(0, 'reject');
	await failureLogged(page, 'reject');
	const reply = (fx.bodies[0] as Body & { id: string }).id;
	await expect(page.locator(`#message-${reply}`), 'S1 failed').toContainText(FAILURE_TEXT.reject);
	await messagePair(page, `${tag} pair`);
}

// Cleared by the editor's own keys, as in queue-order.e2e.ts: `fill('')` can lose its Delete.
async function clearComposer(page: Page) {
	await page.locator('#chat-input').press('ControlOrMeta+a');
	await page.locator('#chat-input').press('Backspace');
	await expect(page.locator('#chat-input'), 'the composer is clear').toHaveText('');
}

const continueButton = (page: Page) => page.locator('#continue-response-button');
const failedCreate = (page: Page) => page.getByText('Failed to create chat', { exact: true });

// The page's own error toasts; a notification toast of another worker's chat is not one.
const errorToasts = (page: Page) => page.locator('[data-sonner-toast][data-type="error"]');

const noToast = (page: Page) =>
	expect(errorToasts(page), 'the error toasts are gone').toHaveCount(0, { timeout: 10000 });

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

// Continues the last reply with `click`: one completion goes out with a parent, the reply's id and
// the chat id that the page's `total`-th create returned, the page is on that chat, and the saved
// chat holds the messages that were on the page.
async function continuedWithChatId(
	page: Page,
	fx: Fixture,
	creates: Awaited<ReturnType<typeof routeCreates>>,
	total: number,
	click = () => continueButton(page).click()
) {
	const before = await shown(page);
	const sent = fx.bodies.length;
	await click();
	await expect.poll(() => fx.bodies.length, { message: 'a completion goes out' }).toBe(sent + 1);
	const body = fx.bodies[sent] as Continued;
	expect(before, 'it carries a parent on the page').toContain(body.parent_id);
	expect(body.assistant_message_id, "it carries the continued reply's id").toBe(before.at(-1));
	expect(body.chat_id, 'it carries a chat id').toBeTruthy();
	expect(creates.count, 'create requests').toBe(total);
	const id = creates.ids.at(-1)!;
	expect(body.chat_id, 'the chat id is the created one').toBe(id);
	await expect(page, 'the page is on the created chat').toHaveURL(`/c/${id}`);
	const saved = await savedMessages(page, id);
	expect(Object.keys(saved), 'the saved chat holds the messages on the page').toEqual(
		expect.arrayContaining(before)
	);
	expect(fx.bodies, 'one completion goes out').toHaveLength(sent + 1);
}

test('(P1) a message under a message pair below a failed first reply names the chat', async ({
	page
}) => {
	const fx = await stubSend(page);
	const creates = await routeCreates(page);
	await pairUnderFailedSend(page, fx, 'p1');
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
	await expect(errorToasts(page), 'it is the one error toast').toHaveCount(1);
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

test('(C1) Continue under a message pair below a failed first reply names the chat', async ({
	page
}) => {
	const fx = await stubSend(page);
	const creates = await routeCreates(page);
	await pairUnderFailedSend(page, fx, 'c1');
	await clearComposer(page);
	await continuedWithChatId(page, fx, creates, 1);
});

test('(C2) a failed save at Continue sends nothing, and the next Continue saves the chat', async ({
	page
}) => {
	const fx = await stubSend(page);
	const creates = await routeCreates(page, 3);
	await openNewChat(page);
	await messagePair(page, 'c2 pair');
	await createFailureLogged(page);
	await sendText(page, 'c2 S1');
	await expect(failedCreate(page), "S1's save fails").toBeVisible();
	await createFailureLogged(page);
	await noToast(page);
	await continueButton(page).click();
	await expect
		.poll(async () => fx.bodies.length > 0 || (await failedCreate(page).isVisible()), {
			message: 'Continue settles'
		})
		.toBe(true);
	expect(fx.bodies.map(prompt), 'no completion goes out').toEqual([]);
	await expect(failedCreate(page), 'the failure message shows').toBeVisible();
	expect(creates.count, 'create requests').toBe(3);
	await expect(page, 'the page stays on the new chat').toHaveURL(`/?models=${MODEL}`);
	await expect(continueButton(page), 'Continue still shows').toBeVisible();
	await createFailureLogged(page);
	await noToast(page);
	await continuedWithChatId(page, fx, creates, 4);
});

test('(C3) a user who leaves while Continue saves the chat sees no failure message', async ({
	page
}) => {
	const fx = await stubSend(page);
	const creates = await routeCreates(page, 0, 1);
	await pairUnderFailedSend(page, fx, 'c3');
	await clearComposer(page);
	await continueButton(page).click();
	await expect.poll(() => creates.count, { message: 'the create is held' }).toBe(1);
	await page.locator('a[href="/"][aria-label="New Chat"]:visible').first().click();
	await expect(page.getByText('c3 pair', { exact: true }), 'New Chat is shown').toBeHidden();
	creates.release();
	await expect
		.poll(() => creates.ids.length, { message: 'the released create has answered' })
		.toBe(1);
	await sendText(page, 'c3 S2');
	await expect.poll(() => fx.bodies.length, { message: 'a completion goes out' }).toBe(2);
	const body = fx.bodies[1];
	expect(prompt(body), "it carries the new chat's message").toBe('c3 S2');
	expect(body.parent_id, 'it carries no parent').toBeNull();
	expect(body.chat_id, 'it carries no chat id').toBeFalsy();
	// A toast stays for seconds: checked once, as a retrying check would outlast it.
	expect(await failedCreate(page).isVisible(), 'the failure message does not show').toBe(false);
	expect(creates.count, 'create requests').toBe(1);
	// The stub creates a root request's row before it holds the answer; the case ends after that.
	await expect.poll(() => fx.created.length, { message: 'the stub has created the rows' }).toBe(2);
	expect(fx.bodies.map(prompt), 'the only new completion is the new chat').toEqual([
		'c3 S1',
		'c3 S2'
	]);
});

test('(C4) Continue on a reply to a first message goes out without a chat id, as before', async ({
	page
}) => {
	const fx = await stubSend(page);
	const creates = await routeCreates(page, 1);
	await openNewChat(page);
	await messagePair(page, 'c4 pair');
	await createFailureLogged(page);
	await clearComposer(page);
	const reply = (await shown(page)).at(-1);
	await continueButton(page).click();
	await expect.poll(() => fx.bodies.length, { message: 'a completion goes out' }).toBe(1);
	const body = fx.bodies[0] as Continued;
	expect(body.parent_id, 'it carries no parent').toBeNull();
	expect(body.assistant_message_id, "it carries the continued reply's id").toBe(reply);
	expect(body.chat_id, 'it carries no chat id').toBeFalsy();
	expect(creates.count, 'create requests').toBe(1);
	await expect.poll(() => fx.created.length, { message: 'the stub has created the row' }).toBe(1);
});

test('(C5) a second Continue while the chat is saved does nothing', async ({ page }) => {
	const fx = await stubSend(page);
	const creates = await routeCreates(page, 0, 1);
	await pairUnderFailedSend(page, fx, 'c5');
	await clearComposer(page);
	await continuedWithChatId(page, fx, creates, 1, async () => {
		await continueButton(page).click();
		await expect.poll(() => creates.count, { message: 'the create is held' }).toBe(1);
		await continueButton(page).click();
		creates.release();
	});
});

const MODELS = ['fixture-a', 'fixture-b'];
const stubTwo = (page: Page) =>
	stubSend(
		page,
		MODELS.map((id) => ({ id, name: id }))
	);
const cursor = (page: Page, id: string) => inChat(page, `#message-${id} .animate-pulse`);

// P5's state, then a message from the composer: the page saves the chat with the send's two
// replies not done, and the stub holds the completion, so the backend never processes it (the
// issue's first way, #1266). Then the page is reloaded on the chat. Returns the reply ids.
async function reloadedAfterHeldSend(page: Page, fx: Fixture, tag: string) {
	const creates = await routeCreates(page);
	await openNewChat(page, `/?models=${MODELS.join(',')}`);
	await sendAndStop(page, `${tag} S1`);
	await fx.release(0, 'error');
	await failureLogged(page, 'error');
	await expect(stopButton(page), 'S1 has ended').toBeHidden();
	await noToast(page);
	await sentWithChatId(page, fx, creates, `${tag} S2`, 1);
	const id = creates.ids.at(-1)!;
	const replies = (fx.bodies[1] as Replied).message_ids.map(({ message_id }) => message_id);
	const saved = await savedMessages(page, id);
	expect(
		replies.map((reply) => saved[reply]?.done),
		'the saved row holds both replies not done'
	).toEqual([false, false]);
	await page.reload();
	await expect(page, 'the page is on the chat').toHaveURL(`/c/${id}`);
	for (const reply of replies)
		await expect(page.locator(`#message-${reply}`), 'the reply shows').toBeVisible();
	return replies;
}

test('(R1) a reloaded chat whose send never reached the backend ends every column', async ({
	page
}) => {
	const fx = await stubTwo(page);
	const [other, last] = await reloadedAfterHeldSend(page, fx, 'r1');
	const regenerate = (id: string) => page.locator(`#message-${id} button[aria-label="Regenerate"]`);
	await expect(cursor(page, last), 'the last column has ended').toHaveCount(0);
	await expect(regenerate(last), 'it shows Regenerate').toBeVisible();
	await expect(cursor(page, other), 'the other column has ended').toHaveCount(0);
	await expect(regenerate(other), 'it shows Regenerate').toBeVisible();
	await expect(page.locator('#merge-response-button'), 'the action bar shows').toBeVisible();
	await expect(stopButton(page), 'Stop is hidden').toBeHidden();
});

test('(R2) a reloaded chat with an active task keeps its columns generating', async ({ page }) => {
	const fx = await stubTwo(page);
	let reads = 0;
	await page.route('**/api/tasks/chat/*', (route) => {
		if (route.request().method() !== 'GET') return route.fallback();
		reads++;
		return route.fulfill({ json: { task_ids: ['fixture-task-held'] } });
	});
	const replies = await reloadedAfterHeldSend(page, fx, 'r2');
	await expect(stopButton(page), 'Stop shows').toBeVisible();
	expect(reads, 'the load read the task').toBeGreaterThan(0);
	for (const reply of replies)
		await expect(cursor(page, reply).first(), 'the column is generating').toBeVisible();
});

// Counts the `last_read_at` frames the page sends for chat `id` on its socket.
function lastReadFrames(page: Page, id: string) {
	const frames = { count: 0 };
	page.on('websocket', (ws) =>
		ws.on('framesent', ({ payload }) => {
			if (String(payload).includes('last_read_at') && String(payload).includes(id)) frames.count++;
		})
	);
	return frames;
}

// Observe the page actually parsing the delayed JSON, then let its promise continuations and
// Svelte updates run. A network response alone can arrive before the page reads the body.
async function afterRead(page: Page, path: string, resume: () => void) {
	await page.evaluate((path) => {
		const json = Response.prototype.json;
		Response.prototype.json = async function () {
			const body = await json.call(this);
			if (new URL(this.url).pathname === path) {
				Response.prototype.json = json;
				requestAnimationFrame(() => requestAnimationFrame(() => console.debug('parsed ' + path)));
			}
			return body;
		};
	}, path);
	const parsed = page.waitForEvent('console', (message) => message.text() === 'parsed ' + path);
	resume();
	await parsed;
}

async function checkY(page: Page, y: string, done: boolean) {
	await expect(page, 'the page is on Y').toHaveURL(`/c/${y}`);
	await expect(page).toHaveTitle(/^Load Y /);
	await expect(inChat(page, '#message-u1')).toContainText('text of Load Y');
	if (done) {
		await expect(inChat(page, '#message-a1')).toContainText('reply to Load Y');
		await expect(stopButton(page)).toBeHidden();
	} else {
		await expect(cursor(page, 'a1'), "Y's reply shows its loading cursor").toBeVisible();
		await expect(stopButton(page), 'Stop shows').toBeVisible();
		await expect(
			inChat(page, '#message-a1 button[aria-label="Regenerate"]'),
			"Y's reply has no Regenerate"
		).toHaveCount(0);
	}
}

for (const [id, stage, done = false] of [
	['R3', 'task read before Y finishes'],
	['S1', 'task read after Y finishes'],
	['S2', 'chat read', true],
	['S3', 'tags read'],
	['S4', 'rejected chat read']
] as const) {
	test(`(${id}) X's late ${stage} cannot change Y or complete its navigation`, async ({ page }) => {
		await stubSend(page);
		const x = await savedTurn(page, 'Load X');
		const y = await savedTurn(page, 'Load Y', done);
		const row = `/api/v1/chats/${x}`;
		const task = stage.startsWith('task');
		const path = task ? `/api/tasks/chat/${x}` : row + (id === 'S3' ? '/tags' : '');
		let taskReads = 0;
		await page.route('**/api/tasks/chat/*', (route) => {
			if (route.request().method() !== 'GET') return route.fallback();
			taskReads++;
			const active = route.request().url().endsWith(`/${y}`) && !done;
			return route.fulfill({ json: { task_ids: active ? ['fixture-task-held'] : [] } });
		});
		const tasksY = await hold(page, `/api/tasks/chat/${y}`, 'GET');
		const readY = lastReadFrames(page, y);
		await openNewChat(page);
		await page.getByRole('button', { name: 'Open Sidebar' }).first().click();
		if (path === row) {
			await page.locator(`#sidebar a[href="/c/${x}"]`).hover();
			await expect(page.locator(`#chat-hover-preview-messages-${x} #message-u1`)).toBeVisible();
		}
		const rejected = id === 'S4' ? await rejectRead(page, path) : null;
		const held = await hold(page, path, 'GET');
		await page.locator(`a[href="/c/${x}"]`).first().click();
		await held.reached;
		await page.locator(`a[href="/c/${y}"]`).first().click();
		await tasksY.reached;
		if (id === 'R3') {
			await afterRead(page, path, held.release);
			expect(readY.count, "X's load must not mark Y read").toBe(0);
		}
		tasksY.release();
		await expect.poll(() => readY.count).toBe(1);
		await checkY(page, y, done);
		if (id !== 'R3') await afterRead(page, path, held.release);
		if (rejected) await rejected();
		await checkY(page, y, done);
		expect(readY.count).toBe(1);
		expect(taskReads, 'no new task read on behalf of X').toBe(task ? 2 : 1);
	});
}

test('(S5) a rejected read of the current chat returns to New Chat', async ({ page }) => {
	await stubSend(page);
	const x = await savedTurn(page, 'Missing');
	const rejected = await rejectRead(page, `/api/v1/chats/${x}`);
	await openNewChat(page, `/c/${x}`);
	await rejected();
	await expect(page).toHaveURL('/');
	await expect(page.locator('#chat-input')).toBeVisible();
});

test('(S6) a reload of the same chat keeps its active task and lets navigation finish', async ({
	page
}) => {
	const emit = await routeSocket(page);
	await stubSend(page);
	const y = await savedTurn(page, 'Load Y');
	const path = `/api/tasks/chat/${y}`;
	const first = await hold(page, path, 'GET');
	await openNewChat(page, `/c/${y}`);
	await first.reached;
	await page.route('**' + path, (route) => route.fulfill({ json: { task_ids: ['active'] } }), {
		times: 1
	});
	await afterRead(page, path, () => emit({ chat_id: y, data: { type: 'chat:reload' } }));
	await afterRead(page, path, first.release);
	await checkY(page, y, false);
	// Finish the visible message without ending the task. Now only its ID keeps Stop visible.
	emit({
		chat_id: y,
		message_id: 'a1',
		data: {
			type: 'chat:outlet',
			data: { messages: [{ id: 'a1', content: 'finished', done: true }] }
		}
	});
	await expect(page.locator('#message-a1')).toContainText('finished');
	await expect(stopButton(page)).toBeVisible();
});

test('(S7) a late inactive event reload cannot replace Y’s finished reply', async ({ page }) => {
	const emit = await routeSocket(page);
	await stubSend(page);
	const x = await savedTurn(page, 'Load X');
	const y = await savedTurn(page, 'Load Y', true);
	await page.route(`**/api/tasks/chat/${x}`, (route) =>
		route.fulfill({ json: { task_ids: ['active'] } })
	);
	await openNewChat(page, `/c/${x}`);
	await expect(stopButton(page)).toBeVisible();
	const path = `/api/v1/chats/${x}`;
	const reload = await hold(page, path, 'GET');
	emit({ chat_id: x, message_id: 'a1', data: { type: 'chat:active', data: { active: false } } });
	await reload.reached;
	await page.getByRole('button', { name: 'Open Sidebar' }).first().click();
	await page.locator(`a[href="/c/${y}"]`).first().click();
	await checkY(page, y, true);
	await afterRead(page, path, reload.release);
	await checkY(page, y, true);
});

const listPath = '/api/v1/chats/';
const tagsPath = listPath + 'all/tags';

async function saveY(page: Page, y: string) {
	const row = await editUserMessage(page, '#message-u1', 'edited Y');
	const response = page.waitForResponse(
		(res) =>
			new URL(res.url()).pathname === listPath + y &&
			res.request().method() === 'POST' &&
			res.request().postDataJSON().chat.history
	);
	await row.locator('#save-edit-message-button').click();
	const saved = await response;
	expect(saved.ok()).toBe(true);
	const sent = saved.request().postDataJSON().chat;
	expect(Object.keys(sent.history.messages).sort()).toEqual(['a1', 'u1']);
	const { u1, a1 } = sent.history.messages;
	expect([u1.content, a1.content]).toEqual(['edited Y', 'reply to Load Y']);
	expect(JSON.stringify(sent)).not.toContain('Load X');
	const rows = await savedMessages(page, y);
	expect(Object.keys(rows).sort()).toEqual(['a1', 'u1']);
	expect([rows.u1.content, rows.a1.content]).toEqual(['edited Y', 'reply to Load Y']);
}

for (const [id, type, messageId, mode] of [
	['E1', 'chat:title', 'a1', 'ok'],
	['E2', 'chat:tags', 'x-only', 'ok'],
	['E3', 'chat:title', 'x-only', 'ok'],
	['E4', 'chat:tags', 'a1', 'ok'],
	['E5', 'chat:tags', 'x-only', 'row'],
	['E6', 'chat:title', 'a1', 'reject'],
	['E7', 'chat:tags', 'a1', 'reject'],
	['E8', 'chat:tags', 'a1', 'reject tags']
]) {
	test(`(${id}) ${type} for X cannot change Y or its next save (${messageId}, ${mode})`, async ({
		page
	}) => {
		const emit = await routeSocket(page);
		await stubSend(page);
		const x = await savedTurn(page, 'Load X', true, messageId);
		const y = await savedTurn(page, 'Load Y', true);
		const headers = { Authorization: `Bearer ${await token(page)}` };
		try {
			await openNewChat(page, `/c/${x}`);
			await expect(inChat(page, '#message-' + messageId)).toContainText('reply to Load X');
			await page.getByRole('button', { name: 'Open Sidebar' }).first().click();
			const path =
				type === 'chat:title' ? listPath : mode === 'reject tags' ? tagsPath : listPath + x;
			const rejected = mode.startsWith('reject')
				? await rejectRead(page, path, 'metadata refresh failed')
				: null;
			if (mode === 'row') await readOnlyRow(page, path);
			const request = await hold(page, path, 'GET');
			emit({
				chat_id: x,
				message_id: messageId,
				data: { type, data: type === 'chat:title' ? 'Updated X' : ['tag'] }
			});
			await request.reached;
			await page.locator(`a[href="/c/${y}"]`).first().click();
			await checkY(page, y, true);
			// A successful tag row read starts another request. Await that last response too.
			await afterRead(page, type === 'chat:tags' && !rejected ? tagsPath : path, request.release);
			if (rejected) await rejected();
			if (id === 'E3') {
				await page.locator(`#sidebar a[href="/c/${x}"]`).hover();
				const preview = page.locator(`#chat-hover-preview-messages-${x} #message-u1`);
				await expect(preview).toContainText('text of Load X');
				await expect(preview).toBeVisible();
				await expect(inChat(page, '#message-u1')).toBeVisible();
				await page.screenshot({ path: test.info().outputPath('chat-and-preview.png') });
			}
			await checkY(page, y, true);
			await expect(page.locator('#chat-input'), 'Y still owns its editable row').toBeVisible();
			await saveY(page, y);
		} finally {
			await page.close();
			for (const chat of [x, y])
				expect.soft((await page.request.delete(listPath + chat, { headers })).ok()).toBe(true);
		}
	});
}

for (const leaving of [false, true]) {
	test(
		leaving
			? '(E11) title and tag refreshes continue while leaving a chat'
			: '(E9) edits, title and tag refreshes update the current chat',
		async ({ page }) => {
			const emit = await routeSocket(page);
			await stubSend(page);
			const y = await savedTurn(page, 'Load Y', true);
			// The page strips note_id from the controls. Hold the resulting autosave and the outgoing save.
			const x = leaving ? await createChat(page, MODEL, { note_id: 'fixture' }, 'Leaving') : y;
			const held = leaving ? await hold(page, listPath + x, 'POST') : null;
			const headers = { Authorization: `Bearer ${await token(page)}` };
			const send = (type: string, data: unknown = {}) =>
				emit({ chat_id: x, message_id: 'a1', data: { type, data } });
			try {
				await openNewChat(page, `/c/${x}`);
				if (held) await held.reached;
				else await checkY(page, y, true);
				send('chat:message', { content: 'replacement' });
				await expect(page.locator('#message-a1')).toContainText('replacement');
				send('chat:message:delta', { content: ' appended' });
				await expect(page.locator('#message-a1')).toContainText('replacement appended');
				await page.getByRole('button', { name: 'Open Sidebar' }).first().click();
				const reads: string[] = [];
				if (held) {
					const paths = [listPath + x, listPath + y, listPath, tagsPath];
					page.on('request', (req) => {
						const path = new URL(req.url()).pathname;
						if (req.method() === 'GET' && paths.includes(path)) reads.push(path);
					});
					const outgoing = page.waitForRequest(
						(req) => req.method() === 'POST' && req.url().endsWith(listPath + x)
					);
					await page.locator(`a[href="/c/${y}"]`).first().click();
					await outgoing;
					await expect(page).toHaveURL(`/c/${y}`);
				}
				await page.route(
					(url) => url.pathname === listPath,
					async (route) => {
						const response = await route.fetch();
						const chats = await response.json();
						await route.fulfill({
							response,
							json: chats.map((c: { id: string }) =>
								c.id === x ? { ...c, title: 'Event title' } : c
							)
						});
					},
					{ times: 1 }
				);
				await page.route(
					'**' + tagsPath,
					(route) => route.fulfill({ json: [{ id: 'suggestion', name: 'Event suggestion' }] }),
					{ times: 1 }
				);
				send('chat:title', 'Event title');
				send('chat:tags', ['tag']);
				if (held) await expect.poll(() => reads.slice().sort()).toEqual([listPath, tagsPath]);
				await expect(page.locator(`a[href="/c/${x}"]`).first()).toContainText('Event title');
				if (held) {
					await expect(page).not.toHaveTitle(/^Event title /);
					held.release();
					await checkY(page, y, true);
				} else await expect(page).toHaveTitle(/^Event title /);
				await page.locator('#chat-context-menu-button').click();
				await page.getByPlaceholder('Add a tag...').click();
				await expect(page.getByRole('option', { name: 'Event suggestion' })).toBeVisible();
				await page.keyboard.press('Escape');
				await page.keyboard.press('Escape');
				if (held) return await saveY(page, y);
				await readOnlyRow(page, listPath + y);
				await afterRead(page, tagsPath, () => send('chat:tags', ['tag']));
				await expect(page.getByText('Read only', { exact: true })).toBeVisible();
			} finally {
				held?.release();
				await page.close();
				for (const chat of new Set([x, y]))
					expect.soft((await page.request.delete(listPath + chat, { headers })).ok()).toBe(true);
			}
		}
	);
}
