import JSZip from 'jszip';
import { isDeepStrictEqual } from 'node:util';
import { readFileSync } from 'node:fs';
import * as path from 'node:path';
import {
	expect,
	type Response,
	type Browser,
	type BrowserContext,
	type Locator,
	type Page
} from '@playwright/test';
import { admin, openAuthenticatedPage, post, type Admin } from './ocu-auth';
import { context, evidence, recordsSince } from './ocu-fixtures';
import { hold } from './chat-send-fixtures';
import {
	addMember,
	cleanUp,
	collectErrors,
	createAgent,
	offerLlms,
	openMemberContext,
	publishLlm,
	runPrefix
} from './agent-fixtures';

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

export async function storedModel(api: Admin, id: string) {
	const path = `/api/v1/models/model?id=${encodeURIComponent(id)}`;
	return api.request.get(path, { headers: api.headers });
}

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

export async function readProviderConfig(api: Admin): Promise<unknown> {
	const result = await api.request.get('/openai/config', { headers: api.headers });
	expect(result.status()).toBe(200);
	return result.json();
}

async function restoreProvider(api: Admin, previous: unknown) {
	await post(api, '/openai/config/update', previous);
	// Compare in memory. A mismatch must not print either configuration.
	expect(isDeepStrictEqual(await readProviderConfig(api), previous), 'provider restored').toBe(
		true
	);
}

/** Point the OpenAI connection at the OCU stub provider; returns the previous config to restore. */
export async function enableStubProvider(api: Admin): Promise<unknown> {
	const previous = await readProviderConfig(api);
	try {
		await post(api, '/openai/config/update', {
			ENABLE_OPENAI_API: true,
			OPENAI_API_BASE_URLS: [`${context.stub}/v1`],
			OPENAI_API_KEYS: ['ocu-stub'],
			OPENAI_API_CONFIGS: {}
		});

		return previous;
	} catch (error) {
		// A committed update can lose its response before the caller gets a restore handle.
		await restoreProvider(api, previous);
		throw error;
	}
}

export function systemPromptRows(offset: number) {
	return recordsSince(offset).filter((row) => row.target.startsWith('/system-prompt?'));
}

export const VIDEO_SWITCH = '视频制作';
const FILTERS = [
	{ id: 'computer_use_filter', name: 'Computer Use Filter' },
	{ id: 'video_production_filter', name: VIDEO_SWITCH }
] as const;

export async function removeFixture(api: Admin, path: string) {
	const response = await api.request.delete(path, { headers: api.headers });
	expect(response.status(), path).toBe(200);
	expect(await response.json(), path).toBe(true);
}

type Filter = { id: string; meta: { description?: string } };

export async function filterRows(api: Admin): Promise<Filter[]> {
	const result = await api.request.get('/api/v1/functions/', { headers: api.headers });
	expect(result.status()).toBe(200);
	return result.json();
}

async function pinnedRows(api: Admin) {
	return (await filterRows(api)).filter((row) => FILTERS.some(({ id }) => row.id === id));
}

async function removePinnedFilters(api: Admin, owner: string) {
	// A create may have committed even without a receipt. Never delete a
	// different writer's filter if it raced the empty preflight.
	const rows = await pinnedRows(api);
	const removed = await Promise.allSettled(
		rows.map(async (row) => {
			if (row.meta.description !== owner) throw new Error('Filter ownership changed');
			await removeFixture(api, '/api/v1/functions/id/' + row.id + '/delete');
		})
	);
	const remaining = await pinnedRows(api);
	if (remaining.length || removed.some((result) => result.status === 'rejected'))
		throw new Error('Filter cleanup failed');
}

/** Install both pinned filters the way OCU's init does: create, then active and global. */
export async function withPinnedFilters(api: Admin, run: () => Promise<void>) {
	if ((await pinnedRows(api)).length) throw new Error('Pinned filter ID occupied');
	const owner = runPrefix('pinned');
	const previous = await enableStubProvider(api);
	try {
		for (const { id, name } of FILTERS) {
			await post(api, '/api/v1/functions/create', {
				id,
				name,
				content: readFileSync(context.filters[id], 'utf8'),
				meta: { description: owner }
			});

			expect((await post(api, `/api/v1/functions/id/${id}/toggle`)).is_active).toBe(true);
			expect((await post(api, `/api/v1/functions/id/${id}/toggle/global`)).is_global).toBe(true);
		}
		await post(api, '/api/v1/functions/id/computer_use_filter/valves/update', {
			ORCHESTRATOR_URL: context.stub,
			INJECT_SYSTEM_PROMPT: true
		});

		await run();
	} finally {
		try {
			await removePinnedFilters(api, owner);
		} finally {
			await restoreProvider(api, previous);
		}
	}
}

export const SAVE = '保存并更新';
export const UPDATE_PATH = '/api/v1/models/model/update';
type Row = { id: string; name: string };

export async function storedMeta(api: Admin, id: string) {
	const response = await storedModel(api, id);
	expect(response.status(), id).toBe(200);
	return (await response.json()).meta;
}

export const answered = (page: Page, path: string) =>
	page.waitForResponse(
		(response) =>
			new URL(response.url()).pathname === path && response.request().method() === 'POST'
	);

export async function pickNative(page: Page, skill: Row, excluded?: Row) {
	await page.getByRole('button', { name: '选择技能', exact: true }).click();
	const search = page.locator('#model-skills-selector-input');
	if (excluded) {
		await search.fill(excluded.name);
		await expect(page.getByText('没有找到技能', { exact: true })).toBeVisible();
		await expect(page.getByRole('button', { name: excluded.name, exact: true })).toHaveCount(0);
	}
	await search.fill(skill.name);
	const option = page.getByRole('button', { name: skill.name, exact: true });
	await expect(option).toBeVisible();
	await option.click();
	await expect(checked(page, skill.name)).toBeVisible();
}

/** Saves the agent editor and waits for the app's own redirect to the list. */
export async function saveAgent(page: Page, api: Admin, id: string) {
	const updated = answered(page, UPDATE_PATH);
	await page.getByRole('button', { name: SAVE, exact: true }).click();
	expect((await updated).status()).toBe(200);
	await page.waitForURL('**/workspace/models');
	return storedMeta(api, id);
}

export const checked = (page: Page, name: string) =>
	page.getByRole('checkbox', { name, exact: true, checked: true });

type Choice = { key: string; added: boolean; enabled: boolean };
export type BindingRows = {
	native: Choice & { name: string; is_active: boolean };
	uploaded: Choice & { owned: boolean; disabled: boolean };
};
export const centerPath = '/api/v1/skill-center/';
export async function bindingPages<K extends keyof BindingRows>(page: Page, kind: K) {
	const result: BindingRows[K][][] = [];
	for (const number of [1, 2]) {
		const answer = await page.request.get(centerPath + '?kind=' + kind + '&page=' + number);
		expect(answer.status()).toBe(200);
		result.push((await answer.json()).items);
	}
	return result;
}

export async function disableWorkspace(page: Page) {
	await page.route('**/api/config', async (route) => {
		const response = await route.fetch();
		const body = await response.json();
		body.features.enable_ocu_workspace = false;
		await route.fulfill({ response, json: body });
	});
}

export const packagePicker = (page: Page) =>
	page.getByRole('button', { name: '选择脚本包', exact: true });

export async function pickPackage(page: Page, key: string, status: string, label?: string) {
	await packagePicker(page).click();
	const input = page.locator('#model-packages-selector-input');
	const name = status + ' · ' + (label ? label + ' · ' + key : key);
	const button = page.getByRole('button', { name, exact: true });
	if (label) {
		await input.fill(label);
		await expect(button).toBeVisible();
	}
	await input.fill(key);
	await button.click();
	await expect(checked(page, name)).toBeVisible();
}

// A private agent starts with three readable dependencies. One is then
// deleted and another loses its grant. Only the administrator knows the new label.
export async function withLostPackages(
	page: Page,
	browser: Browser,
	run: (author: Page, owner: Admin, id: string, keys: string[]) => Promise<void>
) {
	const check = collectErrors(page);
	await openInChinese(page);
	const api = await admin(page);
	const id = runPrefix('lost');
	const model = id + '-base';
	const member = await addMember(api, id);
	const keys = ['removed', 'revoked', 'public'].map((suffix) => id + '-' + suffix);
	const [removed, revoked, available] = keys;
	const path = (key: string) => SKILLS_PATH + '/' + key;
	const agents: string[] = [],
		llms: string[] = [],
		packages: string[] = [];
	try {
		await publishLlm(api, model);
		llms.push(model);
		for (const key of keys) {
			await uploadRaw(api, await archive(key, '原脚本说明'));
			packages.push(key);
			await post(api, path(key) + '/access', {
				access_grants: [
					{
						principal_type: 'user',
						principal_id: key === available ? '*' : member.id,
						permission: 'read'
					}
				]
			});
		}
		const session = await openMemberContext(browser, member);
		try {
			const author = await session.newPage();
			author.setDefaultTimeout(15_000);
			const errors = collectErrors(author, [
				{ status: 400, path: '/api/v1/models/model/update', times: 1 }
			]);
			await offerLlms(author, [model]);
			await openInChinese(author);
			const owner = await admin(author);
			await createAgent(owner, {
				id,
				name: id,
				baseModelId: model,
				meta: { ocuSkills: keys, note: 'retained' }
			});
			agents.push(id);
			const deleted = await api.request.delete(path(removed), { headers: api.headers });
			expect(deleted.status()).toBe(200);
			expect(await deleted.json()).toBe(true);
			await post(api, path(revoked) + '/access', { access_grants: [] });
			await post(api, path(revoked) + '/display-name', { display_name: '撤权后私有标签' });
			await run(author, owner, id, keys);
			errors();
		} finally {
			try {
				// Saving returns to the list, which can still be reading the offered models.
				await Promise.all(session.pages().map((tab) => tab.unrouteAll({ behavior: 'wait' })));
			} finally {
				await session.close();
			}
		}
	} finally {
		try {
			const results = await Promise.allSettled(
				packages.map((key) => removeQuietly(api, path(key)))
			);
			expect(results.filter((result) => result.status === 'rejected')).toEqual([]);
		} finally {
			await cleanUp(api, { agents, llms, userId: member.id });
		}
	}
	check(0);
}

export async function checkPackageRefusal(
	author: Page,
	response: Response,
	id: string,
	[removed, revoked]: string[]
) {
	expect(response.status()).toBe(400);
	expect((await response.json()).detail).toEqual({
		code: 'agent_publish_blocked',
		message: expect.any(String),
		missing: [
			{ agent_id: id, kind: 'uploaded_skill', id: removed, owned: false, reason: 'not_found' },
			{ agent_id: id, kind: 'uploaded_skill', id: revoked, owned: false, reason: 'unpublished' }
		]
	});
	await expect(author.locator('[data-cy=publish-blocked-name]')).toHaveText([removed, revoked]);
}

export async function checkLostPackages(author: Page, [removed, revoked, available]: string[]) {
	await expect(checked(author, '可用 · ' + available)).toBeVisible();
	await expect(checked(author, '不可用 · ' + removed)).toBeVisible();
	await expect(checked(author, '不可用 · ' + revoked)).toBeVisible();
	await expect(author.getByText('撤权后私有标签', { exact: false })).toHaveCount(0);
	await packagePicker(author).click();
	await author.locator('#model-packages-selector-input').fill(revoked);
	await expect(author.getByText('未找到脚本包', { exact: true })).toBeVisible();
	await author.keyboard.press('Escape');
	await checked(author, '不可用 · ' + revoked).scrollIntoViewIfNeeded();
	await author.screenshot({
		path: evidence + '/agent-unavailable-packages.png',
		animations: 'disabled'
	});
}
