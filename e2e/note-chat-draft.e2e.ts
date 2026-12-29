import { expect, type Page } from '@playwright/test';
import {
	type Body,
	carrying,
	finishedTurn,
	fixtures,
	heldUpload,
	hold,
	MODEL,
	prompt,
	queueOff,
	rejectRead,
	routeSocket,
	sendText,
	stopButton,
	stubSend,
	token,
	toolPermissionsOn,
	uiSettings
} from './chat-send-fixtures';
import { test } from './ocu-auth';

// New Chat in a note's chat panel drops the previous draft's unsent messages (openspec
// webui-note-draft-retire, #1242). The send fixture (chat-send-fixtures.ts stubSend) stubs the
// models list and the completion boundary; notes, chats and the stop routes are the real backend.
// `GET /api/v1/functions/` is held, so the draft's first send S1 waits for the setup, at most
// NEW_CHAT_SETUP_WAIT_MS (10 s): every case reaches New Chat well inside that bound.

// Same seeded owner defaults as smoke.e2e.ts; owner-sign-in.ts signs in once per run.
process.env.SEED_EMAIL ??= 'admin@harness.local';
process.env.SEED_PASSWORD ??= 'harness-admin-pw';

const soft = expect.configure({ soft: true });

// "Nothing more is sent" holds over this window: twice the 1 s the other send specs wait.
const SETTLE_MS = 2000;
// A D2 check fails fast, so a failing case still ends inside the test timeout.
const D2_CHECK = { timeout: 3000 };

test.beforeEach(async ({ page }) => {
	await stubSend(page);
});

type NoteChat = { id: string; meta: { note_id: string } };
type OwnedNote = {
	id: string;
	headers: { Authorization: string };
	chatIds: Set<string>;
	receipts: Promise<NoteChat | null>[];
};
type Note = OwnedNote & { chatId: string };
const ownedNotes = new WeakMap<Page, OwnedNote>();

function rememberChat(note: OwnedNote, chat: NoteChat) {
	if (chat.meta?.note_id !== note.id || !chat.id) throw new Error('Unexpected note chat');
	note.chatIds.add(chat.id);
	return chat.id;
}

// A note and its note chat C with one finished turn on the stubbed model. New Chat is offered only
// with messages, and the draft keeps C's selected model (C is created with `models: ['']`).
async function withNote(page: Page, body: (note: Note) => Promise<void>) {
	const headers = { Authorization: `Bearer ${await token(page)}` };
	const note = await page.request.post('/api/v1/notes/create', {
		headers,
		data: { title: 'Note chat draft fixture', data: { content: { json: null, html: '', md: '' } } }
	});
	expect(note.ok(), 'the note is created').toBe(true);
	const id = (await note.json()).id as string;
	const owned: OwnedNote = { id, headers, chatIds: new Set(), receipts: [] };
	ownedNotes.set(page, owned);
	const chat = await page.request.get(`/api/v1/notes/${id}/chat`, { headers });
	expect(chat.ok(), 'the note chat is created').toBe(true);
	const chatId = rememberChat(owned, await chat.json());
	const seeded = await page.request.post(`/api/v1/chats/${chatId}`, {
		headers,
		data: { chat: { models: [MODEL], ...finishedTurn(MODEL) } }
	});
	expect(seeded.ok(), 'the note chat is seeded').toBe(true);
	// Keep creation receipts in case the final list fails. Closing the page can cancel a
	// response body, in which case the backend list is the only source of that chat ID.
	page.on('response', (response) => {
		if (
			response.request().method() === 'POST' &&
			new URL(response.url()).pathname === `/api/v1/notes/${id}/chat` &&
			response.ok()
		)
			owned.receipts.push(response.json().catch(() => null));
	});
	await body({ ...owned, chatId });
}

// The ids of the note's chats, C and every chat the case created.
async function noteChats(page: Page, note: OwnedNote, timeout?: number) {
	const response = await page.request.get(`/api/v1/notes/${note.id}/chats`, {
		headers: note.headers,
		timeout
	});
	expect(response.ok(), 'the note chats are listed').toBe(true);
	return ((await response.json()) as NoteChat[]).map((chat) => rememberChat(note, chat));
}

// Playwright gives afterEach a fresh budget even when the interaction timed out.
test.afterEach(async ({ page }) => {
	const note = ownedNotes.get(page);
	if (!note) return;
	const failures: Error[] = [];
	const attempt = async (action: string, run: () => Promise<unknown>) => {
		try {
			await run();
		} catch {
			// Request errors can contain headers. Identify each failed operation without them.
			failures.push(new Error(`Note cleanup failed to ${action}`));
		}
	};
	await attempt('close the page', () => page.close());
	soft(fixtures.get(page)!.errors.length, 'console and page errors').toBe(0);
	for (const chat of await Promise.all(note.receipts)) {
		if (chat) await attempt('identify the created chat', async () => rememberChat(note, chat));
	}
	// Bound each request so a stalled list or delete leaves time for the other resources.
	const timeout = 4000;
	await attempt('list chats', () => noteChats(page, note, timeout));
	const remove = async (path: string) => {
		const response = await page.request.delete(path, { headers: note.headers, timeout });
		if (!response.ok() || (await response.json()) !== true) throw new Error('Deletion failed');
	};
	for (const [index, id] of [...note.chatIds].entries()) {
		await attempt(`delete chat ${index + 1}`, () => remove(`/api/v1/chats/${id}`));
	}
	await attempt('delete the note', () => remove(`/api/v1/notes/${note.id}/delete`));
	if (failures.length) throw new AggregateError(failures, 'Note cleanup failed');
});

// Every `POST /api/v1/notes/{id}/chat` the page makes: a note chat created for a draft.
function noteChatCreations(page: Page, note: Note) {
	const creations: string[] = [];
	page.on('request', (request) => {
		const { pathname } = new URL(request.url());
		if (request.method() === 'POST' && pathname === `/api/v1/notes/${note.id}/chat`)
			creations.push(pathname);
	});
	return creations;
}

// Opens the note with the functions request held and its chat panel on C.
async function openNoteChat(page: Page, note: Note) {
	const functions = await hold(page, '/api/v1/functions/', 'GET');
	await page.goto(`/notes/${note.id}`);
	await page.getByRole('button', { name: 'Chat', exact: true }).click();
	await functions.reached;
	await expect(page.locator('#message-a1'), 'the panel shows C').toBeVisible();
	return functions;
}

// As openNoteChat, then New Chat (D1).
async function openDraft(page: Page, note: Note) {
	const functions = await openNoteChat(page, note);
	await newChat(page);
	await expect(page.locator('#message-a1'), 'D1 starts empty').toBeHidden();
	return functions;
}

// The note chat panel's history dropdown.
async function historyMenu(page: Page) {
	// A completion toast under the pointer pauses its own timer and can cover History.
	await page.mouse.move(0, 0);
	await page.locator('#note-chat-container button[aria-label="Chat history"]').click();
}

// The note chat panel's New Chat, in its history dropdown.
async function newChat(page: Page) {
	await historyMenu(page);
	await page.getByRole('button', { name: 'New chat', exact: true }).click();
}

// The rows of the composer's queue, as the composer shows them.
const queueRows = (page: Page) =>
	page.locator('div.gap-2.px-2.py-1\\.5').filter({
		has: page.getByRole('button', { name: /^(Send now|Waiting for upload)$/ })
	});

// S1 waits for the setup and S2 is queued behind it; no request has gone out.
async function beforeNewChat(page: Page, creations: string[], first: string, second: string) {
	const fx = fixtures.get(page)!;
	await expect(page.getByText(first, { exact: true }), 'S1 is shown').toBeVisible();
	await expect(queueRows(page).filter({ hasText: second }), 'S2 is in the queue').toHaveCount(1);
	expect(fx.bodies, 'no completion goes out during the setup wait').toEqual([]);
	expect(creations, 'no note chat is created during the setup wait').toEqual([]);
}

// D2 shows neither message of D1, and its queue is empty.
async function emptyDraft(page: Page, first: string, second: string) {
	await soft(page.getByText(first, { exact: true }), 'D2 does not show S1').toBeHidden(D2_CHECK);
	await soft(queueRows(page), "D2's queue is empty").toHaveCount(0, D2_CHECK);
	await soft(page.getByText(second, { exact: true }), 'D2 does not show S2').toBeHidden(D2_CHECK);
}

for (const queue of ['on', 'off'] as const) {
	const tag = queue === 'on' ? 'n1' : 'n2';
	test(`(${tag.toUpperCase()}) New Chat drops a message queued behind the waiting first send, queue ${queue}`, async ({
		page
	}) => {
		const fx = fixtures.get(page)!;
		const writes = queue === 'off' ? await queueOff(page) : [];
		const [first, second, third] = [`${tag} first`, `${tag} second`, `${tag} third`];
		await withNote(page, async (note) => {
			const creations = noteChatCreations(page, note);
			// The settings the note page loads: queue off must reach the page, or N2 tests queue on.
			const settings = page.waitForResponse(
				(response) =>
					new URL(response.url()).pathname === '/api/v1/users/user/settings' &&
					response.request().method() === 'GET'
			);
			// Swallows only the rejection at page close when openDraft fails first; that failure is the case's.
			settings.catch(() => {});
			const functions = await openDraft(page, note);
			const ui = (await (await settings).json())?.ui;
			expect(ui?.enableMessageQueue ?? true, `the page loads queue ${queue}`).toBe(queue === 'on');
			await sendText(page, first);
			await sendText(page, second);
			await beforeNewChat(page, creations, first, second);
			await newChat(page);
			await emptyDraft(page, first, second);
			functions.release();
			await sendText(page, third);
			await expect
				.poll(() => carrying(fx.bodies, third).length, { message: 'S3 is sent', timeout: 15_000 })
				.toBe(1);
			await fx.release(fx.bodies.indexOf(carrying(fx.bodies, third)[0]));
			// The stub emits no socket events: S3 generates until Stop, and the Stop moves D2's queue
			// on, as a finished answer would (stop-before-answer A8).
			await stopButton(page).click();
			await page.waitForTimeout(SETTLE_MS);
			soft(carrying(fx.bodies, second), 'no completion carries S2').toEqual([]);
			soft(carrying(fx.bodies, first), 'no completion carries S1').toEqual([]);
			soft(fx.bodies, 'exactly one completion request').toHaveLength(1);
			soft(creations, 'exactly one note chat is created').toHaveLength(1);
			const created = (await noteChats(page, note)).filter((id) => id !== note.chatId);
			soft(created, 'one chat is created for D2').toHaveLength(1);
			soft(carrying(fx.bodies, third)[0]?.chat_id, 'S3 is sent in the chat created for D2').toBe(
				created[0]
			);
		});
		soft(writes, 'the shared settings are not written').toEqual([]);
	});
}

test('(N3) New Chat drops a message queued behind its upload', async ({ page }) => {
	const fx = fixtures.get(page)!;
	const upload = await heldUpload(page, 'n3.txt');
	await withNote(page, async (note) => {
		const creations = noteChatCreations(page, note);
		const functions = await openDraft(page, note);
		await sendText(page, 'n3 first');
		await expect(page.getByText('n3 first', { exact: true }), 'S1 is shown').toBeVisible();
		// A small, non-empty, non-image file: an empty one is rejected, an image takes another branch.
		await page.locator('div:has(> form #chat-input) > input[type="file"]').setInputFiles({
			name: 'n3.txt',
			mimeType: 'text/plain',
			buffer: Buffer.from('note chat draft attachment\n')
		});
		await expect(page.getByText('n3.txt', { exact: true }), 'the file is attached').toBeVisible();
		await sendText(page, 'n3 second');
		await beforeNewChat(page, creations, 'n3 first', 'n3 second');
		await newChat(page);
		await emptyDraft(page, 'n3 first', 'n3 second');
		upload.release();
		await expect
			.poll(() => upload.status.length, { message: "the upload's status is read" })
			.toBeGreaterThan(0);
		functions.release();
		await page.waitForTimeout(SETTLE_MS);
		soft(fx.bodies, 'no completion request').toEqual([]);
		soft(creations, 'no note chat is created').toEqual([]);
	});
});

test("(N4) New Chat keeps a saved note chat's queue behind a stopped send", async ({ page }) => {
	const fx = fixtures.get(page)!;
	await withNote(page, async (note) => {
		const creations = noteChatCreations(page, note);
		const functions = await openNoteChat(page, note);
		await sendText(page, 'n4 stopped');
		await stopButton(page).click();
		await sendText(page, 'n4 queued');
		await beforeNewChat(page, creations, 'n4 stopped', 'n4 queued');
		await newChat(page);
		await expect(page.locator('#message-a1'), 'D1 starts empty').toBeHidden();
		await expect(queueRows(page), "D1's queue is empty").toHaveCount(0);
		functions.release();
		await page.waitForTimeout(SETTLE_MS);
		expect(fx.bodies, 'no completion goes out in D1').toEqual([]);
		await historyMenu(page);
		const rows = page
			.locator('.app-dropdown-menu')
			.getByRole('button', { name: 'Chat', exact: true });
		await expect(rows, 'the history lists C alone').toHaveCount(1);
		await rows.click();
		await expect(page.locator('#message-a1'), 'the panel shows C again').toBeVisible();
		await expect
			.poll(() => fx.bodies.length, { message: 'Q is sent in C after the return', timeout: 10_000 })
			.toBe(1);
		await fx.release(0);
		await stopButton(page).click();
		await page.waitForTimeout(SETTLE_MS);
		soft(fx.bodies.map(prompt), "exactly one completion request, Q's own").toEqual(['n4 queued']);
		soft(fx.bodies[0]?.chat_id, 'Q is sent in C').toBe(note.chatId);
		soft(creations, 'no note chat is created').toEqual([]);
	});
});

type Created = { s1Chat: string; s3?: Body; creations: string[] };

// N5–N7 (#1250): D1's first send S1 creates its chat (the POST is held) while `leave` runs. The
// create then ends in full (its POST and the list GET after it), `settled` checks the panel, and
// S3 is sent and stopped. Returns S1's chat id, S3's request and the creations.
async function leaveDuringCreate(
	page: Page,
	note: Note,
	tag: string,
	leave: () => Promise<void>,
	settled: () => Promise<void> = async () => {}
): Promise<Created> {
	const fx = fixtures.get(page)!;
	const [first, third] = [`${tag} first`, `${tag} third`];
	const creations = noteChatCreations(page, note);
	const path = `/api/v1/notes/${note.id}/chat`;
	(await openDraft(page, note)).release();
	const create = await hold(page, path, 'POST');
	await sendText(page, first);
	await create.reached;
	await expect(page.getByText(first, { exact: true }), 'S1 is shown').toBeVisible();
	expect(fx.bodies, 'no completion goes out during the create').toEqual([]);
	await leave();
	const answered = (pathname: string, method: string) =>
		page.waitForResponse(
			(response) =>
				new URL(response.url()).pathname === pathname && response.request().method() === method
		);
	const ended = Promise.all([answered(path, 'POST'), answered(`${path}s`, 'GET')]);
	create.release();
	const s1Chat = (await (await ended)[0].json()).id as string;
	await page.waitForTimeout(SETTLE_MS);
	soft(fx.errors, 'no page error after the create').toEqual([]);
	await settled();
	await sendText(page, third);
	await expect
		.poll(() => carrying(fx.bodies, third).length, { message: 'S3 is sent', timeout: 10_000 })
		.toBe(1);
	await fx.release(fx.bodies.indexOf(carrying(fx.bodies, third)[0]));
	await stopButton(page).click();
	await page.waitForTimeout(SETTLE_MS);
	soft(carrying(fx.bodies, first), 'no completion carries S1').toEqual([]);
	soft(await noteChats(page, note), "S1's chat stays listed").toContain(s1Chat);
	return { s1Chat, s3: carrying(fx.bodies, third)[0], creations };
}

// S3 went out in a chat created for it, neither C nor S1's (N5, N7).
async function sentInOwnChat(page: Page, note: Note, { s1Chat, s3, creations }: Created) {
	soft(creations, 'a second note chat is created').toHaveLength(2);
	soft(s3?.chat_id, "S3 is not sent in S1's chat").not.toBe(s1Chat);
	const own = (await noteChats(page, note)).filter((id) => id !== note.chatId && id !== s1Chat);
	soft(s3?.chat_id, 'S3 is sent in the chat created for it').toBe(own[0]);
}

test('(N5) New Chat during the create abandons the first send', async ({ page }) => {
	await withNote(page, async (note) => {
		const menu = page.locator('.app-dropdown-menu');
		const leave = async () => {
			await newChat(page);
			await soft(page.getByText('n5 first', { exact: true }), 'D2 does not show S1').toBeHidden(
				D2_CHECK
			);
		};
		const settled = async () => {
			await historyMenu(page);
			// Every row, current or not: the current row's name is "Chat Current".
			const rows = menu.getByRole('button', { name: /^Chat( Current)?$/ });
			await soft(rows, 'the menu lists both chats').toHaveCount(2, D2_CHECK);
			await soft(rows.filter({ hasText: 'Current' }), 'no chat is marked Current').toHaveCount(
				0,
				D2_CHECK
			);
			await page.keyboard.press('Escape');
			await expect(menu, 'the history menu is closed').toBeHidden();
		};
		await sentInOwnChat(page, note, await leaveDuringCreate(page, note, 'n5', leave, settled));
	});
});

test('(N6) A saved chat picked during the create abandons the first send', async ({ page }) => {
	await withNote(page, async (note) => {
		const leave = async () => {
			await historyMenu(page);
			await page
				.locator('.app-dropdown-menu')
				.getByRole('button', { name: 'Chat', exact: true })
				.click();
			await expect(page.locator('#message-a1'), 'the panel shows C').toBeVisible();
		};
		const { s3, creations } = await leaveDuringCreate(page, note, 'n6', leave);
		soft(s3?.chat_id, 'S3 is sent in C').toBe(note.chatId);
		soft(creations, 'one note chat is created in all').toHaveLength(1);
	});
});

test('(N7) Closing the panel during the create abandons the first send', async ({ page }) => {
	const fx = fixtures.get(page)!;
	await withNote(page, async (note) => {
		const panel = page.locator('#note-chat-container');
		const leave = async () => {
			await panel.getByRole('button', { name: 'Close', exact: true }).click();
			await expect(panel, 'the panel is gone').toBeHidden();
		};
		const settled = async () => {
			await expect(panel, 'the panel is open again').toBeVisible();
			await soft(
				page.getByText('n7 first', { exact: true }),
				'the panel does not show S1'
			).toBeHidden(D2_CHECK);
			await soft(page.locator('#message-a1'), "the panel does not show C's messages").toBeHidden(
				D2_CHECK
			);
			soft(carrying(fx.bodies, 'n7 first'), 'no completion carries S1').toEqual([]);
		};
		await sentInOwnChat(page, note, await leaveDuringCreate(page, note, 'n7', leave, settled));
	});
});

test("(N8) The panel reopened with no chat shows and sends the user's mode, not a draft's", async ({
	page
}) => {
	await toolPermissionsOn(page);
	const writes = await uiSettings(page, { params: { tool_approval_mode: 'full' } });
	await withNote(page, async (note) => {
		const panel = page.locator('#note-chat-container');
		const leave = async () => {
			await panel.getByRole('button', { name: 'Close', exact: true }).click();
			await expect(panel, 'the panel is gone').toBeHidden();
			// Stands for a draft left under `chat-input` at the remount; no flow in one tab was found
			// that leaves one there: S1's submit has cleared it (#1259, design "Fix pass 1").
			await page.evaluate(() =>
				sessionStorage.setItem(
					'chat-input',
					JSON.stringify({ prompt: 'n8 draft', files: [], toolApprovalMode: 'ask' })
				)
			);
		};
		const settled = async () => {
			await expect(panel, 'the panel is open again').toBeVisible();
			await panel.locator('#input-menu-button').click();
			await expect(
				page.getByRole('button', { name: /Tool Permissions/ }),
				"the menu shows the user's setting"
			).toContainText('Full access');
			await page.keyboard.press('Escape');
		};
		const { s3 } = await leaveDuringCreate(page, note, 'n8', leave, settled);
		const mode = (s3 as Body & { params?: { tool_approval_mode?: string } })?.params;
		soft(mode?.tool_approval_mode, "the request carries the user's setting").toBe('full');
	});
	soft(writes, 'the shared settings are not written').toEqual([]);
});

test('(N9) a rejected embedded chat read leaves the note and its panel usable', async ({
	page
}) => {
	await withNote(page, async (note) => {
		const rejected = await rejectRead(page, `/api/v1/chats/${note.chatId}`);
		await page.goto(`/notes/${note.id}`);
		await page.getByRole('button', { name: 'Chat', exact: true }).click();
		await rejected();
		await expect(page).toHaveURL(`/notes/${note.id}`);
		await expect(page.locator('#note-chat-container #chat-input')).toBeVisible();
		await historyMenu(page);
		await expect(page.locator('.app-dropdown-menu')).toBeVisible();
	});
});

test('(N10) the note history reflects the embedded chat title event', async ({ page }) => {
	const emit = await routeSocket(page);
	await withNote(page, async (note) => {
		const functions = await openNoteChat(page, note);
		functions.release();
		emit({
			chat_id: note.chatId,
			message_id: 'a1',
			data: { type: 'chat:title', data: 'Embedded title' }
		});
		await expect(
			page.locator('#note-chat-container button[aria-label="Chat history"]')
		).toContainText('Embedded title');
		// The selected row echoes the header. A new draft reveals the saved row's own title.
		await newChat(page);
		await expect(page.locator('#message-a1')).toBeHidden();
		await historyMenu(page);
		await expect(page.locator('.app-dropdown-menu')).toContainText('Embedded title');
	});
});
