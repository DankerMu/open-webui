import JSZip from 'jszip';
import { readFileSync } from 'node:fs';
import * as path from 'node:path';
import { expect, type BrowserContext, type Locator, type Page } from '@playwright/test';
import { openAuthenticatedPage, post, type Admin } from './ocu-auth';
import { context } from './ocu-fixtures';
import { hold } from './chat-send-fixtures';

// smoke/fixtures/ocu-invoice-builder.zip (sha256 d421e2f8c090b3cf6b43784077603066e39462964a6ef193b92fec7a2333080c)
// holds one SKILL.md named invoice-builder; it was built from the repo root with:
//   python3 -c "import zipfile; i = zipfile.ZipInfo('SKILL.md', date_time=(1980, 1, 1, 0, 0, 0)); i.compress_type = zipfile.ZIP_DEFLATED; i.external_attr = 0o100644 << 16; z = zipfile.ZipFile('smoke/fixtures/ocu-invoice-builder.zip', 'w'); z.writestr(i, '---\nname: invoice-builder\ndescription: Invoice builder, uploaded and deleted by the slash menu e2e case.\n---\nNo instructions.\n'); z.close()"
export const INVOICE_FIXTURE = path.resolve('smoke/fixtures/ocu-invoice-builder.zip');
export const INVOICE = 'invoice-builder';
export const DEEP_LINK = '/?settings=admin%3Aocu-skills';
export const PERSONAL_DEEP_LINK = '/?settings=ocu_skills';
export const SKILLS_PATH = '/api/v1/ocu/skills';
export const UPLOAD_PATH = `${SKILLS_PATH}/upload`;
// The OCU stub provider answers every completion with this reply (scripts/ocu_stub_model.py).
export const STUB_MODEL = 'ocu-stub-model';
export const STUB_REPLY = 'Stub reply. Saw: no OCU system prompt.';

export const byCy = (page: Page, cy: string) => page.locator(`[data-cy="${cy}"]`);

export async function openReader(context: BrowserContext) {
	await context.addInitScript(() => localStorage.setItem('locale', 'zh-CN'));
	const reader = await context.newPage();
	reader.setDefaultTimeout(15_000);
	await reader.route('**/api/v1/auths/', async (route) => {
		const response = await route.fetch();
		const session = await response.json();
		session.permissions.workspace = {};
		await route.fulfill({ response, json: session });
	});
	return reader;
}

// Return a committed settings write while a different access read occupies the center.
export async function overlapPackageAccess(
	page: Page,
	open: Locator,
	published: Locator,
	makePublic: boolean
) {
	await page.goto('/workspace/skills' + new URL(DEEP_LINK, page.url()).search);
	await expect(published).toBeChecked({ checked: !makePublic });
	await byCy(page, 'ocu-skills-access-' + INVOICE).click();
	const dialog = page.getByRole('dialog');
	const committed = Promise.withResolvers<void>();
	const reply = Promise.withResolvers<void>();
	const path = SKILLS_PATH + '/' + INVOICE + '/access';
	await page.route(
		'**' + path,
		async (route) => {
			const response = await route.fetch();
			expect(response.status()).toBe(200);
			committed.resolve();
			await reply.promise;
			await route.fulfill({ response });
		},
		{ times: 1 }
	);
	try {
		await dialog
			.last()
			.locator('select#models')
			.selectOption(makePublic ? 'public' : 'private');
		await committed.promise;
		await dialog.last().getByRole('button').first().click();
		await expect(dialog.locator('select#models')).toHaveCount(0);
		await page.keyboard.press('Escape');
		await expect(dialog).toHaveCount(0);
		await expect(byCy(page, 'ocu-skills-access-' + INVOICE)).toHaveCount(0);
		const read = await hold(page, SKILLS_PATH + '/admin', 'GET');
		try {
			await open.click();
			await read.reached;
			const refreshed = page.waitForResponse(
				(response) => new URL(response.url()).pathname === '/api/v1/skill-center/'
			);
			reply.resolve();
			expect((await refreshed).status()).toBe(200);
		} finally {
			read.release();
		}
		await expect(open).toBeEnabled();
		await expect(published).toBeChecked({ checked: makePublic });
	} finally {
		reply.resolve();
	}
}

export async function archive(name: string, description: string) {
	return new JSZip()
		.file('SKILL.md', `---\nname: ${name}\ndescription: ${description}\n---\n# Instructions`)
		.generateAsync({ type: 'nodebuffer' });
}

/** Sign in, switch to Chinese on `/` and reload; a deep link must come after the reload. */
export async function openInChinese(page: Page) {
	await openAuthenticatedPage(page);
	await page.evaluate(() => localStorage.setItem('locale', 'zh-CN'));
	await page.reload();
	await expect(page.locator('#chat-input')).toBeVisible();
}

export async function removeQuietly(api: Admin, url: string) {
	const response = await api.request.delete(url, { headers: api.headers });
	expect([200, 404], url).toContain(response.status());
}

/**
 * Close the page before the cleanup deletes a chat it has open (#1183): a save or tag request
 * still in flight would otherwise be answered 401 and logged as a console error of the case.
 * After `close()` Playwright emits no event of the page; `page.request` stays usable. A case
 * that failed before this cleanup keeps its trace, but its failure screenshot is skipped.
 */
export async function leaveChat(page: Page) {
	await page.close();
}

export async function uploadRaw(api: Admin, fixture: string) {
	// Raw ZIP bytes: the `post` helper sends JSON.
	const uploaded = await api.request.post(UPLOAD_PATH, {
		data: readFileSync(fixture),
		headers: { ...api.headers, 'Content-Type': 'application/zip' }
	});
	expect(uploaded.status()).toBe(200);
}

/** Point the OpenAI connection at the OCU stub provider; returns the previous config to restore. */
export async function enableStubProvider(api: Admin): Promise<unknown> {
	const response = await api.request.get('/openai/config', { headers: api.headers });
	expect(response.status()).toBe(200);
	const previous = await response.json();
	await post(api, '/openai/config/update', {
		ENABLE_OPENAI_API: true,
		OPENAI_API_BASE_URLS: [`${context.stub}/v1`],
		OPENAI_API_KEYS: ['ocu-stub'],
		OPENAI_API_CONFIGS: {}
	});
	return previous;
}
