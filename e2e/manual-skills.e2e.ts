import { expect, type Page } from '@playwright/test';
import { test } from './ocu-auth';
import { afterPaint } from './agent-fixtures';
import {
	createChat,
	fixtures,
	MODEL,
	openNewChat,
	prompt,
	savedTurn,
	sendNow,
	sendLog,
	sendText,
	stopButton,
	stubSend,
	usableSkill
} from './chat-send-fixtures';

const path = '/api/v1/skill-center/';
const listing = (url: URL) => url.pathname === path && url.searchParams.get('usable') === 'true';
const badge = (page: Page) => page.getByRole('button', { name: 'Available Skills' });
const menu = (page: Page) => page.locator('#integration-menu-button');
const next = { ...usableSkill, key: 'next', name: 'Next skill' };
const both = [usableSkill.key, next.key];

async function setup(page: Page, filters = false, skillIds = both) {
	const state = { items: [usableSkill], failed: false };
	const info = {
		meta: {
			capabilities: { image_generation: false, code_interpreter: false, web_search: false },
			skillIds,
			defaultFilterIds: filters ? ['sample'] : []
		}
	};
	const fx = await stubSend(
		page,
		[MODEL, 'other'].map((id) => ({
			id,
			name: id,
			info,
			filters: filters ? [{ id: 'sample', name: 'Sample filter' }] : []
		}))
	);
	await page.route('**/api/v1/tools/*', (route) => route.fulfill({ json: [] }));
	await page.route(listing, (route) =>
		route.fulfill({
			json: state.failed ? {} : { items: state.items, total: state.items.length }
		})
	);
	return { state, fx };
}

test.afterEach(({ page }, info) => sendLog(page, info));

async function selected(page: Page, name: string) {
	await expect(badge(page)).toHaveText('1');
	await badge(page).click();
	const dialog = page.getByRole('dialog');
	await expect(dialog.getByText(name, { exact: true })).toBeVisible();
	await expect(dialog.getByText(name === next.name ? usableSkill.name : next.name)).toHaveCount(0);
	await page.keyboard.press('Escape');
}

async function holdRead(page: Page) {
	const reached = Promise.withResolvers<void>();
	const release = Promise.withResolvers<void>();
	await page.route(
		listing,
		async (route) => {
			reached.resolve();
			await release.promise;
			await route.fallback();
		},
		{ times: 1 }
	);
	return {
		reached: reached.promise,
		async release() {
			const response = page.waitForResponse((r) => listing(new URL(r.url())));
			release.resolve();
			await (await response).finished();
			await afterPaint(page);
		}
	};
}

async function releaseWithoutLogin(page: Page, release: () => Promise<void>) {
	const signIn = await page.evaluateHandle(() => {
		const original = localStorage.token;
		localStorage.removeItem('token');
		return () => localStorage.setItem('token', original);
	});
	try {
		await release();
	} finally {
		await signIn.evaluate((restore) => restore());
	}
}

async function finish(page: Page, index: number) {
	const fx = fixtures.get(page)!;
	await expect.poll(() => fx.bodies.length).toBe(index + 1);
	await fx.release(index);
	await stopButton(page).click();
	await expect(stopButton(page)).toBeHidden();
	return fx.bodies[index];
}

test('same-document draft and model changes recheck removed and newly eligible skills', async ({
	page
}) => {
	const { state } = await setup(page);
	const ids = await Promise.all(
		['First', 'Second'].map((name) => createChat(page, MODEL, {}, name))
	);
	await openNewChat(page, '/c/' + ids[0]);
	await selected(page, usableSkill.name);
	const origin = await page.evaluate(() => performance.timeOrigin);
	await page.evaluate(
		({ id, both }) =>
			sessionStorage.setItem(
				'chat-input-' + id,
				JSON.stringify({ prompt: 'restored text', selectedSkillIds: both })
			),
		{ id: ids[1], both }
	);
	state.items = [next];
	const sidebar = page.getByRole('button', { name: 'Open Sidebar' }).first();
	if (await sidebar.isVisible()) await sidebar.click();
	await page
		.locator('a[href="/c/' + ids[1] + '"]')
		.first()
		.click();
	await expect(page.locator('#chat-input')).toContainText('restored text');
	await selected(page, next.name);
	await sendText(page, 'after restore');
	expect(await finish(page, 0)).toMatchObject({ skill_ids: ['next'] });
	state.items = [usableSkill];
	await page.locator('#model-selector-model-button').click();
	await page.getByRole('option', { name: 'Select other model' }).click();
	await selected(page, usableSkill.name);
	expect(await page.evaluate(() => performance.timeOrigin)).toBe(origin);
	await sendText(page, 'after defaults');
	expect(await finish(page, 1)).toMatchObject({ skill_ids: [usableSkill.key], model: 'other' });
});

test('a concurrent menu refresh retains the current skill and filter snapshot', async ({
	page
}) => {
	await setup(page, true);
	await openNewChat(page);
	await expect(badge(page)).toHaveText('1');
	const held = await holdRead(page);
	await sendText(page, 'before filter edit');
	await held.reached;
	await menu(page).click();
	await expect(page.getByRole('button', { name: /^Skills\s*1/ })).toBeVisible();
	await page.getByRole('button', { name: 'Sample filter' }).click();
	await page.keyboard.press('Escape');
	await held.release();
	expect(await finish(page, 0)).toMatchObject({
		skill_ids: [usableSkill.key],
		filter_ids: ['sample']
	});
	await sendText(page, 'after filter edit');
	const body = await finish(page, 1);
	expect(body).toMatchObject({ skill_ids: [usableSkill.key] });
	expect(body).not.toHaveProperty('filter_ids');
});

test('temporary switch while checking skills releases the first message', async ({ page }) => {
	const { fx } = await setup(page);
	await openNewChat(page);
	await expect(badge(page)).toHaveText('1');
	const held = await holdRead(page);
	await sendText(page, 'retired first');
	await held.reached;
	await page.locator('#temporary-chat-button').click();
	await held.release();
	await expect(stopButton(page)).toBeHidden({ timeout: 3000 });
	expect(fx.bodies).toEqual([]);
	await sendText(page, 'temporary follow-up');
	expect(await finish(page, 0)).toMatchObject({ chat_id: expect.stringMatching(/^temporary:/) });
});

for (const action of ['multi', 'continue', 'regenerate']) {
	test('a login change ends an unsent ' + action + ' without posting', async ({ page }) => {
		const { fx } = await setup(page);
		const id = await createChat(page, MODEL, {}, action);
		await openNewChat(page, '/c/' + id);
		await expect(badge(page)).toHaveText('1');
		if (action === 'multi') {
			await page.locator('#model-selector-model-button').click();
			await page.getByRole('button', { name: 'Compare', exact: true }).click();
			await page.getByRole('option', { name: 'Select other model' }).click();
			await page.keyboard.press('Escape');
			await menu(page).click();
			await page.getByRole('button', { name: /^Skills\s*1/ }).click();
			await page.getByRole('button', { name: usableSkill.name }).click();
			await page.keyboard.press('Escape');
			await expect(badge(page)).toHaveText('1');
		}
		const held = await holdRead(page);
		if (action === 'multi') await sendText(page, 'both columns');
		if (action === 'continue') await page.locator('#continue-response-button').click();
		if (action === 'regenerate') {
			await page.getByLabel('Regenerate', { exact: true }).click();
			await page.getByRole('button', { name: 'Try Again' }).click();
		}
		await held.reached;
		await releaseWithoutLogin(page, held.release);
		await expect(stopButton(page)).toBeHidden({ timeout: 3000 });
		expect(fx.bodies).toEqual([]);
		if (action === 'multi')
			await expect(page.getByLabel('Regenerate', { exact: true })).toHaveCount(3);
		await sendText(page, 'after sign-in');
		expect(await finish(page, 0)).toMatchObject({ user_message: { content: 'after sign-in' } });
	});
}

test('stopping a pending continuation allows the same reply to continue again', async ({
	page
}) => {
	const { fx } = await setup(page);
	const id = await createChat(page, MODEL, {}, 'Continue');
	await openNewChat(page, '/c/' + id);
	await expect(badge(page)).toHaveText('1');
	const held = await holdRead(page);
	const more = page.locator('#continue-response-button');
	await more.click();
	await held.reached;
	await stopButton(page).click();
	await expect(stopButton(page)).toBeHidden({ timeout: 3000 });
	await held.release();
	expect(fx.bodies).toEqual([]);
	await more.click();
	expect(await finish(page, 0)).toMatchObject({
		assistant_message_id: 'a1',
		skill_ids: [usableSkill.key]
	});
	await sendText(page, 'next prompt');
	expect(await finish(page, 1)).not.toHaveProperty('assistant_message_id');
});

test('skills-only menu retries initial, menu and send failures, then hides on confirmed empty', async ({
	page
}) => {
	const { state } = await setup(page);
	state.failed = true;
	const initial = page.waitForResponse((r) => listing(new URL(r.url())));
	await openNewChat(page);
	await (await initial).finished();
	const origin = await page.evaluate(() => performance.timeOrigin);
	await expect(menu(page)).toBeVisible({ timeout: 3000 });
	await menu(page).click();
	const retry = page.getByRole('button', { name: /^Skills\s*Retry/ });
	await expect(retry).toBeVisible();
	state.failed = false;
	await retry.click();
	await expect(page.getByRole('button', { name: usableSkill.name })).toHaveAttribute(
		'aria-pressed',
		'true'
	);
	await page.keyboard.press('Escape');
	await expect(badge(page)).toHaveText('1');
	state.failed = true;
	await sendText(page, 'failed confirmation');
	expect(await finish(page, 0)).not.toHaveProperty('skill_ids');
	await expect(badge(page)).toHaveCount(0);
	state.failed = false;
	await menu(page).click();
	await expect(badge(page)).toHaveText('1');
	await page.keyboard.press('Escape');
	state.items = [];
	await menu(page).click();
	await expect(menu(page)).toHaveCount(0);
	expect(await page.evaluate(() => performance.timeOrigin)).toBe(origin);
});

async function visit(page: Page, id: string, title: string) {
	const sidebar = page.getByRole('button', { name: 'Open Sidebar' }).first();
	if (await sidebar.isVisible()) await sidebar.click();
	await page
		.locator('a[href="/c/' + id + '"]')
		.first()
		.click();
	await expect(page).toHaveURL('/c/' + id);
	await expect(page.locator('#message-a1')).toContainText('reply to ' + title);
}

async function stoppedReview(page: Page, continuation: boolean) {
	const { fx } = await setup(page, false, []);
	const [a, b] = await Promise.all(
		['Source', 'Elsewhere'].map((title) => savedTurn(page, title, true))
	);
	await openNewChat(page, '/c/' + a);
	await menu(page).click();
	await page.getByRole('button', { name: /^Skills\s*1/ }).click();
	await page.getByRole('button', { name: usableSkill.name }).click();
	await page.keyboard.press('Escape');
	await expect(badge(page)).toHaveText('1');
	const held = await holdRead(page);
	if (continuation) await page.locator('#continue-response-button').click();
	else await sendText(page, 'stopped before posting');
	await held.reached;
	await stopButton(page).click();
	await expect(stopButton(page)).toBeHidden();
	await sendText(page, 'queued for A');
	await expect(sendNow(page)).toBeVisible();
	await visit(page, b, 'Elsewhere');
	await expect(sendNow(page)).toBeHidden();
	expect(fx.bodies).toEqual([]);
	return { fx, a, held };
}

for (const mode of ['send', 'continuation']) {
	test(
		'a stopped skill check releases only its own queue after returning to A: ' + mode,
		async ({ page }) => {
			const { fx, a, held } = await stoppedReview(page, mode === 'continuation');
			await visit(page, a, 'Source');
			await expect(sendNow(page)).toBeVisible();
			expect(fx.bodies).toEqual([]);
			await held.release();
			await expect.poll(() => fx.bodies.map(prompt), { timeout: 3500 }).toEqual(['queued for A']);
			expect(await finish(page, 0)).toMatchObject({ chat_id: a });
			await expect(sendNow(page)).toBeHidden();
			expect(fx.bodies.map(prompt)).toEqual(['queued for A']);
		}
	);
}

test('a stopped skill check released in B leaves the queued prompt in A', async ({ page }) => {
	const { fx, a, held } = await stoppedReview(page, true);
	await held.release();
	expect(fx.bodies).toEqual([]);
	await visit(page, a, 'Source');
	expect(await finish(page, 0)).toMatchObject({ chat_id: a });
	expect(fx.bodies.map(prompt)).toEqual(['queued for A']);
});

test('a login change retires the queued prompt before its stopped skill check can wake A', async ({
	page
}) => {
	const { fx, a, held } = await stoppedReview(page, true);
	await visit(page, a, 'Source');
	await expect(sendNow(page)).toBeVisible();
	await releaseWithoutLogin(page, held.release);
	await expect(sendNow(page)).toBeHidden();
	expect(fx.bodies).toEqual([]);
	await sendText(page, 'new login prompt');
	expect(await finish(page, 0)).toMatchObject({ chat_id: a });
	expect(fx.bodies.map(prompt)).toEqual(['new login prompt']);
});

for (const action of ['status', 'account']) {
	test(
		'a same-login ' + action + ' refresh restores the visible skill before the next send',
		async ({ page }) => {
			await setup(page);
			await openNewChat(page);
			await expect(badge(page)).toHaveText('1');
			await page.locator('button[aria-label="User menu"]:visible').first().click();
			if (action === 'status') {
				await page.route('**/api/v1/users/user/status/update', (route) =>
					route.fulfill({ json: { status: true } })
				);
				await page.locator('.user-menu-status > button').click();
				await page.locator('#status-message').fill('Updating status');
			} else {
				await page.route('**/api/v1/auths/update/profile', (route) =>
					route.fulfill({ json: route.request().postDataJSON() })
				);
				await page.route('**/api/v1/users/user/variables/update', (route) =>
					route.fulfill({ json: { variables: {} } })
				);
				const lookup = page.waitForResponse('**/api/v1/auths/');
				await page.getByRole('menu').getByRole('button').first().click();
				await lookup;
				await expect(
					page.locator('#tab-account').getByRole('textbox', { name: 'Name', exact: true })
				).not.toHaveValue('');
			}
			const saved = page.waitForResponse('**/api/v1/auths/');
			const form = action === 'status' ? page.getByRole('dialog') : page.locator('#tab-account');
			await form.getByRole('button', { name: 'Save', exact: true }).click();
			await (await saved).finished();
			if (action === 'account') await page.keyboard.press('Escape');
			await afterPaint(page);
			await expect(badge(page)).toHaveText('1', { timeout: 3500 });
			await selected(page, usableSkill.name);
			await sendText(page, 'still selected');
			expect(await finish(page, 0)).toMatchObject({ skill_ids: [usableSkill.key] });
		}
	);
}

async function interruptContinuation(page: Page) {
	const { fx } = await setup(page);
	const [a, b] = await Promise.all(
		['Source', 'Elsewhere'].map((title) => savedTurn(page, title, true))
	);
	await openNewChat(page, '/c/' + a);
	await expect(badge(page)).toHaveText('1');
	await page.locator('#continue-response-button').click();
	await expect.poll(() => fx.bodies.length).toBe(1);
	await sendText(page, 'next in source');
	const stop = page.waitForResponse('**/api/tasks/chat/' + a + '/stop');
	await sendNow(page).click();
	expect((await stop).status()).toBe(200);
	await afterPaint(page);
	return { fx, a, b };
}

for (const before of [true, false]) {
	test(
		'delayed saved direct send stays in A across navigation, return before final stop: ' + before,
		async ({ page }) => {
			const { fx, a, b } = await interruptContinuation(page);
			await visit(page, b, 'Elsewhere');
			if (before) await visit(page, a, 'Source');
			expect(fx.bodies.slice(1).map(prompt)).toEqual([]);
			const stop = page.waitForResponse('**/api/tasks/chat/' + a + '/stop');
			await fx.release(0);
			expect((await stop).status()).toBe(200);
			if (!before) {
				await afterPaint(page);
				expect(fx.bodies.slice(1).map(prompt)).toEqual([]);
				await visit(page, a, 'Source');
			}
			expect(await finish(page, 1)).toMatchObject({ chat_id: a });
			expect(fx.bodies.slice(1).map(prompt)).toEqual(['next in source']);
		}
	);
}

test('delayed saved direct send cannot follow a user into another login', async ({ page }) => {
	const { fx } = await interruptContinuation(page);
	await releaseWithoutLogin(page, async () => {
		await fx.release(0);
		await afterPaint(page);
	});
	await expect(sendNow(page)).toBeHidden();
	expect(fx.log.map((e) => e.kind)).toEqual(['completion', 'stop-chat', 'answer']);
	await sendText(page, 'new login');
	expect(await finish(page, 1)).toMatchObject({ user_message: { content: 'new login' } });
});

test('delayed saved direct send can be removed during the hold', async ({ page }) => {
	const { fx, a } = await interruptContinuation(page);
	await sendNow(page).locator('../..').getByRole('button', { name: 'Delete' }).click();
	const stop = page.waitForResponse('**/api/tasks/chat/' + a + '/stop');
	await fx.release(0);
	expect((await stop).status()).toBe(200);
	await afterPaint(page);
	expect(fx.bodies.slice(1).map(prompt)).toEqual([]);
	await expect(sendNow(page)).toBeHidden();
});
