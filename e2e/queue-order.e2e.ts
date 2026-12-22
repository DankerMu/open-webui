import { expect, type Page } from '@playwright/test';
import {
	createChat,
	failureLogged,
	FAILURE_TEXT,
	finishedTurn,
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
	type Body,
	type Failure
} from './chat-send-fixtures';
import { test } from './ocu-auth';

// Messages queued before a new chat is named keep their order, and "Send now" sends nothing without
// a chat id (openspec webui-queue-order-after-adoption, #1243). Each case calls `stubSend` itself:
// Q3 routes the socket before the page opens.

// Same seeded owner defaults as smoke.e2e.ts; owner-sign-in.ts signs in once per run.
process.env.SEED_EMAIL ??= 'admin@harness.local';
process.env.SEED_PASSWORD ??= 'harness-admin-pw';

const soft = expect.configure({ soft: true });
const REFUSAL = 'Oops! There was an error in the previous response.';
const id = (body: Body) => (body as Body & { id: string }).id;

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

// Queue on: S1 fails, S2 is queued behind it in the new chat that has no id.
for (const [name, failure] of [
	['Q4', 'reject'],
	['Q5', 'error']
] as [string, Failure][]) {
	test(`(${name}) "Send now" after a failed first send (${failure}) sends nothing`, async ({
		page
	}) => {
		const fx = await stubSend(page);
		const text = name.toLowerCase();
		await openNewChat(page);
		await sendText(page, `${text} S1`);
		await expect.poll(() => fx.bodies.length).toBe(1);
		await sendText(page, `${text} S2`);
		await fx.release(0, failure);
		await failureLogged(page, failure);
		await expect(page.locator(`#message-${id(fx.bodies[0])}`)).toContainText(FAILURE_TEXT[failure]);
		await sendNow(page).click();
		await page.waitForTimeout(1000);
		const sent = fx.bodies
			.slice(1)
			.map((body) => ({ chat_id: body.chat_id, parent: body.parent_id }));
		soft(sent, 'no completion goes out').toEqual([]);
		await expect(page.getByText(REFUSAL, { exact: true }), 'the refusal shows').toBeVisible();
		await soft(sendNow(page), 'S2 is still queued').toBeVisible();
		await page.getByRole('button', { name: 'Regenerate' }).first().click();
		await page.getByText('Try Again', { exact: true }).click();
		await expect.poll(() => fx.bodies.length, { message: 'Try Again sends S1 again' }).toBe(2);
		soft(fx.bodies[1].chat_id, 'with no chat id').toBeUndefined();
		soft(fx.bodies[1].parent_id, 'and no parent').toBeNull();
		await fx.release(1);
		await expect(page, 'its answer names chat C').toHaveURL(`/c/${fx.created[1]}`);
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
	await expect(page.locator('[data-sonner-toast]'), 'no toast shows before the send').toHaveCount(
		0
	);
	await sendText(page, 'q6 S1');
	await expect(page.getByText(REFUSAL, { exact: true }), 'the refusal shows').toBeVisible();
	await page.waitForTimeout(1000);
	expect(fx.bodies.map(prompt), 'no completion goes out').toEqual([]);
});
