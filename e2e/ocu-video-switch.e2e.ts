import * as fs from 'node:fs';
import { expect, type Page } from '@playwright/test';
import { admin, openAuthenticatedPage, test, type Admin } from './ocu-auth';
import { context, evidence } from './ocu-fixtures';
import {
	STUB_MODEL as MODEL,
	VIDEO_SWITCH as SWITCH,
	systemPromptRows,
	withPinnedFilters
} from './ocu-skill-fixtures';

async function send(page: Page, text: string, reply: string) {
	const offset = fs.statSync(context.record).size;
	await page.locator('#chat-input').click();
	await page.keyboard.type(text);
	await page.locator('#send-message-button').click();
	await expect(page.locator('#messages-container').getByText(reply)).toBeVisible();
	return systemPromptRows(offset);
}

async function setSwitch(page: Page, on: boolean) {
	await page.locator('#integration-menu-button').click();
	// The menu row carries aria-pressed; the composer's chip for a selected filter has the same name.
	const toggle = page.locator('button[aria-pressed]').filter({ hasText: SWITCH });
	await expect(toggle).toBeVisible();
	await toggle.click();
	await expect(toggle).toHaveAttribute('aria-pressed', String(on));
	await expect(toggle.locator('[role="switch"]')).toHaveAttribute(
		'data-state',
		on ? 'checked' : 'unchecked'
	);
	return toggle;
}

/** Run one case against the stub provider and both filters, then leave the stack clean. */
async function withVideoStub(page: Page, run: (page: Page, api: Admin) => Promise<void>) {
	// Two real sends plus admin setup and cleanup outlast the 60 s default.
	test.setTimeout(120_000);
	const errors: string[] = [];
	page.on('pageerror', (error) => errors.push(String(error)));
	page.on('console', (message) => {
		if (message.type() === 'error') errors.push(message.text());
	});
	await openAuthenticatedPage(page);
	const api = await admin(page);
	await withPinnedFilters(api, () => run(page, api));
	expect(errors).toEqual([]);
}

test('video switch sends X-OCU-Features: video only while it is on', async ({ page }) => {
	await withVideoStub(page, exercise);
});

test('video switch turned on after the first reply reaches the next send', async ({ page }) => {
	await withVideoStub(page, async (page, api) => {
		await prepare(page, api);
		const off = await send(
			page,
			'Just answer in text',
			'Stub reply. Saw: OCU stub system prompt (features: none).'
		);
		expect(off).toHaveLength(1);
		expect(off[0]).toMatchObject({ token_ok: true, x_ocu_features: null });
		await expect(page).toHaveURL(/\/c\/[0-9a-f-]{36}$/);
		const chatId = new URL(page.url()).pathname.split('/').pop();
		await page.reload();
		await expect(page.locator('#chat-input')).toBeVisible();

		await setSwitch(page, true);
		await page.keyboard.press('Escape');
		const on = await send(
			page,
			'Now make a short video',
			'Stub reply. Saw: OCU stub system prompt (features: video).'
		);
		expect(on).toHaveLength(1);
		expect(on[0]).toMatchObject({ token_ok: true, x_ocu_features: 'video' });
		expect(new URL(on[0].target, context.stub).searchParams.get('chat_id')).toBe(chatId);
		await page.screenshot({ path: `${evidence}/ocu-video-switch-late.png`, fullPage: true });
	});
});

/** Check the installed filters, then open a new chat on the stub model. */
async function prepare(page: Page, api: Admin) {
	const models = await api.request.get('/api/models', { headers: api.headers });
	const model = (await models.json()).data.find((item: { id: string }) => item.id === MODEL);
	expect(model?.filters.map((item: { id: string }) => item.id)).toEqual([
		'video_production_filter'
	]);

	// A fresh load picks up the provider and filters; it may show the changelog again.
	await openAuthenticatedPage(page, `/?models=${MODEL}`);
	await expect(page.locator('#chat-input')).toBeVisible();
}

async function exercise(page: Page, api: Admin) {
	await prepare(page, api);
	const toggle = await setSwitch(page, true);
	await page.screenshot({ path: `${evidence}/ocu-video-switch-menu.png`, animations: 'disabled' });
	await page.keyboard.press('Escape');
	await expect(toggle).toBeHidden();

	const on = await send(
		page,
		'Make a short video',
		'Stub reply. Saw: OCU stub system prompt (features: video).'
	);
	await expect(page).toHaveURL(/\/c\/[0-9a-f-]{36}$/);
	const chatId = new URL(page.url()).pathname.split('/').pop();
	expect(on).toHaveLength(1);
	expect(on[0]).toMatchObject({ token_ok: true, x_ocu_features: 'video' });
	expect(new URL(on[0].target, context.stub).searchParams.get('chat_id')).toBe(chatId);

	await setSwitch(page, false);
	await page.keyboard.press('Escape');
	const off = await send(
		page,
		'Now just answer in text',
		'Stub reply. Saw: OCU stub system prompt (features: none).'
	);
	expect(off).toHaveLength(1);
	expect(off[0]).toMatchObject({ token_ok: true, x_ocu_features: null });
	expect(new URL(off[0].target, context.stub).searchParams.get('chat_id')).toBe(chatId);
	await page.screenshot({ path: `${evidence}/ocu-video-switch-chat.png`, fullPage: true });
}
