import { expect, type Page, type Request, type TestInfo } from '@playwright/test';
import * as fs from 'node:fs';
import { finishOnboarding, openAuthenticatedPage } from './ocu-auth';

// Send-path helpers shared by the specs that stub the completion boundary against the real backend.

export async function token(page: Page) {
	return page.evaluate(() => localStorage.token as string);
}

// One finished turn (u1/a1) as a chat's history and messages.
export function finishedTurn(model: string) {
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
	return {
		history: { messages: { u1: user, a1: reply }, currentId: 'a1' },
		messages: [user, reply]
	};
}

type Turn = ReturnType<typeof finishedTurn>;

// A real saved chat with one turn, finished by default, created through the authenticated backend.
export async function createChat(
	page: Page,
	model: string,
	params: Record<string, unknown>,
	title: string,
	turn: {
		history: { messages: Record<string, Turn['messages'][number]>; currentId: string };
		messages: Turn['messages'];
	} = finishedTurn(model)
) {
	const response = await page.request.post('/api/v1/chats/new', {
		headers: { Authorization: `Bearer ${await token(page)}` },
		data: { chat: { title, models: [model], params, ...turn } }
	});
	expect(response.ok()).toBe(true);
	return (await response.json()).id as string;
}

// Give each chat distinct content even when their message ids are identical.
export async function savedTurn(page: Page, title: string, done = false, replyId = 'a1') {
	const turn = finishedTurn(MODEL);
	const user = { ...turn.history.messages.u1, childrenIds: [replyId], content: `text of ${title}` };
	const reply = {
		...turn.history.messages.a1,
		id: replyId,
		done,
		content: done ? `reply to ${title}` : ''
	};
	return createChat(page, MODEL, {}, title, {
		history: { messages: { u1: user, [replyId]: reply }, currentId: replyId },
		messages: [user, reply]
	});
}

// A read-only response makes the row change visible independently of history (#1278).
export async function readOnlyRow(page: Page, path: string) {
	await page.route('**/api/v1/users/other-owner/info', (route) =>
		route.fulfill({ json: { id: 'other-owner', name: 'Other owner' } })
	);
	await page.route(
		'**' + path,
		async (route) => {
			const response = await route.fetch();
			await route.fulfill({
				response,
				json: { ...(await response.json()), user_id: 'other-owner' }
			});
		},
		{ times: 1 }
	);
}

// Holds every matching request until release(); reached settles on the reachAt-th one.
export async function hold(page: Page, path: string, method: string, reachAt = 1) {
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

// Routes the page's socket through the test; install it before the page opens. The returned
// function sends one `events` frame to the page.
export async function routeSocket(page: Page) {
	let send: ((frame: string) => void) | undefined;
	await page.routeWebSocket(/socket\.io/, (ws) => {
		const server = ws.connectToServer();
		ws.onMessage((message) => server.send(message));
		server.onMessage((message) => ws.send(message));
		send = (frame) => ws.send(frame);
	});
	return (event: Record<string, unknown>) => {
		if (!send) throw new Error('the page has not opened its socket');
		send('42' + JSON.stringify(['events', event]));
	};
}

// The completion stub of the send specs (stop-before-answer, empty-chat-id-writes). The models list
// and the completion boundary are stubbed; the completion answer is held until the case releases it.
// Chats, the stop routes and the socket are the real backend.

export const MODEL = 'fixture-generic';

export const usableSkill = {
	kind: 'native',
	key: 'fixture-skill',
	name: 'Fixture skill',
	is_active: true,
	enabled: true,
	added: true,
	default_enabled: false,
	owned: false,
	published: false,
	write_access: false,
	display_name: null,
	description: null,
	updated_at: 1,
	owner: null
};

export type Body = { chat_id?: string; parent_id?: string | null; model: string };
type StopEntry = { kind: 'stop-chat' | 'stop-task'; id: string; status?: number };
// One ordered log of what crossed the network: completion requests and answers, and stop requests.
export type Entry =
	| { kind: 'completion'; index: number; chatId?: string }
	| { kind: 'answer'; index: number; chatId?: string }
	| StopEntry;
// A console error keeps its location: a failed resource line names the resource there.
export type PageError = { text: string; url: string };
// How a held completion fails instead of answering: a rejection (HTTP 500 with a FastAPI `detail`,
// which `sendMessageSocket`'s `.catch` handles) or an error answer (HTTP 200 with an `error`
// object, which goes to `handleOpenAIError`).
export type Failure = 'reject' | 'error';
export const FAILURE_TEXT = { reject: 'Fixture rejection', error: 'Fixture error answer' };
const failures = {
	reject: { status: 500, json: { detail: FAILURE_TEXT.reject } },
	error: { json: { error: { message: FAILURE_TEXT.error } } }
};
export type Fixture = {
	bodies: Body[];
	created: string[];
	log: Entry[];
	errors: PageError[];
	// The answer carries a task id unless a case turns it off, as case (e)'s stub did.
	withTaskId: boolean;
	// Ends held request `index` with its answer, or with `failure`; logged as its answer either way.
	release: (index: number, failure?: Failure) => Promise<void>;
};
export const fixtures = new WeakMap<Page, Fixture>();

function stopEntry(url: string): StopEntry | null {
	const { pathname } = new URL(url);
	const byChat = pathname.match(/^\/api\/tasks\/chat\/(.+)\/stop$/);
	if (byChat) return { kind: 'stop-chat', id: decodeURIComponent(byChat[1]) };
	const byTask = pathname.match(/^\/api\/tasks\/stop\/(.+)$/);
	if (byTask) return { kind: 'stop-task', id: decodeURIComponent(byTask[1]) };
	return null;
}

// Installs the stubs and the logs on `page`, then opens it signed in.
export async function stubSend(
	page: Page,
	models: Record<string, unknown>[] = [{ id: MODEL, name: 'Generic fixture' }]
) {
	const gates: Array<(failure?: Failure) => void> = [];
	const held: Array<Promise<Failure | undefined>> = [];
	// Requests whose answer the page has received: `release` resolves after the fulfil.
	const fulfilled = new Set<number>();
	const fx: Fixture = {
		bodies: [],
		created: [],
		log: [],
		errors: [],
		withTaskId: true,
		release: async (index, failure) => {
			gates[index](failure);
			await expect.poll(() => fulfilled.has(index)).toBe(true);
		}
	};
	fixtures.set(page, fx);
	page.on('console', (message) => {
		if (message.type() === 'error')
			fx.errors.push({ text: message.text(), url: message.location().url });
	});
	page.on('pageerror', (error) => fx.errors.push({ text: String(error), url: '' }));
	const stops = new Map<Request, StopEntry>();
	page.on('request', (request) => {
		const entry = request.method() === 'POST' ? stopEntry(request.url()) : null;
		if (!entry) return;
		stops.set(request, entry);
		fx.log.push(entry);
	});
	page.on('response', (response) => {
		const entry = stops.get(response.request());
		if (entry) entry.status = response.status();
	});
	await page.route('**/api/models*', (route) =>
		route.fulfill({
			json: {
				data: models.map((model) => ({
					...model,
					owned_by: 'openai',
					info: model.info ?? { meta: { capabilities: {} } }
				}))
			}
		})
	);
	await page.route('**/api/chat/completions', async (route) => {
		const body = route.request().postDataJSON() as Body;
		const index = fx.bodies.push(body) - 1;
		fx.log.push({ kind: 'completion', index, chatId: body.chat_id });
		held[index] = new Promise((resolve) => (gates[index] = resolve));
		// As the backend does (main.py is_new_chat): a sent id, temporary or saved, is answered with
		// itself; a root request (parent_id null) without one creates the chat row before the answer;
		// a follow-up without one takes the legacy direct branch: no chat row, no task, a completion.
		const root = !body.chat_id && body.parent_id === null;
		const chatId = root ? await createChat(page, body.model, {}, 'Stop fixture') : body.chat_id;
		if (root) fx.created.push(chatId!);
		const failure = await held[index];
		const answer = !chatId
			? { object: 'chat.completion', model: body.model, choices: [{ index: 0, message: {} }] }
			: fx.withTaskId
				? { chat_id: chatId, task_id: `fixture-task-${index}` }
				: { chat_id: chatId };
		// Logged before the fulfil: a stop the answer triggers is logged after it.
		fx.log.push({ kind: 'answer', index, chatId });
		await route.fulfill(failure ? failures[failure] : { json: answer });
		fulfilled.add(index);
	});
	await openAuthenticatedPage(page);
	return fx;
}

export const carrying = (bodies: Body[], text: string) =>
	bodies.filter((body) => JSON.stringify(body).includes(text));

// The user message a completion request sends: its own prompt, not the history it carries.
export const prompt = (body: Body) =>
	(body as Body & { user_message?: { content?: string } }).user_message?.content;

// Patches the `ui` settings this page loads, for this page only: spec files share the seeded admin.
// The page's settings writes are answered here with the posted settings and never reach the
// backend: settings/update replaces `ui` whole, so a write would store the patched `ui` for the
// shared admin. Returns the writes the page makes (none expected).
export async function uiSettings(page: Page, patch: Record<string, unknown>) {
	const writes: string[] = [];
	page.on('request', (request) => {
		if (request.method() === 'POST' && request.url().includes('/api/v1/users/user/settings/update'))
			writes.push(request.url());
	});
	await page.route('**/api/v1/users/user/settings*', async (route) => {
		if (route.request().method() !== 'GET') return route.fallback();
		const response = await route.fetch();
		const settings = await response.json();
		const ui = { ...settings?.ui, ...patch };
		await route.fulfill({ response, json: { ...settings, ui } });
	});
	await page.route('**/api/v1/users/user/settings/update', (route) =>
		route.request().method() === 'POST'
			? route.fulfill({ json: route.request().postDataJSON() })
			: route.fallback()
	);
	return writes;
}

export const queueOff = (page: Page) => uiSettings(page, { enableMessageQueue: false });

// Turns the Tool Permissions feature on for the pages this page loads: the menu shows only with it.
export async function toolPermissionsOn(page: Page) {
	await page.route('**/api/config', async (route) => {
		const response = await route.fetch();
		const body = await response.json();
		body.features = { ...body.features, enable_tool_permissions: true };
		await route.fulfill({ response, json: body });
	});
}

export const stopButton = (page: Page) => page.getByRole('button', { name: 'Stop', exact: true });

export const sendNow = (page: Page) => page.getByRole('button', { name: 'Send now', exact: true });

// Saves what crossed the network next to the trace for the diagnosis, then checks that no console
// or page error is left. The body of the send specs' `afterEach`.
export async function sendLog(page: Page, testInfo: TestInfo) {
	const fx = fixtures.get(page)!;
	const path = testInfo.outputPath('send-log.json');
	fs.writeFileSync(path, JSON.stringify({ log: fx.log, created: fx.created, errors: fx.errors }));
	await testInfo.attach('send-log', { path, contentType: 'application/json' });
	expect(fx.errors, 'console and page errors').toEqual([]);
}

// The sidebar preview can render a second copy of the same message ID.
export const inChat = (page: Page, selector: string) =>
	page.locator('#messages-container').locator(selector);

// Return the same row for the caller's Save or Send action.
export async function editUserMessage(page: Page, message: string, text: string) {
	const row = inChat(page, message);
	await row.hover();
	await row.locator('.edit-user-message-button').click();
	await row.locator('textarea').fill(text);
	return row;
}

// Reject a chat GET and account for its HTTP, API and component errors exactly once.
export async function rejectRead(page: Page, path: string, diagnostic = 'getChatById failed') {
	await page.route(
		(url) => url.pathname === path,
		(route) =>
			route.request().method() === 'GET'
				? route.fulfill({ status: 404, json: { detail: 'Fixture missing chat' } })
				: route.fallback(),
		{ times: 1 } // A later save refreshes the same chat list and must reach the server.
	);
	return async () => {
		const { errors } = fixtures.get(page)!;
		const diagnostics: Record<string, (error: PageError) => boolean> = {
			HTTP: ({ text, url }) => url.split('?')[0].endsWith(path) && text.includes('status of 404'),
			'chat API': ({ text, url }) =>
				url.includes('/apis/chats/index.ts') && text.includes('Fixture missing chat'),
			component: ({ text, url }) => url.includes('/chat/Chat.svelte') && text.includes(diagnostic)
		};
		for (const [kind, expected] of Object.entries(diagnostics)) {
			await expect
				.poll(() => errors.filter(expected).length, {
					message: `rejected read ${kind} diagnostic count`
				})
				.toBe(1);
			errors.splice(errors.findIndex(expected), 1);
		}
	};
}

// Waits for the one console error a failed send logs and removes it, so `sendLog` checks the rest:
// a rejection logs a failed-resource line for the completion, an error answer the `console.error`
// of handleOpenAIError.
export async function failureLogged(page: Page, failure: Failure) {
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

export async function sendText(page: Page, text: string) {
	await page.locator('#chat-input').fill(text);
	await page.locator('#send-message-button').click();
}

export async function openNewChat(page: Page, path = `/?models=${MODEL}`) {
	await page.goto(path);
	await finishOnboarding(page);
}

// Sends the first message and presses Stop while its completion request is held.
export async function sendAndStop(page: Page, text: string) {
	const fx = fixtures.get(page)!;
	await sendText(page, text);
	await expect.poll(() => fx.bodies.length).toBe(1);
	await stopButton(page).click();
}

export const FILE_ID = 'fixture-upload-file';

// Answers the upload of file `name` in the case: the harness has no embedding service, so a real
// upload would end in a processing error and leave a file row. Returns the release and the status
// requests made.
export async function heldUpload(page: Page, name: string) {
	let release!: () => void;
	const released = new Promise<void>((resolve) => (release = resolve));
	const status: string[] = [];
	await page.route(
		(url) => url.pathname === '/api/v1/files/', // the URL carries `?process=true`
		async (route) => {
			if (route.request().method() !== 'POST') return route.fallback();
			await released;
			await route.fulfill({
				json: { id: FILE_ID, filename: name, meta: { content_type: 'text/plain' } }
			});
		}
	);
	await page.route(
		(url) => url.pathname === `/api/v1/files/${FILE_ID}/process/status`,
		(route) => {
			status.push(route.request().url());
			return route.fulfill({
				contentType: 'text/event-stream',
				body: 'data: {"status": "completed"}\n\n'
			});
		}
	);
	return { release, status };
}
