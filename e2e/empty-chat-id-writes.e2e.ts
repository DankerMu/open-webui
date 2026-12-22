import { expect, type Page, type Request } from '@playwright/test';
import {
	fixtures,
	MODEL,
	openNewChat,
	sendAndStop,
	sendText,
	stopButton,
	stubSend,
	type PageError
} from './chat-send-fixtures';
import { test } from './ocu-auth';

// Reply actions while a new chat has no id write no chat row (openspec webui-empty-id-writes, #1238).
// The send fixture (chat-send-fixtures.ts stubSend) holds the first completion's answer; the response
// action and the merge completion are stubbed here. Chats and feedback are the real backend.

// Same seeded owner defaults as smoke.e2e.ts; owner-sign-in.ts signs in once per run.
process.env.SEED_EMAIL ??= 'admin@harness.local';
process.env.SEED_PASSWORD ??= 'harness-admin-pw';

const SECOND = 'fixture-second';
const ACTION = { id: 'fixture-action', name: 'Fixture action' };
const MARKER = 'fixture action marker';
const MERGED = 'fixture merged text';
const soft = expect.configure({ soft: true });

// A chat-row request without a chat id, by the filters of tasks.md 1.1. The sidebar's list
// `GET /api/v1/chats/?page=…` is not one; `getChatById('')` is the same path with no `?`.
function emptyId(request: Request) {
	const raw = request.url();
	const { pathname } = new URL(raw);
	if (pathname.startsWith('/api/v1/chats//')) return true;
	if (pathname !== '/api/v1/chats/') return false;
	const method = request.method();
	return method === 'POST' || method === 'DELETE' || (method === 'GET' && !raw.includes('?'));
}

// Every request as `METHOD pathname`; a feedback write also names the chat id it carries.
function requestLine(request: Request) {
	const { pathname } = new URL(request.url());
	const line = `${request.method()} ${pathname}`;
	if (pathname !== '/api/v1/evaluations/feedback') return line;
	return `${line} chat_id=${request.postDataJSON()?.meta?.chat_id}`;
}

type Log = { empty: string[]; all: string[] };
const logs = new WeakMap<Page, Log>();

test.beforeEach(async ({ page }) => {
	const log: Log = { empty: [], all: [] };
	logs.set(page, log);
	page.on('request', (request) => {
		log.all.push(requestLine(request));
		if (emptyId(request)) log.empty.push(requestLine(request));
	});
	await page.route(`**/api/chat/actions/${ACTION.id}`, (route) =>
		route.fulfill({
			json: { messages: [{ id: route.request().postDataJSON().id, content: MARKER }] }
		})
	);
	const delta = JSON.stringify({ choices: [{ delta: { content: MERGED } }] });
	await page.route('**/api/v1/tasks/moa/completions', (route) =>
		route.fulfill({
			contentType: 'text/event-stream',
			body: `data: ${delta}\n\ndata: [DONE]\n\n`
		})
	);
	await stubSend(page, [
		{ id: MODEL, name: 'Generic fixture', actions: [ACTION] },
		{ id: SECOND, name: 'Second fixture' }
	]);
});

// What each step left: the requests and the errors since `mark()`.
type Since = { requests: string[]; empty: string[]; errors: PageError[] };
type Check = (step: string, since: Since) => Promise<void>;

function mark(page: Page) {
	const fx = fixtures.get(page)!;
	const log = logs.get(page)!;
	const at = { all: log.all.length, empty: log.empty.length, errors: fx.errors.length };
	return (): Since => ({
		requests: log.all.slice(at.all),
		empty: log.empty.slice(at.empty),
		errors: fx.errors.slice(at.errors)
	});
}

// Runs `act`, asserts its local effect, lets its writes go out, then checks them.
async function step(
	page: Page,
	name: string,
	check: Check,
	act: () => Promise<void>,
	effect: () => Promise<void>
) {
	const since = mark(page);
	await act();
	await effect();
	await page.waitForTimeout(1000);
	await check(name, since());
}

const errorToasts = (page: Page) => page.locator('[data-sonner-toast][data-type="error"]');

// No empty-id request, no error and no error toast; `allowed` names an error the case provokes.
const noEmptyId =
	(page: Page, allowed: (error: PageError) => boolean = () => false): Check =>
	async (name, since) => {
		soft(since.empty, `${name}: no chat request without an id`).toEqual([]);
		soft(
			since.errors.filter((error) => !allowed(error)),
			`${name}: no console or page error`
		).toEqual([]);
		// Counted once, after the step settled: a toast stays for seconds, a retrying check outwaits it.
		soft(await errorToasts(page).count(), `${name}: no error toast`).toBe(0);
	};

// Opens the reply's editor and saves `text` as a copy; returns the id of the reply it copied.
async function saveAsCopy(page: Page, text: string) {
	await page.getByLabel('Edit', { exact: true }).last().click(); // the reply's, after the user message's
	const editor = page.locator('textarea[id^="message-edit-"]');
	const id = (await editor.getAttribute('id'))!.replace('message-edit-', '');
	await editor.fill(text);
	await page.locator('#save-new-message-button').click();
	return id;
}

// The action sequence of E1, E3 and E4 on the current reply: two copies (Delete needs a sibling,
// the Overview needs a branch to choose), Delete of the second copy, an Overview click on the
// original reply, thumbs-up and the response action. `write` names the request a step must make.
async function replyActions(page: Page, check: Check, write?: (step: string) => string) {
	const checked: Check = async (name, since) => {
		await check(name, since);
		if (!write) return;
		const line = expect.stringContaining(write(name));
		soft(since.requests, `${name}: writes the chat`).toContainEqual(line);
	};
	let original = '';
	let first = '';
	// Message text in the chat, not in the Overview graph's nodes.
	const shown = (text: string) => page.locator('#messages-container').getByText(text);
	await step(
		page,
		'save as copy',
		checked,
		async () => {
			original = await saveAsCopy(page, 'first copy');
			await soft(shown('first copy'), 'the first copy shows').toBeVisible();
			first = await saveAsCopy(page, 'second copy');
		},
		async () => {
			await soft(shown('second copy'), 'the second copy shows').toBeVisible();
			await soft(shown('3/3'), 'the copies are siblings').toBeVisible();
		}
	);
	await step(
		page,
		'delete',
		checked,
		() => page.locator('#delete-response-button').click({ modifiers: ['Shift'] }),
		async () => {
			await soft(shown('second copy'), 'the deleted sibling is gone').toBeHidden();
			const left = page.locator(`#message-${first}`);
			await soft(left.getByText('2/2'), 'one sibling is left').toBeVisible();
		}
	);
	const reply = page.locator(`#message-${original}`);
	await step(
		page,
		'overview',
		checked,
		async () => {
			await page.locator('button[aria-label="Controls"]').click();
			await page.getByRole('button', { name: 'Overview', exact: true }).click();
			// The graph centres the current reply; fit it so the original's node is inside the pane.
			await page.locator('.svelte-flow__controls-fitview').click();
			await page.locator(`.svelte-flow__node[data-id="${original}"]`).click();
		},
		async () => {
			await soft(reply, 'the chosen branch shows').toBeVisible();
			await soft(shown('first copy'), 'the other branch is hidden').toBeHidden();
		}
	);
	const good = reply.getByLabel('Good Response', { exact: true });
	await step(
		page,
		'rating',
		checked,
		() => good.click(),
		async () => {
			await soft(good, 'the rating shows selected').toHaveClass(/(^|\s)bg-gray-100(\s|$)/);
			await soft(good, 'the rating buttons are clickable again').toBeEnabled();
		}
	);
	await step(
		page,
		'action',
		checked,
		() => reply.getByRole('button', { name: ACTION.name, exact: true }).click(),
		() => soft(reply.getByText(MARKER), 'the action output shows in the reply').toBeVisible()
	);
}

// Chromium's line for the failed completion request: the one error E3 provokes.
const failedCompletion = (error: PageError) =>
	new URL(error.url || 'about:blank').pathname === '/api/chat/completions' &&
	/^Failed to load resource: the server responded with a status of 500\b/.test(error.text);

// Errors outside the steps too; only E3 provokes the failed completion line.
test.afterEach(async ({ page }) => {
	const errors = fixtures.get(page)!.errors.filter((error) => !failedCompletion(error));
	expect(errors, 'console and page errors').toEqual([]);
});

async function stoppedNewChat(page: Page, text: string, path?: string) {
	await openNewChat(page, path);
	await sendAndStop(page, text);
	await expect(stopButton(page), 'Stop is hidden at once').toBeHidden({ timeout: 3000 });
}

test('(E1) reply actions after an early Stop in a new chat write no chat row', async ({ page }) => {
	await stoppedNewChat(page, 'e1 first');
	await replyActions(page, noEmptyId(page));
});

test('(E2) Merge Responses after an early Stop in a new chat writes no chat row', async ({
	page
}) => {
	await stoppedNewChat(page, 'e2 first', `/?models=${MODEL},${SECOND}`);
	await step(
		page,
		'merge',
		noEmptyId(page),
		() => page.locator('#merge-response-button').click(),
		() => soft(page.getByText(MERGED), 'the merged text shows').toBeVisible()
	);
});

test('(E3) reply actions after a failed first send write no chat row', async ({ page }) => {
	const fx = fixtures.get(page)!;
	await page.route('**/api/chat/completions', (route) =>
		route.fulfill({ status: 500, json: { detail: 'fixture failure' } })
	);
	await openNewChat(page);
	await sendText(page, 'e3 first');
	await expect(
		page.getByText('fixture failure').first(),
		'the reply shows the error'
	).toBeVisible();
	expect(fx.errors.filter(failedCompletion), 'the failure logs its one error').toHaveLength(1);
	// The failure's own toast closes before the actions, so a later error toast is theirs.
	await expect(errorToasts(page)).toHaveCount(0, { timeout: 15_000 });
	await replyActions(page, noEmptyId(page, failedCompletion));
});

test('(E4) after adoption the reply actions write the chat', async ({ page }) => {
	const fx = fixtures.get(page)!;
	await openNewChat(page);
	await sendText(page, 'e4 first');
	await expect.poll(() => fx.bodies.length).toBe(1);
	await fx.release(0);
	const id = fx.created[0];
	await expect(page).toHaveURL(`/c/${id}`);
	await stopButton(page).click();
	await expect(stopButton(page), 'the reply is done').toBeHidden({ timeout: 3000 });
	const writes: Record<string, string> = {
		'save as copy': `POST /api/v1/chats/${id}`,
		delete: `DELETE /api/v1/chats/${id}/messages/`,
		overview: `POST /api/v1/chats/${id}`,
		rating: `POST /api/v1/evaluations/feedback chat_id=${id}`,
		action: `POST /api/v1/chats/${id}`
	};
	await replyActions(page, noEmptyId(page), (name) => writes[name]);
});
