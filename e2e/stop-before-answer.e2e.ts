import { expect, type Page } from '@playwright/test';
import * as fs from 'node:fs';
import {
	carrying,
	createChat,
	FAILURE_TEXT,
	fixtures,
	hold,
	MODEL,
	openNewChat,
	prompt,
	queueOff,
	sendAndStop,
	sendText,
	stopButton,
	stubSend,
	uiSettings,
	type Body,
	type Entry,
	type Failure,
	type Fixture,
	type PageError
} from './chat-send-fixtures';
import { finishOnboarding, test } from './ocu-auth';

// Stop pressed before the completion request answers (openspec webui-stop-before-answer, #1229).
// The send fixture (chat-send-fixtures.ts stubSend) stubs the models list and the completion
// boundary and holds the completion answer until the case releases it.

// Same seeded owner defaults as smoke.e2e.ts; owner-sign-in.ts signs in once per run.
process.env.SEED_EMAIL ??= 'admin@harness.local';
process.env.SEED_PASSWORD ??= 'harness-admin-pw';

const soft = expect.configure({ soft: true });

test.beforeEach(async ({ page }) => {
	await stubSend(page);
});

test.afterEach(async ({ page }, testInfo) => {
	const fx = fixtures.get(page)!;
	// What crossed the network, kept next to the trace for the diagnosis.
	const path = testInfo.outputPath('send-log.json');
	fs.writeFileSync(path, JSON.stringify({ log: fx.log, created: fx.created, errors: fx.errors }));
	await testInfo.attach('send-log', { path, contentType: 'application/json' });
	expect(fx.errors, 'console and page errors').toEqual([]);
});

// Stops by chat id requested after the answer to request `index`.
function stopsAfterAnswer(fx: Fixture, index = 0) {
	const mark = fx.log.findIndex((entry) => entry.kind === 'answer' && entry.index === index);
	return mark < 0 ? [] : stopIds(fx.log.slice(mark), 'stop-chat');
}

const stopIds = (log: Entry[], kind: 'stop-chat' | 'stop-task') =>
	log.flatMap((entry) => (entry.kind === kind ? [entry.id] : []));

test('(A) Stop before the answer in a new saved chat ends the turn', async ({ page }) => {
	const fx = fixtures.get(page)!;
	await openNewChat(page);
	await sendAndStop(page, 'a first');
	await soft(stopButton(page), 'Stop is hidden at once').toBeHidden({ timeout: 3000 });
	await fx.release(0);
	await soft(page, 'the new chat is adopted').toHaveURL(`/c/${fx.created[0]}`);
	await page.waitForTimeout(1000);
	soft(await stopButton(page).isVisible(), 'Stop is still hidden 1 s after the answer').toBe(false);
	await soft
		.poll(() => stopIds(fx.log, 'stop-chat'), {
			message: 'exactly one stop by chat id, for the adopted chat',
			timeout: 3000
		})
		.toEqual([fx.created[0]]);
	soft(stopIds(fx.log, 'stop-task'), 'no POST /api/tasks/stop/*').toEqual([]);
});

test('(A2) a message queued before an early Stop follows into the adopted chat', async ({
	page
}) => {
	const fx = fixtures.get(page)!;
	await openNewChat(page);
	await sendText(page, 'a2 first');
	await expect.poll(() => fx.bodies.length).toBe(1);
	await sendText(page, 'a2 queued');
	await stopButton(page).click();
	await soft(stopButton(page), 'Stop is hidden at once').toBeHidden({ timeout: 3000 });
	await page.waitForTimeout(1000);
	soft(carrying(fx.bodies, 'a2 queued'), 'S2 is not sent before the answer').toEqual([]);
	await fx.release(0);
	await soft(page, 'the new chat is adopted').toHaveURL(`/c/${fx.created[0]}`);
	await soft
		.poll(() => carrying(fx.bodies, 'a2 queued').length, {
			message: 'S2 is sent after adoption',
			timeout: 5000
		})
		.toBe(1);
	soft(carrying(fx.bodies, 'a2 queued')[0]?.chat_id, 'S2 carries the adopted chat id').toBe(
		fx.created[0]
	);
	soft(
		fx.bodies.slice(1).filter((body) => !body.chat_id),
		'no request after S1 goes without a chat id'
	).toEqual([]);
	soft(fx.created, 'createChat runs exactly once (secondary)').toHaveLength(1);
});

test('(A5) a message sent after an early Stop follows into the adopted chat', async ({ page }) => {
	const fx = fixtures.get(page)!;
	await openNewChat(page);
	await sendAndStop(page, 'a5 first');
	await sendText(page, 'a5 after stop');
	await page.waitForTimeout(1000);
	soft(carrying(fx.bodies, 'a5 after stop'), 'S2 is not sent before the answer').toEqual([]);
	await fx.release(0);
	await soft(page, 'the new chat is adopted').toHaveURL(`/c/${fx.created[0]}`);
	await soft
		.poll(() => carrying(fx.bodies, 'a5 after stop').length, {
			message: 'S2 is sent after adoption',
			timeout: 5000
		})
		.toBe(1);
	soft(carrying(fx.bodies, 'a5 after stop')[0]?.chat_id, 'S2 carries the adopted chat id').toBe(
		fx.created[0]
	);
	soft(
		fx.bodies.slice(1).filter((body) => !body.chat_id),
		'no request after S1 goes without a chat id'
	).toEqual([]);
	soft(fx.created, 'createChat runs exactly once (secondary)').toHaveLength(1);
});

test('(A3) an early Stop survives New Chat in place', async ({ page }) => {
	const fx = fixtures.get(page)!;
	await openNewChat(page);
	await sendAndStop(page, 'a3 first');
	await soft(stopButton(page), 'Stop is hidden at once').toBeHidden({ timeout: 3000 });
	await page.locator('a[href="/"][aria-label="New Chat"]:visible').first().click();
	await expect(page.getByText('a3 first', { exact: true })).toBeHidden();
	await fx.release(0);
	await soft
		.poll(() => stopsAfterAnswer(fx), {
			message: 'a stop by chat id is requested for the answered chat',
			timeout: 3000
		})
		.toEqual([fx.created[0]]);
	await page.waitForTimeout(1000);
	soft(page.url(), 'the retired send is not adopted').not.toMatch(/\/c\//);
	soft(await stopButton(page).isVisible(), 'the new chat shows no Stop after the answer').toBe(
		false
	);
	soft(stopIds(fx.log, 'stop-task'), 'no POST /api/tasks/stop/*').toEqual([]);
});

test('(A4) Stop during the setup wait is kept until the answer', async ({ page }) => {
	const fx = fixtures.get(page)!;
	// A fresh load holds its setup at the first list setDefaults awaits (as reasoning-effort freshLoadHeld).
	const functions = await hold(page, '/api/v1/functions/', 'GET');
	await page.goto(`/?models=${MODEL}`);
	await functions.reached;
	await finishOnboarding(page);
	await sendText(page, 'a4 first');
	await expect(page.getByText('a4 first', { exact: true })).toBeVisible();
	expect(fx.bodies, 'the send waits for the setup').toEqual([]);
	await stopButton(page).click();
	await soft(stopButton(page), 'Stop is hidden at once').toBeHidden({ timeout: 3000 });
	functions.release();
	await expect
		.poll(() => carrying(fx.bodies, 'a4 first').length, {
			message: 'the completion request is still made (#1219)',
			timeout: 15_000
		})
		.toBe(1);
	await fx.release(0);
	await soft(page, 'the new chat is adopted').toHaveURL(`/c/${fx.created[0]}`);
	await soft
		.poll(() => stopsAfterAnswer(fx), {
			message: 'a stop by chat id is requested for the adopted chat after the answer',
			timeout: 3000
		})
		.toEqual([fx.created[0]]);
	soft(stopIds(fx.log, 'stop-task'), 'no POST /api/tasks/stop/*').toEqual([]);
});

async function temporaryCase(page: Page, text: string) {
	const fx = fixtures.get(page)!;
	await openNewChat(page, `/?temporary-chat=true&models=${MODEL}`);
	await sendAndStop(page, text);
	const temporaryId = fx.bodies[0].chat_id;
	expect(temporaryId, 'the request carries a temporary id').toMatch(/^temporary:/);
	await soft(stopButton(page), 'Stop is hidden at once').toBeHidden({ timeout: 3000 });
	await fx.release(0);
	await page.waitForTimeout(1000);
	soft(await stopButton(page).isVisible(), 'Stop stays hidden after the answer').toBe(false);
	await soft
		.poll(() => stopsAfterAnswer(fx), {
			message: 'a stop by chat id is requested for the temporary id after the answer',
			timeout: 3000
		})
		.toContain(temporaryId);
	soft(stopIds(fx.log, 'stop-task'), 'no POST /api/tasks/stop/*').toEqual([]);
	soft(page.url(), 'a temporary chat is not saved').not.toMatch(/\/c\//);
}

test('(B) Stop before an answer with a task id in a temporary chat ends the turn', async ({
	page
}) => {
	await temporaryCase(page, 'b first');
});

test('(B2) Stop before an answer without task ids in a temporary chat ends the turn', async ({
	page
}) => {
	// Case (e)'s stub answered `{ chat_id }` only.
	fixtures.get(page)!.withTaskId = false;
	await temporaryCase(page, 'b2 first');
});

// Presses a done-gated reply action while an early-stopped first send is unanswered, then releases
// every held answer. The action must wait for the answer: it would go out as a second first send.
async function heldReplyAction(page: Page, text: string, act: () => Promise<void>) {
	const fx = fixtures.get(page)!;
	await openNewChat(page);
	await sendAndStop(page, text);
	await expect(stopButton(page), 'Stop is hidden at once').toBeHidden({ timeout: 3000 });
	await act();
	await page.waitForTimeout(1000);
	soft(fx.bodies.slice(1), 'no completion goes out before the answer').toEqual([]);
	for (let index = 0; index < fx.bodies.length; index++) await fx.release(index);
	await soft(page, 'the new chat is adopted').toHaveURL(`/c/${fx.created[0]}`);
	soft(
		fx.bodies.slice(1).filter((body) => !body.chat_id),
		'no request after S1 goes without a chat id'
	).toEqual([]);
	soft(fx.created, 'exactly one chat row is created').toHaveLength(1);
	await page.waitForTimeout(1000);
	soft(await stopButton(page).isVisible(), 'the reply ends done').toBe(false);
}

test('(A6) Regenerate after an early Stop waits for the answer', async ({ page }) => {
	await heldReplyAction(page, 'a6 first', async () => {
		await page.getByLabel('Regenerate', { exact: true }).click();
		await page.getByRole('button', { name: 'Try Again' }).click();
	});
});

test('(A7) Continue after an early Stop waits for the answer', async ({ page }) => {
	await heldReplyAction(page, 'a7 first', () =>
		page.getByRole('button', { name: 'Continue Response', exact: true }).click()
	);
});

test('(A8) a queued send stopped before its answer moves the queue on', async ({ page }) => {
	const fx = fixtures.get(page)!;
	await openNewChat(page);
	await sendText(page, 'a8 first');
	await expect.poll(() => fx.bodies.length).toBe(1);
	await sendText(page, 'a8 queued');
	await fx.release(0);
	await expect(page).toHaveURL(`/c/${fx.created[0]}`);
	// The stub emits no socket events, so S0 generates until Stop, and the Stop dispatches S1 from
	// the queue; processNextInQueue holds the chat until S1's answer.
	await stopButton(page).click();
	await expect.poll(() => carrying(fx.bodies, 'a8 queued').length).toBe(1);
	await stopButton(page).click();
	await expect(stopButton(page), 'Stop is hidden at once').toBeHidden({ timeout: 3000 });
	await sendText(page, 'a8 after stop');
	await page.waitForTimeout(1000);
	soft(carrying(fx.bodies, 'a8 after stop'), 'S2 is not sent before the answer').toEqual([]);
	await fx.release(1);
	await soft
		.poll(() => carrying(fx.bodies, 'a8 after stop').length, {
			message: 'S2 is sent after the answer',
			timeout: 5000
		})
		.toBe(1);
	soft(carrying(fx.bodies, 'a8 after stop')[0]?.chat_id, 'S2 carries the chat id').toBe(
		fx.created[0]
	);
});

test('(A9) a reply edit after an early Stop is not saved without a chat id', async ({ page }) => {
	const fx = fixtures.get(page)!;
	const updates: string[] = [];
	page.on('request', (request) => {
		const { pathname } = new URL(request.url());
		if (request.method() === 'POST' && pathname.startsWith('/api/v1/chats/'))
			updates.push(pathname);
	});
	await openNewChat(page);
	await sendAndStop(page, 'a9 first');
	await expect(stopButton(page), 'Stop is hidden at once').toBeHidden({ timeout: 3000 });
	await page.getByLabel('Edit', { exact: true }).last().click(); // the reply's, after the user message's
	await page.locator('#confirm-edit-message-button').click();
	await page.waitForTimeout(1000);
	soft(updates, 'no chat update goes out without a chat id').not.toContain('/api/v1/chats/');
	await fx.release(0);
	await soft(page, 'the new chat is adopted').toHaveURL(`/c/${fx.created[0]}`);
	soft(fx.created, 'exactly one chat row is created').toHaveLength(1);
});

// "Send now" and the no-queue send before and after a new chat's first answer (#1236).

const sendNow = (page: Page) => page.getByRole('button', { name: 'Send now', exact: true });

// S1's completion is held; S2 must not go out before the answer names the chat, then goes out once
// with that id. The stub emits no socket events, so S1 generates until Stop, and the Stop sends S2
// from the adopted chat's queue (as A8).
async function sendBeforeAdoption(page: Page, text: string, sendSecond: () => Promise<void>) {
	const fx = fixtures.get(page)!;
	const second = `${text} second`;
	await openNewChat(page);
	await sendText(page, `${text} first`);
	await expect.poll(() => fx.bodies.length).toBe(1);
	await sendSecond();
	await page.waitForTimeout(1000);
	expect(
		carrying(fx.bodies, second).map((body) => body.chat_id ?? null),
		'no completion carrying S2 goes out while S1 is held'
	).toEqual([]);
	await soft(sendNow(page), 'S2 waits in the queue').toBeVisible();
	await fx.release(0);
	await expect(page).toHaveURL(`/c/${fx.created[0]}`);
	await stopButton(page).click();
	await expect.poll(() => carrying(fx.bodies, second).length).toBe(1);
	await page.waitForTimeout(1000);
	soft(carrying(fx.bodies, second), 'exactly one S2 completion').toHaveLength(1);
	soft(carrying(fx.bodies, second)[0]?.chat_id, 'S2 carries the adopted chat id').toBe(
		fx.created[0]
	);
	soft(
		fx.bodies.slice(1).filter((body) => !body.chat_id),
		'no request after S1 goes without a chat id'
	).toEqual([]);
	soft(fx.created, 'exactly one chat row is created').toHaveLength(1);
}

test('(C1) "send now" before the first answer waits for the chat id', async ({ page }) => {
	await sendBeforeAdoption(page, 'c1', async () => {
		await sendText(page, 'c1 second');
		await sendNow(page).click();
	});
});

test('(C2) with the queue off, a send before the first answer waits for the chat id', async ({
	page
}) => {
	const writes = await queueOff(page);
	await sendBeforeAdoption(page, 'c2', () => sendText(page, 'c2 second'));
	soft(writes, 'the shared settings are not written').toEqual([]);
});

// After the answer names the chat, with S1 still generating: a stop by chat id, then S2 at once with
// the chat id, as before #1236.
async function sendAfterAdoption(page: Page, text: string, sendSecond: () => Promise<void>) {
	const fx = fixtures.get(page)!;
	const second = `${text} second`;
	await openNewChat(page);
	await sendText(page, `${text} first`);
	await expect.poll(() => fx.bodies.length).toBe(1);
	await fx.release(0);
	await expect(page).toHaveURL(`/c/${fx.created[0]}`);
	await expect(stopButton(page), 'S1 is still generating').toBeVisible();
	await sendSecond();
	await expect
		.poll(() => carrying(fx.bodies, second).length, {
			message: 'S2 goes out at once',
			timeout: 3000
		})
		.toBe(1);
	const index = fx.bodies.indexOf(carrying(fx.bodies, second)[0]);
	const order = fx.log.flatMap((entry) =>
		entry.kind === 'stop-chat' && entry.id === fx.created[0]
			? ['stop']
			: entry.kind === 'completion' && entry.index === index
				? ['S2']
				: []
	);
	soft(order, 'a stop by chat id, then S2').toEqual(['stop', 'S2']);
	soft(fx.bodies[index]?.chat_id, 'S2 carries the chat id').toBe(fx.created[0]);
}

test('(C3) "send now" after adoption stops the reply and sends at once', async ({ page }) => {
	await sendAfterAdoption(page, 'c3', async () => {
		await sendText(page, 'c3 second');
		await sendNow(page).click();
	});
});

test('(C3b) with the queue off, a send after adoption stops the reply and sends at once', async ({
	page
}) => {
	const writes = await queueOff(page);
	await sendAfterAdoption(page, 'c3b', () => sendText(page, 'c3b second'));
	soft(writes, 'the shared settings are not written').toEqual([]);
});

// A send in a chat that has its id, or a new chat's first send, still unanswered: Edit then Send on
// a user message and a follow-up click wait for the answer (#1239).

type Messages = Record<string, Record<string, unknown>>;

// Opens a saved chat with one finished turn (u1/a1) at /c/<id>. `patch` edits the messages the
// chat GET returns.
async function openSavedChat(page: Page, patch?: (messages: Messages) => void) {
	const id = await createChat(page, MODEL, {}, 'Stop fixture saved');
	await page.route(
		(url) => url.pathname === `/api/v1/chats/${id}`,
		async (route) => {
			if (route.request().method() !== 'GET' || !patch) return route.fallback();
			const response = await route.fetch();
			const chat = await response.json();
			patch(chat.chat.history.messages);
			await route.fulfill({ response, json: chat });
		}
	);
	await openNewChat(page, `/c/${id}`);
	await expect(page.locator('#message-u1')).toBeVisible();
	return id;
}

// Opens the editor of a user message (its Edit shows on hover) and types `text` into it.
async function editUserMessage(page: Page, message: string, text: string) {
	await page.locator(message).hover();
	await page.locator(`${message} .edit-user-message-button`).click();
	await page.locator(`${message} textarea`).fill(text);
}

// Releases the stopped send's answer and waits until its stop by chat id is answered: `held` clears
// only after that `stopChat` and the `consume` that follows it.
async function answerStopped(page: Page) {
	const fx = fixtures.get(page)!;
	await fx.release(0);
	await expect
		.poll(
			() => {
				const mark = fx.log.findIndex((entry) => entry.kind === 'answer' && entry.index === 0);
				return fx.log
					.slice(mark)
					.some((entry) => entry.kind === 'stop-chat' && entry.status !== undefined);
			},
			{ message: 'the answer-time stop by chat id is answered' }
		)
		.toBe(true);
}

// The single completion carrying `text`, with the chat id, and no stop by chat id after S1's
// answer-time stop: the first send's stop did not reach it.
async function sentOnce(page: Page, text: string, chatId: string) {
	const fx = fixtures.get(page)!;
	await page.waitForTimeout(1000);
	soft(carrying(fx.bodies, text), `exactly one completion carries "${text}"`).toHaveLength(1);
	soft(carrying(fx.bodies, text)[0]?.chat_id, 'it carries the chat id').toBe(chatId);
	soft(stopsAfterAnswer(fx, 0), 'only the answer-time stop follows the answer').toEqual([chatId]);
}

test('(D1) Edit then Send after an early Stop in a saved chat waits for the answer', async ({
	page
}) => {
	const fx = fixtures.get(page)!;
	const chatId = await openSavedChat(page);
	await sendAndStop(page, 'd1 first');
	await expect(stopButton(page), 'Stop is hidden at once').toBeHidden({ timeout: 3000 });
	const users = await page.locator('.user-message').count();
	const editor = page.locator('#message-edit-u1');
	const confirm = page.locator('#confirm-edit-message-button');
	await editUserMessage(page, '#message-u1', 'd1 edited');
	await confirm.click();
	await page.waitForTimeout(1000);
	expect(fx.bodies.slice(1), 'no completion goes out during the hold').toEqual([]);
	soft(await page.locator('.user-message').count(), 'no user message is added').toBe(users);
	await soft(page.getByText('d1 first', { exact: true }), 'S1 stays shown').toBeVisible();
	await soft(editor, 'the editor keeps the typed text').toHaveValue('d1 edited');
	await editSentAfterAnswer(page, 'd1 edited', chatId);
});

test("(D2) Edit then Send before a new chat's first answer waits for the answer", async ({
	page
}) => {
	const fx = fixtures.get(page)!;
	await openNewChat(page);
	await sendText(page, 'd2 first');
	await expect.poll(() => fx.bodies.length).toBe(1);
	const editor = page.locator('textarea[id^="message-edit-"]');
	await editUserMessage(page, '.user-message', 'd2 edited');
	await page.locator('#confirm-edit-message-button').click();
	await page.waitForTimeout(1000);
	expect(fx.bodies.slice(1), "no second completion goes out before S1's answer").toEqual([]);
	soft(fx.created, 'exactly one chat row is created').toHaveLength(1);
	await soft(editor, 'the editor keeps the typed text').toHaveValue('d2 edited');
	await fx.release(0);
	await soft(page, 'the new chat is adopted').toHaveURL(`/c/${fx.created[0]}`);
});

test('(D3) a follow-up click after an early Stop in a saved chat waits for the answer', async ({
	page
}) => {
	const fx = fixtures.get(page)!;
	const writes = await uiSettings(page, { keepFollowUpPrompts: true });
	const chatId = await openSavedChat(page, (messages) => {
		messages.a1.followUps = ['d3 follow-up'];
	});
	const followUp = page.getByRole('button', { name: 'Follow up: d3 follow-up', exact: true });
	await expect(followUp, 'a1 shows its follow-up').toBeVisible();
	await sendAndStop(page, 'd3 first');
	await expect(stopButton(page), 'Stop is hidden at once').toBeHidden({ timeout: 3000 });
	await followUp.click();
	await page.waitForTimeout(1000);
	expect(fx.bodies.slice(1), 'no completion goes out during the hold').toEqual([]);
	await answerStopped(page);
	// The follow-up stays clickable: click again only until submitMessage adds its user message.
	const sent = page.locator('.user-message').getByText('d3 follow-up', { exact: true });
	await expect(async () => {
		if (!(await sent.count())) await followUp.click({ timeout: 1000 });
		expect(carrying(fx.bodies, 'd3 follow-up').length).toBeGreaterThan(0);
	}, 'the follow-up goes out after the answer').toPass({ timeout: 10_000 });
	await sentOnce(page, 'd3 follow-up', chatId);
	soft(writes, 'the shared settings are not written').toEqual([]);
});

// A user message with a sibling (a second root turn u2/a2) shows Previous, its position and Next
// in both layouts, and Next moves to the sibling.
for (const chatBubble of [true, false]) {
	test(`(D4) a user message's sibling navigation, chat bubble ${chatBubble ? 'on' : 'off'}`, async ({
		page
	}, testInfo) => {
		const writes = await uiSettings(page, { chatBubble });
		await openSavedChat(page, (messages) => {
			messages.u2 = { ...messages.u1, id: 'u2', childrenIds: ['a2'], content: 'hi again' };
			messages.a2 = { ...messages.a1, id: 'a2', parentId: 'u2', content: 'hello again' };
		});
		const button = (id: string, name: string) =>
			page.locator(`#message-${id}`).getByRole('button', { name, exact: true });
		await expect(button('u1', 'Previous message')).toBeVisible();
		await expect(button('u1', 'Next message')).toBeVisible();
		await expect(button('u1', 'Previous message').locator('..')).toHaveText('1/2');
		const beforeEdit = await button('u1', 'Previous message').evaluate((previous) => {
			const edit = document.querySelector('#message-u1 .edit-user-message-button')!;
			return !!(previous.compareDocumentPosition(edit) & Node.DOCUMENT_POSITION_FOLLOWING);
		});
		expect(beforeEdit, 'the navigation comes before Edit only without bubbles').toBe(!chatBubble);
		await page.screenshot({
			path: testInfo.outputPath(`sibling-navigation-bubble-${chatBubble ? 'on' : 'off'}.png`)
		});
		await button('u1', 'Next message').click();
		await expect(page.locator('#message-u2')).toBeVisible();
		await expect(button('u2', 'Previous message').locator('..')).toHaveText('2/2');
		soft(writes, 'the shared settings are not written').toEqual([]);
	});
}

// A Stop before the answer holds saved chat C by its id until that answer, whatever the page shows of
// C (#1245). S1's completion is held, so the backend never stores S1.

// Releases S1's answer, confirms the edit of u1 again until it goes out, and checks it went out once.
async function editSentAfterAnswer(page: Page, text: string, chatId: string) {
	const fx = fixtures.get(page)!;
	const confirm = page.locator('#confirm-edit-message-button');
	await answerStopped(page);
	await expect(async () => {
		if (await confirm.isVisible()) await confirm.click({ timeout: 1000 });
		await expect(page.locator('#message-edit-u1')).toBeHidden({ timeout: 1000 });
	}, 'Send goes through after the answer').toPass({ timeout: 10_000 });
	await expect.poll(() => carrying(fx.bodies, text).length).toBeGreaterThan(0);
	await sentOnce(page, text, chatId);
}

// Over 1 s, no completion request goes out beyond S1's.
async function holds(page: Page) {
	await page.waitForTimeout(1000);
	expect(fixtures.get(page)!.bodies.slice(1), 'no completion goes out during the hold').toEqual([]);
}

// Opens saved chat C and stops S1 before its answer.
async function stoppedSend(page: Page, text: string) {
	const chatId = await openSavedChat(page);
	await sendAndStop(page, text);
	await expect(stopButton(page), 'Stop is hidden at once').toBeHidden({ timeout: 3000 });
	return chatId;
}

// Deletes S1's user message (Shift skips the confirm dialog) and waits for the server's copy of C.
async function deleteStopped(page: Page, text: string, chatId: string) {
	const message = page.locator('.user-message').filter({ hasText: text });
	const deleted = page.waitForResponse(
		(response) =>
			response.request().method() === 'DELETE' &&
			new URL(response.url()).pathname.startsWith(`/api/v1/chats/${chatId}/messages/`)
	);
	await message.hover();
	await message
		.getByRole('button', { name: 'Delete', exact: true })
		.click({ modifiers: ['Shift'] });
	expect((await deleted).ok(), 'the delete is answered').toBe(true);
	await expect(page.getByText(text, { exact: true }), 'S1 is gone').toBeHidden();
}

// Clicks a chat's sidebar link: an in-app navigation, no page load.
async function sidebarLink(page: Page, chatId: string) {
	const open = page.getByRole('button', { name: 'Open Sidebar' }).first();
	if (await open.isVisible()) await open.click();
	await page.locator(`a[href="/c/${chatId}"]`).first().click();
	await expect(page).toHaveURL(`/c/${chatId}`);
}

// Leaves C for New Chat and returns through the sidebar: `/` and `/c/[id]` mount separate `Chat`
// instances, and S1's request stays in flight.
async function remount(page: Page, text: string, chatId: string) {
	await page.locator('a[href="/"][aria-label="New Chat"]:visible').first().click();
	await expect(page.getByText(text, { exact: true }), 'New Chat is shown').toBeHidden();
	await sidebarLink(page, chatId);
	await expect(page.locator('#message-a1'), 'C shows its finished turn').toBeVisible();
	const answered = fixtures.get(page)!.log.some((entry) => entry.kind === 'answer');
	expect(answered, "S1's completion is still unanswered").toBe(false);
}

// Edit then Send on u1 waits during the hold and keeps its text, then goes out once.
async function editWaits(page: Page, text: string, chatId: string) {
	await editUserMessage(page, '#message-u1', text);
	await page.locator('#confirm-edit-message-button').click();
	await holds(page);
	await soft(page.locator('#message-edit-u1'), 'the editor keeps the typed text').toHaveValue(text);
	await editSentAfterAnswer(page, text, chatId);
}

// A composer message Q queues during the hold, then goes out once in C after S1's answer.
async function queuedWaits(page: Page, text: string, chatId: string) {
	const fx = fixtures.get(page)!;
	await sendText(page, text);
	await holds(page);
	await soft(sendNow(page), 'Q waits in the queue').toBeVisible();
	await answerStopped(page);
	await expect
		.poll(() => carrying(fx.bodies, text).length, { message: 'Q is sent after the answer' })
		.toBeGreaterThan(0);
	const shown = page.locator('.user-message').getByText(text, { exact: true });
	await soft(shown, 'Q shows as a user message').toBeVisible();
	await sentOnce(page, text, chatId);
	const q = fx.bodies.indexOf(carrying(fx.bodies, text)[0]);
	const answer = fx.log.findIndex((entry) => entry.kind === 'answer' && entry.index === 0);
	const sent = fx.log.findIndex((entry) => entry.kind === 'completion' && entry.index === q);
	const between = fx.log.slice(answer + 1, sent).map((entry) => entry.kind);
	soft(between, 'Q goes out after the answer-time stop').toContain('stop-chat');
}

test('(F1) after the stopped message is deleted, reply actions and Edit then Send wait', async ({
	page
}) => {
	const chatId = await stoppedSend(page, 'f1 first');
	await deleteStopped(page, 'f1 first', chatId);
	await page.getByLabel('Regenerate', { exact: true }).click();
	await page.getByRole('button', { name: 'Try Again' }).click();
	await holds(page);
	await page.getByRole('button', { name: 'Continue Response', exact: true }).click();
	await holds(page);
	await editWaits(page, 'f1 edited', chatId);
});

test('(F2) after leaving the held chat and returning, Edit then Send waits', async ({ page }) => {
	const chatId = await stoppedSend(page, 'f2 first');
	await remount(page, 'f2 first', chatId);
	await editWaits(page, 'f2 edited', chatId);
});

test('(F3) after the stopped message is deleted, a composer message is queued', async ({
	page
}) => {
	const chatId = await stoppedSend(page, 'f3 first');
	await deleteStopped(page, 'f3 first', chatId);
	await queuedWaits(page, 'f3 queued', chatId);
});

test('(F4) after leaving the held chat and returning, a composer message is queued', async ({
	page
}) => {
	const chatId = await stoppedSend(page, 'f4 first');
	await remount(page, 'f4 first', chatId);
	await queuedWaits(page, 'f4 queued', chatId);
});

test('(F5) a stopped send dropped by a chat switch keeps the queue with its chat (#1249)', async ({
	page
}) => {
	const fx = fixtures.get(page)!;
	const other = await createChat(page, MODEL, {}, 'Stop fixture other');
	// The fresh load of C holds its setup, so S waits for it (at most 10 s, as A4).
	const functions = await hold(page, '/api/v1/functions/', 'GET');
	const chatId = await openSavedChat(page);
	await functions.reached;
	await sendText(page, 'f5 stopped');
	await stopButton(page).click();
	await sendText(page, 'f5 queued');
	await expect(sendNow(page), 'Q is in the queue').toBeVisible();
	expect(fx.bodies, 'no completion goes out during the setup wait').toEqual([]);
	await sidebarLink(page, other);
	await expect(page.getByText('f5 stopped', { exact: true }), "B's messages show").toBeHidden();
	await expect(page.locator('#message-a1'), "B's messages show").toBeVisible();
	functions.release();
	await page.waitForTimeout(1000);
	expect(fx.bodies, 'no completion goes out in B').toEqual([]);
	await sidebarLink(page, chatId);
	await expect
		.poll(() => fx.bodies.length, { message: 'Q is sent in C after the return', timeout: 10_000 })
		.toBe(1);
	await page.waitForTimeout(1000);
	soft(fx.bodies.map(prompt), "exactly one completion request, Q's own").toEqual(['f5 queued']);
	soft(fx.bodies[0]?.chat_id, 'Q is sent in C').toBe(chatId);
});

// A stopped send that fails (#1252 item 1). The stub ends S1's request with a failure instead of its
// answer, and logs that end as its answer. No stop by chat id follows a failure.

// Q is queued during the hold, then S1's request fails.
async function queuedThenFails(page: Page, text: string, failure: Failure) {
	await sendText(page, text);
	await holds(page);
	await soft(sendNow(page), 'Q waits in the queue').toBeVisible();
	await fixtures.get(page)!.release(0, failure);
}

// Waits for the one console error S1's failure logs and removes it, so the file-level check sees the
// rest: a rejection logs a failed-resource line for the completion, an error answer the
// `console.error` of handleOpenAIError.
async function failureLogged(page: Page, failure: Failure) {
	const fx = fixtures.get(page)!;
	const expected = ({ text, url }: PageError) =>
		failure === 'reject'
			? url.endsWith('/api/chat/completions') && text.includes('status of 500')
			: url.includes('/chat/Chat.svelte') && text.includes(FAILURE_TEXT.error);
	await expect
		.poll(() => fx.errors.filter(expected).length, { message: `the ${failure} is logged once` })
		.toBe(1);
	fx.errors.splice(fx.errors.findIndex(expected), 1);
}

// The page shows no failed reply when S1 fails: Q goes out once in C, and no stop by chat id follows.
async function failedSendMovesQueue(page: Page, text: string, chatId: string, failure: Failure) {
	const fx = fixtures.get(page)!;
	await queuedThenFails(page, text, failure);
	await failureLogged(page, failure);
	await expect
		.poll(() => carrying(fx.bodies, text).length, { message: 'Q is sent after the failure' })
		.toBeGreaterThan(0);
	await page.waitForTimeout(1000);
	soft(carrying(fx.bodies, text), `exactly one completion carries "${text}"`).toHaveLength(1);
	soft(carrying(fx.bodies, text)[0]?.chat_id, 'Q carries the chat id').toBe(chatId);
	const ended = fx.log.some((entry) => entry.kind === 'answer' && entry.index === 0);
	soft(ended, "S1's end is logged").toBe(true);
	soft(stopsAfterAnswer(fx, 0), 'no stop by chat id follows the failure').toEqual([]);
}

test('(G1) a stopped send rejected after leaving and returning moves the queue on', async ({
	page
}) => {
	const chatId = await stoppedSend(page, 'g1 first');
	await remount(page, 'g1 first', chatId);
	await failedSendMovesQueue(page, 'g1 queued', chatId, 'reject');
});

test('(G2) a stopped send with an error answer after a delete moves the queue on', async ({
	page
}) => {
	const chatId = await stoppedSend(page, 'g2 first');
	await deleteStopped(page, 'g2 first', chatId);
	await failedSendMovesQueue(page, 'g2 queued', chatId, 'error');
});

test('(G3) a rejected stopped send whose failed reply shows keeps the queue', async ({ page }) => {
	const fx = fixtures.get(page)!;
	await stoppedSend(page, 'g3 first');
	await queuedThenFails(page, 'g3 queued', 'reject');
	const reply = page.locator(`#message-${(fx.bodies[0] as Body & { id: string }).id}`);
	await expect(reply, 'the failed reply shows').toContainText(FAILURE_TEXT.reject);
	await failureLogged(page, 'reject');
	await page.waitForTimeout(1000);
	expect(carrying(fx.bodies, 'g3 queued'), 'no completion request carries Q').toEqual([]);
	await soft(sendNow(page), 'Q is still in the queue').toBeVisible();
});
