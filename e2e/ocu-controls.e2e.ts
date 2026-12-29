import { expect, type Page } from '@playwright/test';
import { openAuthenticatedPage, test } from './ocu-auth';
import { context, createScenarioChat, evidence, records, setScenario } from './ocu-fixtures';
import { openWorkspacePanel } from './ocu-workspace-panel';
import { expectHeaderRow, measureHeaderThreshold, visibleLabels } from './ocu-workspace-header';

const completionModelTests = new Set([
	'A-T07 Send-first holds Workspace disabled until an authenticated server id arrives',
	'A-T07 Workspace-first sends through its saved id with first-message title and tags',
	'A-T07 generated message pair joins an in-flight Workspace save without creating an orphan',
	'A-T07 Workspace joins an in-flight generated pair save without creating a second chat'
]);

type Diagnostic = { kind: 'console' | 'pageerror'; text: string; url: string; value?: unknown };
const consoleObservations = new WeakMap<
	Page,
	{
		diagnostics: Diagnostic[];
		pending: Promise<void>[];
		expectedFailedSaves: Set<string>;
	}
>();

test.beforeEach(async ({ page }) => {
	const record = {
		diagnostics: [] as Diagnostic[],
		pending: [] as Promise<void>[],
		expectedFailedSaves: new Set<string>()
	};
	consoleObservations.set(page, record);
	page.on('response', (response) => {
		if (
			new URL(response.url()).pathname === '/api/v1/chats/new' &&
			response.request().method() === 'POST' &&
			response.status() === 503
		)
			record.expectedFailedSaves.add(response.url());
	});
	page.on('pageerror', (error) =>
		record.diagnostics.push({
			kind: 'pageerror',
			text: String(error),
			url: ''
		})
	);
	page.on('console', (message) => {
		if (message.type() !== 'error') return;
		const diagnostic: Diagnostic = {
			kind: 'console',
			text: message.text(),
			url: message.location().url
		};
		record.diagnostics.push(diagnostic);
		if (message.args().length)
			record.pending.push(
				message
					.args()[0]
					.jsonValue()
					.then((value) => {
						diagnostic.value = value;
					})
					.catch(() => {})
			);
	});
	const withModel = completionModelTests.has(test.info().title);
	if (withModel)
		await page.route('**/api/models*', (route) =>
			route.fulfill({
				contentType: 'application/json',
				body: JSON.stringify({
					data: [
						{ id: 'fixture-model', name: 'Fixture model', info: { meta: { capabilities: {} } } }
					]
				})
			})
		);
	await openAuthenticatedPage(page, withModel ? '/?model=fixture-model' : '/');
});

test.afterEach(async ({ page }) => {
	const record = consoleObservations.get(page)!;
	await Promise.all(record.pending);
	const expectedSaveFailure =
		test.info().title ===
		'A-T07 failed save stays in draft and explicitly retries without workspace requests';
	const unexpected = record.diagnostics.filter((diagnostic) => {
		if (
			!expectedSaveFailure ||
			diagnostic.kind !== 'console' ||
			record.expectedFailedSaves.size !== 1
		)
			return true;
		const failedResource =
			record.expectedFailedSaves.has(diagnostic.url) &&
			/^Failed to load resource: the server responded with a status of 503(?:\b|\s|\()/.test(
				diagnostic.text
			);
		const reportedFailure =
			diagnostic.value !== null &&
			typeof diagnostic.value === 'object' &&
			!Array.isArray(diagnostic.value) &&
			Object.keys(diagnostic.value).length === 1 &&
			'detail' in diagnostic.value &&
			diagnostic.value.detail === 'unavailable';
		return !(failedResource || reportedFailure);
	});
	expect(unexpected).toEqual([]);
});

async function prepareCompletionBoundary(page: Page) {
	await expect(page.locator('#chat-input')).toBeVisible();
	await expect(page.locator('#model-selector-model-button')).toHaveAttribute(
		'aria-label',
		'Selected model: Fixture model'
	);
}

async function gateFirstChatCreation(page: Page) {
	let count = 0;
	let id = '';
	let release = () => {};
	let notify = () => {};
	const gate = new Promise<void>((resolve) => {
		release = resolve;
	});
	const started = new Promise<void>((resolve) => {
		notify = resolve;
	});
	await page.route('**/api/v1/chats/new', async (route) => {
		count++;
		if (count > 1) return route.continue();
		const response = await route.fetch();
		const chat = await response.json();
		id = chat.id;
		setScenario(id, 'normal');
		notify();
		await gate;
		await route.fulfill({ response });
	});
	return {
		started,
		release: () => release(),
		get id() {
			return id;
		},
		get count() {
			return count;
		}
	};
}

async function generatePair(page: Page) {
	await page.evaluate(async () => {
		// The Generate Message Pair shortcut dispatches this button's click.
		document.getElementById('generate-message-pair-button')?.click();
		await new Promise<void>((resolve) =>
			requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
		);
	});
}

async function expectPersistedPair(page: Page, id: string, token: string) {
	await expect
		.poll(
			async () => {
				const response = await page.request.get(`/api/v1/chats/${id}`, {
					headers: { Authorization: `Bearer ${token}` }
				});
				const chat = await response.json();
				return Object.keys(chat.chat?.history?.messages ?? {}).length;
			},
			{ timeout: 10_000 }
		)
		.toBe(2);
}

test('A-T07 Send-first holds Workspace disabled until an authenticated server id arrives', async ({
	page
}) => {
	await prepareCompletionBoundary(page);
	let release = () => {};
	let started = () => {};
	const gate = new Promise<void>((resolve) => {
		release = resolve;
	});
	const observed = new Promise<void>((resolve) => {
		started = resolve;
	});
	let createdId = '';
	let browserCreates = 0;
	page.on('request', (request) => {
		if (new URL(request.url()).pathname === '/api/v1/chats/new') browserCreates++;
	});
	await page.route('**/api/chat/completions', async (route) => {
		// The model boundary is mocked; the chat id itself is issued by the authenticated backend.
		createdId = await createScenarioChat(page, 'empty');
		started();
		await gate;
		await route.fulfill({
			contentType: 'application/json',
			body: JSON.stringify({ chat_id: createdId })
		});
	});
	try {
		await page.locator('#chat-input').fill('First send owns creation');
		await page.locator('#send-message-button').click();
		await observed;
		const action = page.getByRole('button', { name: 'Workspace Files', exact: true });
		await expect(action).toBeVisible();
		await expect(action).toBeDisabled();
		await expect(page.getByText('Waiting for chat to save', { exact: true })).toBeVisible();
		expect(browserCreates).toBe(0);
		release();
		await expect(page).toHaveURL(`/c/${createdId}`);
		await expect(action).toBeEnabled();
		await action.click();
		await expect(page.getByRole('region', { name: 'Workspace Files' })).toBeVisible();
		expect(browserCreates).toBe(0);
		await page.screenshot({ path: `${evidence}/workspace-send-first.png`, fullPage: true });
	} finally {
		release();
	}
});

test('A-T07 Workspace-first sends through its saved id with first-message title and tags', async ({
	page
}) => {
	await prepareCompletionBoundary(page);
	const action = page.getByRole('button', { name: 'Workspace Files', exact: true });
	await action.click();
	await expect(page).toHaveURL(/\/c\/[^/]+$/);
	const id = page.url().split('/c/')[1];
	setScenario(id, 'empty');
	await expect(page.getByRole('region', { name: 'Workspace Files' })).toBeVisible();
	let completion: {
		chat_id?: string;
		background_tasks?: { title_generation?: boolean; tags_generation?: boolean };
	} | null = null;
	let creates = 0;
	page.on('request', (request) => {
		if (new URL(request.url()).pathname === '/api/v1/chats/new') creates++;
	});
	await page.route('**/api/chat/completions', async (route) => {
		completion = route.request().postDataJSON();
		await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ chat_id: id }) });
	});
	await page.locator('#chat-input').fill('Workspace saved before first message');
	await page.locator('#send-message-button').click();
	await expect.poll(() => completion).not.toBeNull();
	expect(completion?.chat_id).toBe(id);
	expect(completion?.background_tasks).toMatchObject({
		title_generation: true,
		tags_generation: true
	});
	expect(creates).toBe(0);
	await page.screenshot({ path: `${evidence}/workspace-first-send.png`, fullPage: true });
});

test('A-T07 generated message pair joins an in-flight Workspace save without creating an orphan', async ({
	page
}) => {
	await prepareCompletionBoundary(page);
	const token = await page.evaluate(() => localStorage.token);
	const gate = await gateFirstChatCreation(page);
	try {
		await page.getByRole('button', { name: 'Workspace Files', exact: true }).click();
		await gate.started;
		await generatePair(page);
		expect(gate.count).toBe(1);
		gate.release();
		await expect(page).toHaveURL(`/c/${gate.id}`);
		await expectPersistedPair(page, gate.id, token);
		expect(gate.count).toBe(1);
		await page.screenshot({ path: `${evidence}/workspace-pair-single-save.png`, fullPage: true });
	} finally {
		gate.release();
	}
});

test('A-T07 Workspace joins an in-flight generated pair save without creating a second chat', async ({
	page
}) => {
	await prepareCompletionBoundary(page);
	const token = await page.evaluate(() => localStorage.token);
	const gate = await gateFirstChatCreation(page);
	try {
		await generatePair(page);
		await gate.started;
		const action = page.getByRole('button', { name: 'Workspace Files', exact: true });
		await action.click();
		await expect(action).toBeDisabled();
		expect(gate.count).toBe(1);
		gate.release();
		await expect(page).toHaveURL(`/c/${gate.id}`);
		await expect(page.getByRole('region', { name: 'Workspace Files' })).toBeVisible();
		await expectPersistedPair(page, gate.id, token);
		expect(gate.count).toBe(1);
		await page.screenshot({ path: `${evidence}/workspace-pair-first-joined.png`, fullPage: true });
	} finally {
		gate.release();
	}
});

test('A-T07 failed save stays in draft and explicitly retries without workspace requests', async ({
	page
}) => {
	await page.goto('/');
	await expect(page.locator('#chat-input')).toBeVisible();
	const action = page.getByRole('button', { name: 'Workspace Files', exact: true });
	await page.locator('#chat-input').fill('Failed save keeps this draft');
	let creates = 0;
	const workspaceRequests: string[] = [];
	page.on('request', (request) => {
		if (new URL(request.url()).pathname.startsWith('/api/v1/ocu/workspaces/'))
			workspaceRequests.push(request.url());
	});
	await page.route('**/api/v1/chats/new', async (route) => {
		creates++;
		if (creates === 1)
			await route.fulfill({
				status: 503,
				body: '{"detail":"unavailable"}',
				contentType: 'application/json'
			});
		else await route.continue();
	});
	await action.click();
	await expect(
		page.getByRole('alert').filter({ hasText: 'Workspace chat could not be saved' })
	).toBeVisible();
	expect(creates).toBe(1);
	expect(workspaceRequests).toEqual([]);
	await expect(page.locator('#chat-input')).toHaveText('Failed save keeps this draft');
	await action.click();
	await expect(page).toHaveURL(/\/c\/[^/]+$/);
	await expect(page.getByRole('region', { name: 'Workspace Files' })).toBeVisible();
	expect(creates).toBe(2);
	await page.screenshot({ path: `${evidence}/workspace-save-retry.png`, fullPage: true });
});

test('A-T07 stale save after navigation never adopts old identity or opens workspace', async ({
	page
}) => {
	await page.goto('/');
	await expect(page.locator('#chat-input')).toBeVisible();
	let release = () => {};
	let requested = () => {};
	const gate = new Promise<void>((resolve) => {
		release = resolve;
	});
	const observed = new Promise<void>((resolve) => {
		requested = resolve;
	});
	const requests: string[] = [];
	page.on('request', (request) => {
		if (new URL(request.url()).pathname.startsWith('/api/v1/ocu/workspaces/'))
			requests.push(request.url());
	});
	await page.route('**/api/v1/chats/new', async (route) => {
		const response = await route.fetch();
		requested();
		await gate;
		await route.fulfill({ response });
	});
	try {
		await page.getByRole('button', { name: 'Workspace Files', exact: true }).click();
		await observed;
		await page.goto(`/c/${context.chats.empty}`);
		await expect(page).toHaveURL(`/c/${context.chats.empty}`);
		release();
		await expect(page.getByRole('region', { name: 'Workspace Files' })).toHaveCount(0);
		expect(requests).toEqual([]);
		await page.screenshot({ path: `${evidence}/workspace-save-retired.png`, fullPage: true });
	} finally {
		release();
	}
});

test('A-T10 delayed A describe cannot replace B; empty runtime and explicit stopped Launch', async ({
	page
}) => {
	const a = await createScenarioChat(page, 'normal');
	const b = await createScenarioChat(page, 'empty');
	let release = () => {};
	let requested = () => {};
	const gate = new Promise<void>((resolve) => {
		release = resolve;
	});
	const observed = new Promise<void>((resolve) => {
		requested = resolve;
	});
	await page.route(`**/api/v1/ocu/workspaces/${a}`, async (route) => {
		const response = await route.fetch();
		requested();
		await gate;
		await route.fulfill({ response });
	});
	try {
		await page.goto(`/c/${a}`);
		await page.getByRole('button', { name: 'Workspace Files', exact: true }).click();
		await observed;
		const panel = await openWorkspacePanel(page, b);
		release();
		await expect(panel.getByText('No workspace files yet.')).toBeVisible();
		await panel.getByRole('button', { name: 'Browser', exact: true }).click();
		const frame = panel.locator('iframe[title="Workspace Browser"]');
		await expect(frame).toHaveAttribute('src', `/ocu/preview/${b}?embed=browser`);
		await expect(frame).toHaveAttribute('sandbox', 'allow-scripts allow-same-origin allow-forms');
		await expect
			.poll(() => records().some((row) => row.target.startsWith(`/browser/${b}/status`)))
			.toBe(true);
		await page.screenshot({ path: `${evidence}/workspace-browser-empty.png`, fullPage: true });
		setScenario(b, 'stopped');
		await panel.getByRole('button', { name: 'Files', exact: true }).click();
		await panel.getByRole('button', { name: 'Refresh workspace files' }).click();
		await expect(panel.getByRole('button', { name: 'Launch' })).toBeVisible();
		await expect(panel.locator('iframe[title="Workspace Browser"]')).toHaveCount(0);
		const launch = page.waitForRequest(
			(request) =>
				request.method() === 'POST' &&
				new URL(request.url()).pathname === `/api/v1/ocu/workspaces/${b}/launch`
		);
		await panel.getByRole('button', { name: 'Launch' }).click();
		await launch;
		await page.screenshot({ path: `${evidence}/workspace-explicit-launch.png`, fullPage: true });
	} finally {
		release();
	}
});

test('A-T10 stopped runtime automatically returns to Files and re-arms the selected Office preview', async ({
	page
}) => {
	const id = await createScenarioChat(page, 'valid');
	const panel = await openWorkspacePanel(page, id);
	await panel.getByRole('button', { name: 'valid.docx' }).click();
	const office = page.frameLocator('iframe[title="Office preview: valid.docx"]');
	await expect(office.getByText('Verified Office document')).toBeVisible({ timeout: 30_000 });
	let stopped = false;
	await page.route(`**/api/v1/ocu/workspaces/${id}`, async (route) => {
		if (!stopped) return route.continue();
		const response = await route.fetch();
		const body = await response.json();
		await route.fulfill({
			response,
			json: { ...body, status: 'stopped', views: ['files'] }
		});
	});
	await panel.getByRole('button', { name: 'Browser', exact: true }).click();
	await expect(panel.locator('iframe[title="Workspace Browser"]')).toBeVisible();
	stopped = true;
	await panel.getByRole('button', { name: 'Refresh workspace files' }).click();
	await expect(panel.getByRole('button', { name: 'Files', exact: true })).toHaveAttribute(
		'aria-pressed',
		'true'
	);
	await expect(panel.locator('iframe[title="Workspace Browser"]')).toHaveCount(0);
	await expect(panel.locator('iframe[title="Office preview: valid.docx"]')).toBeVisible();
	await expect(office.getByText('Verified Office document')).toBeVisible({ timeout: 8_000 });
	await page.screenshot({ path: `${evidence}/workspace-office-forced-files.png`, fullPage: true });
});

test('A-T10 runtime iframe identity, selected Files, native Artifacts, and twenty transport teardowns', async ({
	page
}) => {
	test.setTimeout(120_000);
	const id = await createScenarioChat(page, 'normal', true);
	const errors: string[] = [];
	page.on('pageerror', (error) => errors.push(String(error)));
	page.on('console', (message) => {
		if (message.type() === 'error') errors.push(message.text());
	});
	const panel = await openWorkspacePanel(page, id);
	await panel.getByRole('button', { name: 'page.html' }).click();
	await panel.getByRole('button', { name: 'Browser', exact: true }).click();
	const frame = panel.locator('iframe[title="Workspace Browser"]');
	await expect(frame).toBeVisible();
	const sameFrame = await frame.elementHandle();
	await page.locator('#chat-input').fill('Changing a draft must not reset the browser');
	await expect(frame).toBeVisible();
	expect(
		await page.evaluate(
			(node) => node === document.querySelector('iframe[title="Workspace Browser"]'),
			sameFrame
		)
	).toBe(true);
	await panel.getByRole('button', { name: 'Terminal', exact: true }).click();
	await expect(frame).toHaveCount(0);
	await expect(panel.locator('iframe[title="Workspace Terminal"]')).toHaveAttribute(
		'src',
		`/ocu/preview/${id}?embed=terminal`
	);
	await expect
		.poll(() => records().some((row) => row.target.startsWith(`/terminal/${id}/sessions`)))
		.toBe(true);
	await panel.getByRole('button', { name: 'Files', exact: true }).click();
	await expect(panel.getByRole('button', { name: 'page.html' })).toHaveAttribute(
		'aria-pressed',
		'true'
	);
	await expect(panel.locator('iframe[title="Workspace Terminal"]')).toHaveCount(0);
	await page.locator('#chat-context-menu-button').click();
	await expect(page.locator('#chat-artifacts-button')).toBeVisible();
	await page.locator('#chat-artifacts-button').click();
	await expect(panel).toHaveCount(0);
	await expect(page.getByRole('button', { name: 'Workspace Files', exact: true })).toBeVisible();
	await page.screenshot({
		path: `${evidence}/workspace-native-artifacts-return.png`,
		fullPage: true
	});
	await page.getByRole('button', { name: 'Workspace Files', exact: true }).click();
	await expect(panel).toBeVisible();
	const start = records().filter(
		(row) => row.ws_event === 'open' && row.target.includes(`/browser/${id}/`)
	).length;
	for (let cycle = 0; cycle < 20; cycle++) {
		await panel.getByRole('button', { name: 'Browser', exact: true }).click();
		await expect(panel.locator('iframe[title="Workspace Browser"]')).toBeVisible();
		await expect
			.poll(
				() =>
					records().filter(
						(row) => row.ws_event === 'open' && row.target.includes(`/browser/${id}/`)
					).length
			)
			.toBeGreaterThan(start + cycle);
		await panel.getByRole('button', { name: 'Close workspace' }).click();
		await expect(panel).toHaveCount(0);
		await expect
			.poll(() => {
				const rows = records().filter(
					(row) => row.target.includes(`/browser/${id}/`) && row.ws_event
				);
				return (
					rows.filter((row) => row.ws_event === 'open').length -
					rows.filter((row) => row.ws_event === 'close').length
				);
			})
			.toBe(0);
		if (cycle < 19) {
			await page.getByRole('button', { name: 'Workspace Files', exact: true }).click();
			await expect(panel).toBeVisible();
		}
	}
	expect(errors).toEqual([]);
	await page.screenshot({
		path: `${evidence}/workspace-twenty-runtime-teardowns.png`,
		fullPage: true
	});
});

async function expectEntryBesideControls(page: Page, width: number) {
	const entry = await page
		.getByRole('button', { name: 'Workspace Files', exact: true })
		.boundingBox();
	const controls = await page.locator('button[aria-label="Controls"]').boundingBox();
	expect(entry).not.toBeNull();
	expect(controls).not.toBeNull();
	expect(
		Math.abs(entry!.y + entry!.height / 2 - (controls!.y + controls!.height / 2))
	).toBeLessThanOrEqual(1);
	expect(entry!.x).toBeGreaterThanOrEqual(0);
	expect(entry!.x + entry!.width).toBeLessThanOrEqual(controls!.x);
	expect(controls!.x + controls!.width).toBeLessThanOrEqual(width);
	const left = Math.max(0, entry!.x - 320);
	return { x: left, y: 0, width: width - left, height: controls!.y + controls!.height + 12 };
}

test('A-T07 navbar Workspace entry aligns with Controls, toggles on desktop and opens from the narrow navbar', async ({
	page
}) => {
	const id = await createScenarioChat(page, 'empty');
	const action = page.getByRole('button', { name: 'Workspace Files', exact: true });
	const panel = page.getByRole('region', { name: 'Workspace Files' });
	const desktop = page.viewportSize()!.width;
	for (const theme of ['light', 'dark']) {
		await page.evaluate((value) => localStorage.setItem('theme', value), theme);
		await page.goto(`/c/${id}`);
		await expect(page.locator('#chat-input')).toBeVisible();
		await expect(page.locator('html')).toHaveClass(new RegExp(theme));
		await expect(action).toHaveAttribute('aria-pressed', 'false');
		await expect(panel).toHaveCount(0);
		const closed = await expectEntryBesideControls(page, desktop);
		await page.screenshot({
			path: `${evidence}/workspace-nav-entry-closed-${theme}.png`,
			clip: closed,
			animations: 'disabled'
		});
		await action.click();
		await expect(panel).toBeVisible();
		await expect(action).toHaveAttribute('aria-pressed', 'true');
		const open = await expectEntryBesideControls(page, desktop);
		await page.screenshot({
			path: `${evidence}/workspace-nav-entry-open-${theme}.png`,
			clip: open,
			animations: 'disabled'
		});
		await action.click();
		await expect(panel).toHaveCount(0);
		await expect(action).toHaveAttribute('aria-pressed', 'false');
	}

	await page.setViewportSize({ width: 390, height: 844 });
	await page.goto(`/c/${id}`);
	await expect(page.locator('#chat-input')).toBeVisible();
	await expect(action).toBeVisible();
	await expectEntryBesideControls(page, 390);
	await page.screenshot({ path: `${evidence}/workspace-nav-entry-390.png`, fullPage: true });
	await page.locator('button[aria-label="Controls"]').click();
	const drawer = page.locator('.modal');
	await expect(drawer).toBeVisible();
	await drawer.getByRole('button', { name: 'Close', exact: true }).click();
	await expect(drawer).toHaveCount(0);
	await action.click();
	await expect(panel).toBeVisible();
	await page.screenshot({ path: `${evidence}/workspace-nav-entry-390-open.png`, fullPage: true });
	await panel.getByRole('button', { name: 'Close workspace' }).click();
	await expect(panel).toHaveCount(0);
	await expect(action).toBeVisible();
});

test('A-T01 positive control confirms credentials are observable on owner documents', async ({
	page
}) => {
	const id = context.chats.normal;
	const documents: boolean[] = [];
	page.on('request', (request) => {
		if (
			request.isNavigationRequest() &&
			request.resourceType() === 'document' &&
			new URL(request.url()).pathname === `/c/${id}`
		) {
			void request.allHeaders().then((headers) => documents.push(Boolean(headers.cookie)));
		}
	});
	await page.goto(`/c/${id}`);
	await expect(page.locator('#chat-pane')).toBeVisible();
	await expect.poll(() => documents).toContain(true);
});

test('workspace chrome fits Files themes and remaining-height runtime views', async ({ page }) => {
	const id = await createScenarioChat(page, 'normal');
	let releaseDescribe = () => {};
	const describing = new Promise<void>((resolve) => {
		releaseDescribe = resolve;
	});
	await page.route(`**/api/v1/ocu/workspaces/${id}`, async (route) => {
		await describing;
		await route.continue();
	});
	const desktop = page.viewportSize()!;
	const panel = page.getByRole('region', { name: 'Workspace Files' });
	try {
		// This check holds the first description to exercise opening during loading.
		await page.goto(`/c/${id}`);
		await expect(page.locator('#chat-pane')).toBeVisible();
		await page
			.getByRole('button', { name: 'Workspace Files', exact: true, pressed: false })
			.click();
		await expect(panel).toBeVisible();
		await expect(panel.getByRole('status')).toHaveText('Loading workspace files');
		await panel.screenshot({ path: `${evidence}/workspace-chrome-loading.png` });
	} finally {
		releaseDescribe();
	}
	await expect(panel.getByRole('button', { name: 'page.html', exact: true })).toBeVisible();
	for (const theme of ['light', 'dark']) {
		await page.evaluate((value) => localStorage.setItem('theme', value), theme);
		await page.reload();
		await expect(panel).toBeVisible();
		await expect(panel.getByRole('button', { name: 'page.html', exact: true })).toBeVisible();
		await expect(page.locator('html')).toHaveClass(new RegExp(theme));
		await panel.screenshot({
			path: `${evidence}/workspace-files-${theme}.png`,
			animations: 'disabled'
		});
		await expectHeaderRow(panel, 350);
		expect(await visibleLabels(panel)).toEqual(['Files']);
		await panel.locator('header').screenshot({
			path: `${evidence}/workspace-header-350-${theme}.png`,
			animations: 'disabled'
		});
	}
	let release = () => {};
	const held = new Promise<void>((resolve) => {
		release = resolve;
	});
	await page.route(`**/api/v1/ocu/workspaces/${id}/refresh`, async (route) => {
		await held;
		await route.continue();
	});
	const refresh = panel.getByRole('button', { name: 'Refresh workspace files' });
	try {
		await refresh.click();
		await expect(refresh).toBeDisabled();
		const motion = await refresh.locator('svg').evaluate((node) => {
			const style = getComputedStyle(node);
			return {
				name: style.animationName,
				duration: style.animationDuration,
				iterations: style.animationIterationCount
			};
		});
		expect(motion.name).not.toBe('none');
		expect(parseFloat(motion.duration)).toBeGreaterThan(0);
		expect(motion.iterations).toBe('infinite');
	} finally {
		release();
	}
	await expect(refresh).toBeEnabled();
	for (const view of ['Browser', 'Terminal']) {
		await panel.getByRole('button', { name: view, exact: true }).click();
		const frame = panel.locator(`iframe[title="Workspace ${view}"]`);
		await expect(frame).toBeVisible();
		await expect.poll(() => visibleLabels(panel)).toEqual([view]);
		await expectHeaderRow(panel, 350);
		const geometry = await frame.evaluate((node) => {
			const frame = node.getBoundingClientRect();
			const container = node.parentElement!;
			const bounds = container.getBoundingClientRect();
			const panel = node.closest('section')!.getBoundingClientRect();
			return {
				height: frame.height,
				gap: bounds.height - frame.height,
				fits:
					bounds.top >= panel.top &&
					bounds.bottom <= panel.bottom &&
					bounds.left >= panel.left &&
					bounds.right <= panel.right,
				overflow:
					container.scrollHeight > container.clientHeight ||
					container.scrollWidth > container.clientWidth
			};
		});
		expect(geometry.height).toBeGreaterThan(100);
		expect(geometry.gap).toBeLessThanOrEqual(2);
		expect(geometry.fits).toBe(true);
		expect(geometry.overflow).toBe(false);
		await panel.screenshot({ path: `${evidence}/workspace-chrome-${view.toLowerCase()}.png` });
	}

	await page.evaluate(() => localStorage.setItem('chatControlsSize', '600'));
	for (const theme of ['light', 'dark']) {
		await page.evaluate((value) => localStorage.setItem('theme', value), theme);
		await page.reload();
		await expect(page.locator('html')).toHaveClass(new RegExp(theme));
		await panel.getByRole('button', { name: 'Terminal', exact: true }).click();
		await expect(panel.locator('iframe[title="Workspace Terminal"]')).toBeVisible();
		await expect.poll(() => visibleLabels(panel)).toEqual(['Files', 'Browser', 'Terminal']);
		await expectHeaderRow(panel, 600);
		await panel.locator('header').screenshot({
			path: `${evidence}/workspace-header-600-${theme}.png`,
			animations: 'disabled'
		});
	}
	await measureHeaderThreshold(panel, `${evidence}/workspace-header-threshold.json`);

	await page.evaluate(() => localStorage.removeItem('chatControlsSize'));
	await page.setViewportSize({ width: 390, height: 844 });
	await openWorkspacePanel(page, id);
	await expectHeaderRow(panel, 390);
	await page.screenshot({ path: `${evidence}/workspace-header-390.png`, fullPage: true });

	await page.setViewportSize(desktop);
	await page.evaluate(() => localStorage.setItem('locale', 'zh-CN'));
	const zhPanel = await openWorkspacePanel(page, id, '工作区');
	await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN');
	await expectHeaderRow(zhPanel, 350);
	await zhPanel
		.locator('header')
		.screenshot({ path: `${evidence}/workspace-header-350-zh-CN.png` });
});
