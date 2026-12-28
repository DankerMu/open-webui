import { expect, type Page } from '@playwright/test';
import {
	createChat,
	failureLogged,
	FAILURE_TEXT,
	FILE_ID,
	finishedTurn,
	heldUpload,
	hold,
	MODEL,
	openNewChat,
	prompt,
	queueOff,
	routeSocket,
	sendLog,
	sendNow,
	sendText,
	stopButton,
	stubSend,
	token,
	type Body,
	type Failure,
	type Fixture
} from './chat-send-fixtures';
import { test } from './ocu-auth';

// Messages queued before a new chat is named keep their order, and "Send now" sends nothing without
// a chat id (openspec webui-queue-order-after-adoption, #1243). In a chat whose first send failed,
// the queue sends nothing on its own (openspec webui-orphan-queue-drain, #1252). Each case calls
// `stubSend` itself: Q3 routes the socket before the page opens.

// Same seeded owner defaults as smoke.e2e.ts; owner-sign-in.ts signs in once per run.
process.env.SEED_EMAIL ??= 'admin@harness.local';
process.env.SEED_PASSWORD ??= 'harness-admin-pw';

const soft = expect.configure({ soft: true });
const REFUSAL = 'Oops! There was an error in the previous response.';
const id = (body: Body) => (body as Body & { id: string }).id;
const files = (body: Body) => (body as Body & { files?: { id: string }[] }).files?.map((f) => f.id);

// The completions after S1's, as the backend branches on them; S1's failed reply named as parent.
const sentAfter = (fx: Fixture) =>
	fx.bodies.slice(1).map((body) => ({
		prompt: prompt(body),
		chat_id: body.chat_id,
		parent: body.parent_id === id(fx.bodies[0]) ? "S1's reply" : body.parent_id
	}));

// Over 1 s, no completion goes out after S1's.
async function nothingSent(page: Page, fx: Fixture) {
	await page.waitForTimeout(1000);
	expect(sentAfter(fx), 'no completion goes out').toEqual([]);
}

// Attaches file `name` in the composer; `heldUpload` holds its upload.
async function attach(page: Page, name: string) {
	await page.locator('div:has(> form #chat-input) > input[type="file"]').setInputFiles({
		name,
		mimeType: 'text/plain',
		buffer: Buffer.from('queue order attachment\n')
	});
	await expect(page.getByText(name, { exact: true }), 'the file is attached').toBeVisible();
}

test.afterEach(({ page }, testInfo) => sendLog(page, testInfo));

// Queue off: S1, S2 queued before the answer, then the answer names chat C while S1 still generates.
// `beforeAnswer` runs just before the answer is released.
async function namedWithQueue(page: Page, text: string, beforeAnswer = async () => {}) {
	const fx = await stubSend(page);
	await queueOff(page);
	await openNewChat(page);
	await sendText(page, `${text} S1`);
	await expect.poll(() => fx.bodies.length).toBe(1);
	await sendText(page, `${text} S2`);
	await expect(sendNow(page), 'S2 is queued').toBeVisible();
	await beforeAnswer();
	await fx.release(0);
	await expect(page).toHaveURL(/\/c\//);
	return { fx, chat: fx.created[0], combined: `${text} S2\n\n${text} S3` };
}

test('(Q1) with the queue off, a message sent after the chat is named joins the queue', async ({
	page
}) => {
	const { fx, chat, combined } = await namedWithQueue(page, 'q1');
	await sendText(page, 'q1 S3');
	await expect.poll(() => fx.bodies.length, { message: 'one more completion goes out' }).toBe(2);
	soft(prompt(fx.bodies[1]), 'it carries S2 and S3').toBe(combined);
	soft(fx.bodies[1].chat_id, 'with the chat id').toBe(chat);
	await fx.release(1);
	await page.waitForTimeout(1000);
	soft(fx.bodies.map(prompt), 'two completions in all').toEqual(['q1 S1', combined]);
});

test('(Q2) S3 sent before the first send has ended waits for it, then goes out with S2', async ({
	page
}) => {
	let list!: Awaited<ReturnType<typeof hold>>;
	const { fx, chat, combined } = await namedWithQueue(page, 'q2', async () => {
		list = await hold(page, '/api/v1/chats/', 'GET');
	});
	await list.reached;
	await sendText(page, 'q2 S3');
	await page.waitForTimeout(1000);
	expect(fx.bodies.slice(1).map(prompt), 'no completion goes out during the hold').toEqual([]);
	list.release();
	await expect.poll(() => fx.bodies.length, { message: 'one more completion goes out' }).toBe(2);
	soft(prompt(fx.bodies[1]), 'it carries S2 and S3').toBe(combined);
	soft(fx.bodies[1].chat_id, 'with the chat id').toBe(chat);
	await page.waitForTimeout(1000);
	soft(fx.bodies.map(prompt), 'two completions in all').toEqual(['q2 S1', combined]);
});

test('(Q3) the cancel event before the stop answers sends S2 and S3, and the page keeps them', async ({
	page
}) => {
	const cancel = await routeSocket(page);
	const { fx, chat, combined } = await namedWithQueue(page, 'q3');
	const stop = await hold(page, `/api/tasks/chat/${chat}/stop`, 'POST');
	await sendText(page, 'q3 S3');
	await stop.reached;
	cancel({ chat_id: chat, message_id: id(fx.bodies[0]), data: { type: 'chat:tasks:cancel' } });
	await expect
		.poll(() => fx.bodies.length, { message: 'a completion goes out while the stop is held' })
		.toBe(2);
	expect(prompt(fx.bodies[1]), 'it carries S2 and S3').toBe(combined);
	soft(fx.bodies[1].chat_id, 'with the chat id').toBe(chat);
	stop.release();
	await page.waitForTimeout(1000);
	soft(fx.bodies.map(prompt), 'two completions in all').toEqual(['q3 S1', combined]);
	const user = (fx.bodies[1] as Body & { user_message: { id: string } }).user_message.id;
	await soft(page.locator(`#message-${user}`), 'the combined message shows').toBeVisible();
	await soft(page.locator(`#message-${id(fx.bodies[1])}`), 'its reply shows').toBeVisible();
});

// Wait for this reply's failure, even when an earlier request failed too.
async function sendFails(page: Page, fx: Fixture, failure: Failure, index = 0) {
	await fx.release(index, failure);
	await failureLogged(page, failure);
	await expect(page.locator(`#message-${id(fx.bodies[index])}`)).toContainText(
		FAILURE_TEXT[failure]
	);
}

// Queue on: S1 is sent and held, S2 is queued behind it, then S1 fails in the new chat that has no
// id. `beforeS2` runs just before S2 is sent.
async function failedWithQueue(
	page: Page,
	text: string,
	failure: Failure,
	beforeS2 = async () => {}
) {
	const fx = await stubSend(page);
	await openNewChat(page);
	await sendText(page, `${text} S1`);
	await expect.poll(() => fx.bodies.length).toBe(1);
	await beforeS2();
	await sendText(page, `${text} S2`);
	await sendFails(page, fx, failure);
	return fx;
}

// The exit of a failed first send: `regenerate` (the first Regenerate button unless named), "Try
// Again" sends S1 again as a first send, its answer names chat C, and the Stop sends the queued S2
// once with C's id. Returns S2's request.
async function regenerateExit(
	page: Page,
	fx: Fixture,
	text: string,
	regenerate = page.getByRole('button', { name: 'Regenerate' }).first()
) {
	await regenerate.click();
	await page.getByText('Try Again', { exact: true }).click();
	await expect.poll(() => fx.bodies.length, { message: 'Try Again sends S1 again' }).toBe(2);
	soft(fx.bodies[1].chat_id, 'with no chat id').toBeUndefined();
	soft(fx.bodies[1].parent_id, 'and no parent').toBeNull();
	await fx.release(1);
	await expect(page, 'its answer names chat C').toHaveURL(`/c/${fx.created[1]}`);
	await expect(stopButton(page), 'the regenerated reply generates').toBeVisible();
	await stopButton(page).click();
	await expect.poll(() => fx.bodies.length, { message: 'S2 goes out after the Stop' }).toBe(3);
	await page.waitForTimeout(1000);
	soft(fx.bodies.map(prompt), 'S2 goes out once').toEqual([
		`${text} S1`,
		`${text} S1`,
		`${text} S2`
	]);
	soft(fx.bodies[2].chat_id, "with C's id").toBe(fx.created[1]);
	soft(
		fx.bodies.filter((body) => !body.chat_id),
		'only the first sends go without a chat id'
	).toEqual(fx.bodies.slice(0, 2));
	return fx.bodies[2];
}

// "Send now" on S2 sends nothing: the refusal shows and S2 stays queued.
async function refusedNow(page: Page, fx: Fixture) {
	await sendNow(page).click();
	await nothingSent(page, fx);
	await expect(page.getByText(REFUSAL, { exact: true }), 'the refusal shows').toBeVisible();
	await soft(sendNow(page), 'S2 is still queued').toBeVisible();
}

for (const [name, failure] of [
	['Q4', 'reject'],
	['Q5', 'error']
] as [string, Failure][]) {
	test(`(${name}) "Send now" after a failed first send (${failure}) sends nothing`, async ({
		page
	}) => {
		const text = name.toLowerCase();
		const fx = await failedWithQueue(page, text, failure);
		await refusedNow(page, fx);
		await regenerateExit(page, fx, text);
	});
}

test('(Q6) the composer refuses under a failed reply on a fresh load', async ({ page }) => {
	const fx = await stubSend(page);
	const turn = finishedTurn(MODEL);
	const failed = { ...turn.history.messages.a1, error: { content: 'q6 failed' }, content: '' };
	const chat = await createChat(page, MODEL, {}, 'Queue fixture failed', {
		history: { messages: { ...turn.history.messages, a1: failed }, currentId: 'a1' },
		messages: [turn.messages[0], failed]
	});
	await openNewChat(page, `/c/${chat}`);
	await expect(page.locator('#message-a1'), 'the failed reply shows').toContainText('q6 failed');
	await expect(
		page.locator('[data-sonner-toast][data-type="error"]'),
		'no error toast shows before the send'
	).toHaveCount(0);
	await sendText(page, 'q6 S1');
	await expect(page.getByText(REFUSAL, { exact: true }), 'the refusal shows').toBeVisible();
	await page.waitForTimeout(1000);
	expect(fx.bodies.map(prompt), 'no completion goes out').toEqual([]);
});

// S2 waits for its upload behind S1; S1 fails, then the upload ends and its drain finds the queue.
for (const [name, failure] of [
	['Q7', 'reject'],
	['Q8', 'error']
] as [string, Failure][]) {
	test(`(${name}) an upload that ends after a failed first send (${failure}) sends nothing`, async ({
		page
	}) => {
		const text = name.toLowerCase();
		const upload = await heldUpload(page, `${text}.txt`);
		const fx = await failedWithQueue(page, text, failure, () => attach(page, `${text}.txt`));
		upload.release();
		await expect
			.poll(() => upload.status.length, { message: "the upload's status is read" })
			.toBeGreaterThan(0);
		await nothingSent(page, fx);
		await expect(sendNow(page), 'S2 is still queued').toBeVisible();
		const s2 = await regenerateExit(page, fx, text);
		soft(files(s2), 'S2 carries the uploaded file').toEqual([FILE_ID]);
	});
}

// A new chat without messages: S1 waits for its own upload, then goes out as the first send, or in
// the chat that `name` named while S1 waited.
async function firstBehindUpload(
	page: Page,
	text: string,
	name = async (): Promise<string | undefined> => undefined
) {
	const upload = await heldUpload(page, `${text}.txt`);
	const fx = await stubSend(page);
	await openNewChat(page);
	await attach(page, `${text}.txt`);
	await sendText(page, `${text} S1`);
	await page.waitForTimeout(1000);
	expect(fx.bodies.map(prompt), 'no completion goes out during the upload').toEqual([]);
	const chat = await name();
	upload.release();
	await expect.poll(() => fx.bodies.length, { message: 'S1 goes out' }).toBe(1);
	soft(fx.bodies[0].chat_id, "S1 has the named chat's id, or none").toBe(chat);
	soft(fx.bodies[0].parent_id === null, 'S1 is a root message only without a name').toBe(!chat);
	soft(files(fx.bodies[0]), 'S1 carries the uploaded file').toEqual([FILE_ID]);
	return fx;
}

// Generate Message Pair (its button is hidden; the shortcut clicks it) saves and names the chat.
async function generatedPair(page: Page) {
	await page.locator('#generate-message-pair-button').evaluate((el) => (el as HTMLElement).click());
	await expect(page, 'the message pair names the chat').toHaveURL(/\/c\/[^/]+$/);
	return new URL(page.url()).pathname.slice('/c/'.length);
}

for (const [name, title, naming] of [
	['Q9', 'goes out when the upload ends', undefined],
	['Q12', 'follows a message pair into the chat it names', generatedPair]
] as const) {
	test(`(${name}) a first message queued behind its upload ${title}`, async ({ page }) => {
		const text = name.toLowerCase();
		const fx = await firstBehindUpload(page, text, naming && (() => naming(page)));
		await page.waitForTimeout(1000);
		soft(fx.bodies.map(prompt), 'S1 goes out once').toEqual([`${text} S1`]);
	});
}

test('(Q10) Escape after a failed first send sends nothing', async ({ page }) => {
	const fx = await failedWithQueue(page, 'q10', 'reject');
	await page.locator('#chat-input').press('Escape');
	await nothingSent(page, fx);
	await expect(sendNow(page), 'S2 is still queued').toBeVisible();
});

test('(Q11) a failed first send from the queue does not send the next queued message', async ({
	page
}) => {
	const fx = await firstBehindUpload(page, 'q11');
	await sendText(page, 'q11 S2');
	await expect(sendNow(page), 'S2 is queued').toBeVisible();
	await sendFails(page, fx, 'reject');
	await nothingSent(page, fx);
	await expect(sendNow(page), 'S2 is still queued').toBeVisible();
});

// A message queued while a new chat's first send to two models is in flight; that send's request
// fails as a whole (#1258). Each reply is checked by its own element: the failure also shows in a
// toast. The current column, whose Regenerate the exit clicks, is the last after an error answer
// and the first after a rejection.
for (const [name, failure] of [
	['Q13', 'error'],
	['Q14', 'reject']
] as [string, Failure][]) {
	test(`(${name}) a failed request to two models (${failure}) ends both replies`, async ({
		page
	}) => {
		const text = name.toLowerCase();
		const models = ['fixture-a', 'fixture-b'];
		const fx = await stubSend(
			page,
			models.map((id) => ({ id, name: id }))
		);
		await openNewChat(page, `/?models=${models.join(',')}`);
		await sendText(page, `${text} S1`);
		await expect.poll(() => fx.bodies.length, { message: 'one request for both models' }).toBe(1);
		await sendText(page, `${text} S2`);
		await expect(sendNow(page), 'S2 is queued').toBeVisible();
		await fx.release(0, failure);
		await failureLogged(page, failure);
		const replies = (fx.bodies[0] as Body & { message_ids: { message_id: string }[] }).message_ids;
		for (const { message_id } of replies)
			await expect(
				page.locator(`#message-${message_id}`),
				'both replies show the failure'
			).toContainText(FAILURE_TEXT[failure]);
		await expect(stopButton(page), 'no reply is pending').toBeHidden();
		await refusedNow(page, fx);
		await expect(
			page.locator('[data-sonner-toast][data-type="error"]'),
			'the error toasts are gone'
		).toHaveCount(0, {
			timeout: 10000
		});
		await sendText(page, `${text} S3`);
		await expect(page.getByText(REFUSAL, { exact: true }), 'the composer refuses').toHaveCount(1);
		await nothingSent(page, fx);
		await soft(sendNow(page), 'only S2 is queued').toHaveCount(1);
		const input = page.locator('#chat-input');
		await soft(input, "S3's text stays").toHaveText(`${text} S3`);
		// Cleared by the editor's own keys: `fill('')` can select the text and lose its Delete.
		await input.press('ControlOrMeta+a');
		await input.press('Backspace');
		await expect(input, 'the composer is clear, so Stop can show').toHaveText('');
		const current = replies[failure === 'error' ? replies.length - 1 : 0].message_id;
		const regenerate = page
			.locator(`#message-${current}`)
			.getByRole('button', { name: 'Regenerate' });
		await regenerateExit(page, fx, text, regenerate.first());
	});
}

test('(E10) mobile New Chat in place receives buffered and live events after adoption', async ({
	page
}) => {
	await page.setViewportSize({ width: 390, height: 844 });
	const emit = await routeSocket(page);
	const fx = await stubSend(page);
	const x = await createChat(page, MODEL, {}, 'Mobile X');
	const headers = { Authorization: `Bearer ${await token(page)}` };
	try {
		await openNewChat(page, `/c/${x}`);
		await page.locator('nav button[aria-label="New Chat"]').click();
		await expect(page).toHaveURL('/');
		await sendText(page, 'mobile first');
		await expect.poll(() => fx.created.length).toBe(1);
		const y = fx.created[0];
		const message_id = id(fx.bodies[0]);
		const send = (type: string, data: unknown) =>
			emit({ chat_id: y, message_id, data: { type, data } });
		// The layout refreshes the list for the not-yet-adopted title, after the delta arrived.
		const list = page.waitForResponse((res) => new URL(res.url()).pathname === '/api/v1/chats/');
		send('chat:message:delta', { content: 'buffered' });
		send('chat:title', 'Mobile Y');
		await list;
		await fx.release(0);
		await expect(page).toHaveURL(`/c/${y}`);
		const reply = page.locator('#message-' + message_id);
		await expect(reply).toContainText('buffered');
		await expect(page).toHaveTitle(/^Mobile Y /);
		send('chat:message:delta', { content: ' live' });
		send('chat:completion', { done: true });
		await expect(reply).toContainText('buffered live');
		await expect(reply.locator('button[aria-label="Regenerate"]')).toBeVisible();
		send('chat:reload', {});
		await expect(page).toHaveTitle(/^Stop fixture /); // The saved Y row created by stubSend.
	} finally {
		await page.close();
		for (const chat of [x, ...fx.created])
			expect
				.soft((await page.request.delete('/api/v1/chats/' + chat, { headers })).ok())
				.toBe(true);
	}
});

// A saved chat already has an id. Its first stop cannot cover tasks the server
// registers afterwards, so the stop following the delayed answer must finish too.
async function pendingTurn(page: Page, kind: string, off: boolean) {
	const fx = await stubSend(page);
	if (off) await queueOff(page);
	const a = await createChat(page, MODEL, {}, 'Delayed A');
	const b = await createChat(page, MODEL, {}, 'Delayed B');
	await openNewChat(page, '/c/' + a);
	if (kind === 'continue') await page.locator('#continue-response-button').click();
	else if (kind === 'regenerate') {
		await page.getByLabel('Regenerate', { exact: true }).click();
		await page.getByRole('button', { name: 'Try Again' }).click();
	} else await sendText(page, 'ordinary');
	await expect.poll(() => fx.bodies.length).toBe(1);
	expect(fx.bodies[0].chat_id).toBe(a);
	if (kind === 'continue') expect(fx.bodies[0]).toMatchObject({ assistant_message_id: 'a1' });
	const path = '/api/tasks/chat/' + a + '/stop';
	return { fx, a, b, path };
}

async function interrupt(page: Page, off: boolean, path: string) {
	const stopped = page.waitForResponse((r) => new URL(r.url()).pathname === path);
	await sendText(page, 'priority message');
	if (!off) await sendNow(page).last().click();
	expect((await stopped).status()).toBe(200);
}

for (const kind of ['continue', 'ordinary', 'regenerate']) {
	for (const off of [false, true]) {
		test(
			'delayed saved ' +
				kind +
				' waits for its last stop before ' +
				(off ? 'queue-off send' : 'Send now'),
			async ({ page }) => {
				const { fx, a, path } = await pendingTurn(page, kind, off);
				await interrupt(page, off, path);
				const last = await hold(page, path, 'POST');
				await fx.release(0);
				await last.reached;
				try {
					expect(
						fx.bodies.slice(1).map(prompt),
						'no second POST while the old stop is pending'
					).toEqual([]);
				} finally {
					last.release();
				}
				await expect
					.poll(() => sentAfter(fx))
					.toEqual([{ prompt: 'priority message', chat_id: a, parent: "S1's reply" }]);
				await fx.release(1);
				await expect(stopButton(page)).toBeVisible();
				expect(fx.log.map((e) => e.kind)).toEqual([
					'completion',
					'stop-chat',
					'answer',
					'stop-chat',
					'completion',
					'answer'
				]);
				expect(fx.log.filter((e) => e.kind === 'stop-chat').map((e) => e.status)).toEqual([
					200, 200
				]);
			}
		);
	}
}

test('delayed saved Send now sends only the chosen attachment and leaves the earlier item queued', async ({
	page
}) => {
	const { fx, a, path } = await pendingTurn(page, 'continue', false);
	await sendText(page, 'older message');
	const upload = await heldUpload(page, 'chosen.txt');
	await attach(page, 'chosen.txt');
	upload.release();
	await expect.poll(() => upload.status.length).toBeGreaterThan(0);
	await interrupt(page, false, path);
	const last = page.waitForResponse((r) => new URL(r.url()).pathname === path);
	await fx.release(0);
	expect((await last).status()).toBe(200);
	await expect.poll(() => fx.bodies.slice(1).map(prompt)).toEqual(['priority message']);
	expect(fx.log.map((e) => e.kind)).toEqual([
		'completion',
		'stop-chat',
		'answer',
		'stop-chat',
		'completion'
	]);
	expect(files(fx.bodies[1])).toEqual([FILE_ID]);
	expect(fx.bodies[1].chat_id).toBe(a);
	await fx.release(1);
	await expect(sendNow(page)).toHaveCount(1);
	await stopButton(page).click();
	await expect
		.poll(() => fx.bodies.slice(1).map(prompt))
		.toEqual(['priority message', 'older message']);
	// Top-level files include the conversation's attachments. Only the
	// selected user message should carry its own copy.
	expect(fx.bodies[1]).toMatchObject({ user_message: { files: [{ id: FILE_ID }] } });
	expect(files(fx.bodies[2])).toEqual([FILE_ID]);
	expect(fx.bodies[2]).not.toHaveProperty('user_message.files');
});

test('delayed saved direct send stays queued under a failed empty reply', async ({ page }) => {
	const { fx, path } = await pendingTurn(page, 'ordinary', false);
	await interrupt(page, false, path);
	await sendFails(page, fx, 'error');
	await expect(sendNow(page)).toBeVisible({ timeout: 3000 });
	expect(fx.bodies.slice(1).map(prompt)).toEqual([]);
});

test('delayed saved queue-off sends coalesce in order despite an early cancel event', async ({
	page
}) => {
	const cancel = await routeSocket(page);
	const { fx, a, path } = await pendingTurn(page, 'continue', true);
	await interrupt(page, true, path);
	cancel({ chat_id: a, message_id: 'a1', data: { type: 'chat:tasks:cancel' } });
	await sendText(page, 'later prompt');
	const last = page.waitForResponse((r) => new URL(r.url()).pathname === path);
	await fx.release(0);
	expect((await last).status()).toBe(200);
	await expect
		.poll(() => fx.bodies.slice(1).map(prompt), { timeout: 3500 })
		.toEqual(['priority message\n\nlater prompt']);
	expect(fx.log.map((e) => e.kind)).toEqual([
		'completion',
		'stop-chat',
		'answer',
		'stop-chat',
		'completion'
	]);
});

test('delayed saved direct send waits for a successful retry of a rejected final stop', async ({
	page
}) => {
	const { fx, path } = await pendingTurn(page, 'continue', false);
	await interrupt(page, false, path);
	await page.route(
		(url) => url.pathname === path,
		(route) => route.fulfill({ json: { status: false, message: 'Stop refused' } }),
		{ times: 1 }
	);
	await fx.release(0);
	await expect(page.getByText('Stop refused', { exact: true })).toBeVisible({ timeout: 3000 });
	expect(fx.bodies.slice(1).map(prompt)).toEqual([]);
	await expect(sendNow(page)).toHaveCount(1);
	await sendNow(page).click();
	await expect.poll(() => fx.bodies.slice(1).map(prompt)).toEqual(['priority message']);
	expect(fx.log.map((e) => e.kind)).toEqual([
		'completion',
		'stop-chat',
		'answer',
		'stop-chat',
		'stop-chat',
		'completion'
	]);
});

test('answered stop accepts cancellation during the first chat-list refresh', async ({ page }) => {
	const cancel = await routeSocket(page);
	let list!: Awaited<ReturnType<typeof hold>>;
	const { fx, chat, combined } = await namedWithQueue(page, 'adopting', async () => {
		list = await hold(page, '/api/v1/chats/', 'GET');
	});
	await list.reached;
	const stop = await hold(page, '/api/tasks/chat/' + chat + '/stop', 'POST');
	await sendText(page, 'adopting S3');
	await stop.reached;
	const refreshed = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/v1/chats/');
	list.release();
	await (await refreshed).finished();
	cancel({ chat_id: chat, message_id: id(fx.bodies[0]), data: { type: 'chat:tasks:cancel' } });
	try {
		await expect.poll(() => fx.bodies.slice(1).map(prompt), { timeout: 3500 }).toEqual([combined]);
	} finally {
		stop.release();
	}
	await fx.release(1);
	await expect(stopButton(page)).toBeVisible();
	expect(fx.log.map((e) => e.kind)).toEqual([
		'completion',
		'answer',
		'stop-chat',
		'completion',
		'answer'
	]);
});

for (const kind of ['ordinary', 'continue', 'regenerate']) {
	for (const off of [false, true]) {
		test(
			'answered stop blocks natural completion for ' +
				kind +
				' with ' +
				(off ? 'queue off' : 'Send now'),
			async ({ page }) => {
				const emit = await routeSocket(page);
				const { fx, a, path } = await pendingTurn(page, kind, off);
				await fx.release(0);
				const stop = await hold(page, path, 'POST');
				await sendText(page, 'after natural finish');
				if (!off) await sendNow(page).click();
				await stop.reached;
				if (!off) await sendNow(page).click();
				const refreshed = page.waitForResponse(
					(r) => new URL(r.url()).pathname === '/api/v1/chats/'
				);
				emit({
					chat_id: a,
					message_id: id(fx.bodies[0]),
					data: { type: 'chat:completion', data: { done: true, content: 'Natural finish' } }
				});
				await (await refreshed).finished();
				await expect(page.locator('#message-' + id(fx.bodies[0]))).toContainText('Natural finish');
				try {
					expect(fx.bodies.slice(1).map(prompt)).toEqual([]);
					await expect(sendNow(page)).toHaveCount(1);
				} finally {
					stop.release();
				}
				await expect.poll(() => fx.bodies.slice(1).map(prompt)).toEqual(['after natural finish']);
				expect(fx.log.filter((e) => e.kind === 'stop-chat')).toEqual([
					{ kind: 'stop-chat', id: a, status: 200 }
				]);
				await fx.release(1);
				await expect(stopButton(page)).toBeVisible();
				expect(fx.bodies[1].chat_id).toBe(a);
			}
		);
	}
}

test('answered stop retry changes priority without transferring the earlier attachment', async ({
	page
}) => {
	const { fx, path } = await pendingTurn(page, 'ordinary', false);
	await fx.release(0);
	const upload = await heldUpload(page, 'earlier.txt');
	await attach(page, 'earlier.txt');
	upload.release();
	await expect.poll(() => upload.status.length).toBeGreaterThan(0);
	for (const text of ['earlier', 'chosen', 'last']) await sendText(page, text);
	await page.route(
		(u) => u.pathname === path,
		(route) => route.fulfill({ json: { status: false, message: 'Retry this stop' } }),
		{ times: 1 }
	);
	await sendNow(page).first().click();
	await expect(page.getByText('Retry this stop', { exact: true })).toBeVisible();
	expect(fx.bodies.slice(1).map(prompt)).toEqual([]);
	await sendNow(page).nth(1).click();
	await expect.poll(() => fx.bodies.length).toBe(2);
	expect(prompt(fx.bodies[1])).toBe('chosen');
	expect(fx.bodies[1]).not.toHaveProperty('user_message.files');
	expect(files(fx.bodies[1])).toBeUndefined();
	await fx.release(1);
	await stopButton(page).click();
	await expect.poll(() => fx.bodies.slice(1).map(prompt)).toEqual(['chosen', 'earlier\n\nlast']);
	expect(files(fx.bodies[2])).toEqual([FILE_ID]);
});

for (const priorClick of [false, true]) {
	test(
		'answered stop explicit Send now under a saved failed reply, prior click ' + priorClick,
		async ({ page }) => {
			const { fx, a, path } = await pendingTurn(page, 'ordinary', false);
			if (priorClick) await interrupt(page, false, path);
			else await sendText(page, 'priority message');
			await sendFails(page, fx, 'error');
			await expect(sendNow(page)).toHaveCount(1);
			expect(fx.bodies.slice(1).map(prompt)).toEqual([]);
			await sendNow(page).click();
			await expect
				.poll(() => fx.bodies.slice(1).map(prompt), { timeout: 3500 })
				.toEqual(['priority message']);
			expect(fx.bodies[1].chat_id).toBe(a);
			await fx.release(1);
			await expect(sendNow(page)).toBeHidden();
		}
	);
}

for (const mode of ['reject', 'error', 'retry', 'upload'] as const) {
	test('failed saved Send now keeps the unchosen attachment queued: ' + mode, async ({ page }) => {
		const { fx, a } = await pendingTurn(page, 'ordinary', false);
		if (mode !== 'retry') await fx.release(0);
		const upload = await heldUpload(page, 'retained.txt');
		await attach(page, 'retained.txt');
		const finishUpload = async () => {
			upload.release();
			await expect.poll(() => upload.status.length).toBeGreaterThan(0);
		};
		if (mode !== 'upload') await finishUpload();
		await sendText(page, 'retained');
		await sendText(page, 'chosen');
		if (mode === 'upload')
			await expect(page.getByRole('button', { name: 'Waiting for upload' })).toBeDisabled();
		await expect(sendNow(page)).toHaveCount(mode === 'upload' ? 1 : 2);
		if (mode === 'retry') await sendFails(page, fx, 'reject');
		await sendNow(page).last().click();
		await expect.poll(() => fx.bodies.slice(1).map(prompt)).toEqual(['chosen']);
		expect(fx.bodies[1]).not.toHaveProperty('user_message.files');
		expect(files(fx.bodies[1])).toBeUndefined();
		await sendFails(page, fx, mode === 'reject' ? 'reject' : 'error', 1);
		if (mode === 'upload') await finishUpload();
		expect(fx.bodies.slice(1).map((body) => [prompt(body), files(body)])).toEqual([
			['chosen', undefined]
		]);
		await expect(sendNow(page)).toHaveCount(1);
		await expect(sendNow(page)).toBeEnabled();
		await expect(page.getByText('retained.txt', { exact: true })).toBeVisible();
		expect(fx.bodies.slice(1).map(prompt)).toEqual(['chosen']);
		await sendNow(page).click();
		await expect.poll(() => fx.bodies.slice(1).map(prompt)).toEqual(['chosen', 'retained']);
		expect(fx.bodies[2]).toMatchObject({ chat_id: a, user_message: { files: [{ id: FILE_ID }] } });
		expect(files(fx.bodies[2])).toEqual([FILE_ID]);
		await fx.release(2);
		await expect(stopButton(page)).toBeVisible();
		await expect(sendNow(page)).toBeHidden();
		expect(fx.bodies).toHaveLength(3);
	});
}
