import JSZip from 'jszip';
import { readFileSync } from 'node:fs';
import * as path from 'node:path';
import { expect, type BrowserContext, type Locator, type Page } from '@playwright/test';
import { openAuthenticatedPage, post, type Admin } from './ocu-auth';
import { context, evidence } from './ocu-fixtures';
import { hold } from './chat-send-fixtures';
import { collectErrors } from './agent-fixtures';

// smoke/fixtures/ocu-invoice-builder.zip (sha256 d421e2f8c090b3cf6b43784077603066e39462964a6ef193b92fec7a2333080c)
// holds one SKILL.md named invoice-builder; it was built from the repo root with:
//   python3 -c "import zipfile; i = zipfile.ZipInfo('SKILL.md', date_time=(1980, 1, 1, 0, 0, 0)); i.compress_type = zipfile.ZIP_DEFLATED; i.external_attr = 0o100644 << 16; z = zipfile.ZipFile('smoke/fixtures/ocu-invoice-builder.zip', 'w'); z.writestr(i, '---\nname: invoice-builder\ndescription: Invoice builder, uploaded and deleted by the slash menu e2e case.\n---\nNo instructions.\n'); z.close()"
export const INVOICE_FIXTURE = path.resolve('smoke/fixtures/ocu-invoice-builder.zip');
export const INVOICE = 'invoice-builder';
const DEEP_LINK = '/?settings=admin%3Aocu-skills';
const PERSONAL_DEEP_LINK = '/?settings=ocu_skills';
export const SKILLS_PATH = '/api/v1/ocu/skills';
export const UPLOAD_PATH = `${SKILLS_PATH}/upload`;
// The OCU stub provider answers every completion with this reply (scripts/ocu_stub_model.py).
export const STUB_MODEL = 'ocu-stub-model';
export const STUB_REPLY = 'Stub reply. Saw: no OCU system prompt.';

export const byCy = (page: Page, cy: string) => page.locator(`[data-cy="${cy}"]`);

export async function checkRetiredSkillSettings(
	page: Page,
	role: 'admin' | 'user',
	workspace: boolean
) {
	const nav = page.locator('#settings-tabs-container');
	const tabs = nav.getByRole('tab');
	const database = nav.getByRole('tab', { name: '数据库', exact: true });
	const search = page.locator('#search-input-settings-modal');
	const general = nav.locator('[aria-controls="tab-general"]');
	for (const path of ['/?settings=general', PERSONAL_DEEP_LINK, DEEP_LINK]) {
		await page.goto(path);
		await expect(search).toBeVisible();
		await expect(general).toHaveAttribute('aria-selected', 'true');
		await expect(
			nav.locator('[aria-controls="tab-admin-ocu-skills"], [aria-controls="tab-ocu_skills"]')
		).toHaveCount(0);
		await expect(nav.getByRole('tab', { name: '工作区 Skills', exact: true })).toHaveCount(0);
		await expect(page.locator('[data-cy^="ocu-skills-"]')).toHaveCount(0);
		if (role === 'admin') {
			await expect(database).toBeVisible();
			await database.click();
			await expect(page.getByRole('heading', { name: '数据库', exact: true })).toBeVisible();
		} else {
			await expect(database).toHaveCount(0);
			await nav.locator('[aria-controls="tab-about"]').click();
			await expect(page.locator('#tab-about')).toBeVisible();
		}
		if (path === PERSONAL_DEEP_LINK && role === 'admin') {
			await general.click();
			await expect(general).toHaveAttribute('aria-selected', 'true');
			await adminScreenshot(
				page,
				workspace ? 'ocu-skills-personal-retired' : 'ocu-skills-workspace-off-deep-link'
			);
		}
		for (const term of ['skills', 'zip']) {
			await search.fill(term);
			await expect(page.getByText('未找到匹配项')).toBeVisible();
			await expect(tabs).toHaveCount(0);
			if (term === 'skills' && path === DEEP_LINK && role === 'admin')
				await adminScreenshot(
					page,
					workspace ? 'ocu-skills-admin-retired' : 'ocu-skills-workspace-off'
				);
			await search.fill('');
			await expect(general).toBeVisible();
		}
	}
}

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

/** Browser requests to the skill routes; page.request API calls never pass through the page. */
export function skillRequests(page: Page, native?: string) {
	const seen: string[] = [];
	page.on('request', (request) => {
		const { pathname, searchParams } = new URL(request.url());
		// Ignore normal native suggestions and the unfiltered skill total.
		const preference =
			pathname === '/api/v1/skill-center/' && searchParams.get('kind') === 'uploaded';
		if (preference || pathname.startsWith(SKILLS_PATH) || (native && pathname.startsWith(native)))
			seen.push(`${request.method()} ${pathname}`);
	});
	return seen;
}

export async function adminScreenshot(page: Page, name: string) {
	// Svelte animates the modal's inner panel, or the dialog itself for confirmation.
	const panel = page.locator('[role="dialog"].modal > div, [role="dialog"]:not(.modal)');
	if (await panel.count()) await expect(panel).toHaveCSS('opacity', '1');
	await page.screenshot({
		path: `${evidence}/${name}.png`,
		fullPage: true,
		animations: 'disabled'
	});
}

export const packageCard = (page: Page, key: string) => page.locator('#skill-item-uploaded-' + key);
export const packageManager = (page: Page) =>
	page.getByRole('button', { name: '管理 · 脚本包', exact: true });
export const accessButton = (row: Locator) =>
	row.getByRole('button', { name: '访问', exact: true });

// A grant save disables both entry points in its own center. A second tab of
// the same administrator can read while the committed response is in flight.
export async function overlapPackageAccess(page: Page, published: Locator, makePublic: boolean) {
	const reader = await page.context().newPage();
	const check = collectErrors(reader);
	const requests = skillRequests(reader);
	const committed = Promise.withResolvers<void>();
	const reply = Promise.withResolvers<void>();
	const path = SKILLS_PATH + '/' + INVOICE;
	const card = packageCard(page, INVOICE);
	const other = packageCard(reader, INVOICE);
	const otherPublished = other.getByRole('switch', { name: '发布', exact: true });
	const open = makePublic ? packageManager(reader) : accessButton(other);
	const origin = (tab: Page) => tab.evaluate(() => performance.timeOrigin);
	try {
		await reader.goto('/workspace/skills');
		await expect(otherPublished).toBeChecked({ checked: !makePublic });
		await expect(published).toBeChecked({ checked: !makePublic });
		const origins = await Promise.all([origin(page), origin(reader)]);
		await page.route(
			'**' + path + '/access',
			async (route) => {
				const response = await route.fetch();
				expect(response.status()).toBe(200);
				committed.resolve();
				await reply.promise;
				await route.fulfill({ response });
			},
			{ times: 1 }
		);
		await accessButton(card).click();
		const dialog = page.getByRole('dialog');
		await dialog.locator('select#models').selectOption(makePublic ? 'public' : 'private');
		await committed.promise;
		await dialog.getByRole('button').first().click();
		await expect(dialog).toHaveCount(0);
		await expect(accessButton(card)).toBeDisabled();
		await expect(packageManager(page)).toBeDisabled();

		// A real personal write wakes the reader's mounted center while its
		// management list or card access request is still waiting.
		const toggle = await hold(reader, path + '/toggle', 'POST');
		const read = await hold(reader, SKILLS_PATH + '/admin', 'GET');
		try {
			await other.getByRole('switch', { name: INVOICE, exact: true }).click();
			await toggle.reached;
			await open.click();
			await read.reached;
			const refreshed = reader.waitForResponse(
				(response) => new URL(response.url()).pathname === '/api/v1/skill-center/'
			);
			reply.resolve();
			await expect(published).toBeChecked({ checked: makePublic });
			toggle.release();
			expect((await refreshed).status()).toBe(200);
			await expect(otherPublished).toBeChecked({ checked: makePublic });
		} finally {
			toggle.release();
			read.release();
		}
		await expect(open).toBeEnabled();
		expect(requests.filter((request) => request.startsWith('POST'))).toEqual([
			'POST ' + path + '/toggle'
		]);
		expect(await Promise.all([origin(page), origin(reader)])).toEqual(origins);
		check(0);
	} finally {
		reply.resolve();
		await reader.close();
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

export async function uploadRaw(api: Admin, fixture: string | Buffer) {
	// Raw ZIP bytes: the `post` helper sends JSON.
	const uploaded = await api.request.post(UPLOAD_PATH, {
		data: typeof fixture === 'string' ? readFileSync(fixture) : fixture,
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
