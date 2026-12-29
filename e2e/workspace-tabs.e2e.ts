import { expect, type Page, type Request } from '@playwright/test';
import * as fs from 'node:fs';
import { admin, openAuthenticatedPage, post, test, type Admin } from './ocu-auth';
import {
	addMember,
	addSkill,
	afterPaint,
	cleanUp,
	collectErrors,
	createAgent,
	expectListed,
	offerLlms,
	openMemberContext,
	refuseFirstWrite,
	runPrefix
} from './agent-fixtures';

// Workspace tabs (openspec/specs/webui-workspace-tabs/spec.md).
// The seeded admin walks the tab bar in zh-CN; an API-made role-`user` account is refused /workspace/prompts.
process.env.SEED_EMAIL ??= 'admin@harness.local';
process.env.SEED_PASSWORD ??= 'harness-admin-pw';
const BASE_URL = process.env.BASE_URL ?? 'http://localhost:5173';
const evidence = '.run/ui-evidence';
fs.mkdirSync(evidence, { recursive: true });

// Labels: zh-CN values of the keys Agents, Skills, Knowledge, Prompts, Tools.
const TABS = [
	['models', '智能体'],
	['skills', '技能'],
	['knowledge', '知识库'],
	['prompts', '提示词'],
	['tools', '工具']
] as const;

const tab = (page: Page, id: string) => page.locator(`a[data-workspace-tab="${id}"]`);
const label = (page: Page, id: string) => tab(page, id).locator('span').first();

// The request the workspace layout makes for the tab count (workspace/+layout.svelte).
async function customModelTotal(api: Admin) {
	const response = await api.request.get('/api/v1/models/list?page=1', { headers: api.headers });
	expect(response.status()).toBe(200);
	return (await response.json()).total as number;
}

// formatNumber of src/lib/utils/index.ts, which the tab uses; that module does not load in Node.
const formatCount = (count: number) =>
	new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 })
		.format(count)
		.toLowerCase();

const skillRow = (page: Page, id: string) => page.locator(`[id="skill-item-native-${id}"]`);

test('route /workspace/skills keeps online editing without list file actions', async ({ page }) => {
	// The list and both editor routes can all be cold on a fresh CI worker.
	test.setTimeout(90_000);
	const check = collectErrors(page);
	await openAuthenticatedPage(page);
	await page.evaluate(() => localStorage.setItem('locale', 'zh-CN'));
	const api = await admin(page);
	const skill = { id: runPrefix('skill'), name: '整理会议纪要' };
	await addSkill(api, skill);
	try {
		await page.goto('/workspace/skills');
		const list = page.locator('#workspace-container');
		await expect(list.getByText(`/${skill.id}`, { exact: true })).toBeVisible();
		await expect(list.getByRole('button', { name: '技能菜单' })).toHaveCount(0);
		const row = skillRow(page, skill.id);
		await expect(row).toBeVisible();
		const nav = page.locator('nav').filter({ has: tab(page, 'skills') });
		const create = nav.getByRole('button', { name: '创建', exact: true });
		await expect(create).toBeVisible();
		expect.soft(await nav.locator('button[aria-label="打开创建菜单"]').count()).toBe(0);
		await expect(page.getByText(/^(导入|导出) JSON$/)).toHaveCount(0);
		expect.soft(await list.locator('input[type=file]').count()).toBe(0);

		const effects: string[] = [];
		page.on('filechooser', () => effects.push('chooser'));
		page.on('download', () => effects.push('download'));
		page.on('request', (request) => {
			const path = new URL(request.url()).pathname;
			if (
				path.startsWith('/api/v1/skills/') &&
				(request.method() !== 'GET' || path.endsWith('/export'))
			)
				effects.push(path);
		});
		await row.evaluate((target, skill) => {
			const files = [
				new File([JSON.stringify([{ ...skill, content: 'Dropped' }])], 'skills.json', {
					type: 'application/json'
				}),
				new File(['---\nname: dropped\n---\nDropped'], 'SKILL.md', { type: 'text/markdown' })
			];
			for (const file of files) {
				const dataTransfer = new DataTransfer();
				dataTransfer.items.add(file);
				for (const event of ['dragenter', 'dragover', 'drop'])
					target.dispatchEvent(
						new DragEvent(event, { bubbles: true, cancelable: true, dataTransfer })
					);
			}
		}, skill);
		await expect(row.getByRole('button', { name: /复制|导出/ })).toHaveCount(0);
		for (const name of ['编辑', '删除'])
			await expect(row.getByRole('button', { name, exact: true })).toBeVisible();
		await expect(page).toHaveURL(/\/workspace\/skills$/);
		expect(await page.evaluate(() => sessionStorage.getItem('skill'))).toBeNull();
		await page.screenshot({ path: `${evidence}/workspace-skills.png` });
		await row.getByRole('button', { name: '编辑', exact: true }).click();
		await expect(page).toHaveURL(`${BASE_URL}/workspace/skills/edit?id=${skill.id}`);
		const name = page.getByRole('textbox', { name: '技能名称' });
		await expect(name).toHaveValue(skill.name);
		await tab(page, 'skills').click();
		await expect(row).toBeVisible();
		await create.click();
		await expect(page).toHaveURL(/\/workspace\/skills\/create$/);
		await expect(name).toHaveValue('');
		await page
			.getByRole('textbox', { name: '技能说明' })
			.fill('---\nname: daily-notes\n---\nNotes');
		await expect(name).toHaveValue('Daily Notes');
		expect(effects).toEqual([]);
		check(0);
	} finally {
		await cleanUp(api, { skills: [skill.id] });
	}
});

test('route /workspace/skills gates management and confirms deletion even with Shift', async ({
	page,
	browser
}) => {
	test.setTimeout(120_000);
	const check = collectErrors(page);
	await openAuthenticatedPage(page);
	const api = await admin(page);
	const prefix = runPrefix('manage');
	const read = `${prefix}-read`;
	const write = `${prefix}-write`;
	const path = `/api/v1/skills/id/${write}`;
	const member = await addMember(api, prefix, '技能协作者');
	const skills: string[] = [];
	try {
		for (const [id, name] of [
			[read, '费用报销'],
			[write, '出差申请']
		]) {
			await addSkill(api, { id, name });
			skills.push(id);
			await post(api, `/api/v1/skills/id/${id}/access/update`, {
				access_grants: (id === read ? ['read'] : ['read', 'write']).map((permission) => ({
					principal_type: 'user',
					principal_id: member.id,
					permission
				}))
			});
		}
		const stored = async () => {
			const response = await api.request.get(path, { headers: api.headers });
			expect(response.status()).toBe(200);
			return response.json();
		};
		const original = await stored();
		const context = await openMemberContext(browser, member);
		try {
			await context.addInitScript(() => localStorage.setItem('locale', 'zh-CN'));
			const editor = await context.newPage();
			const errors = collectErrors(editor, [
				{ path: `${path}/toggle`, status: 400, times: 1 },
				{ path: `${path}/delete`, status: 400, times: 1 }
			]);
			const deletes: string[] = [];
			editor.on('request', (request) => {
				if (request.method() === 'DELETE') deletes.push(new URL(request.url()).pathname);
			});
			await editor.goto('/workspace/skills');
			await expect(editor.getByText('费用报销', { exact: true })).toBeVisible();
			await expect(editor.getByRole('button', { name: /费用报销/ })).toHaveCount(0);
			const reader = skillRow(editor, read);
			await expect(reader.getByText('只读')).toBeVisible();
			await expect(reader.locator('button, a, [tabindex="0"]')).toHaveCount(2);
			await expect(reader.getByRole('button', { name: '下载', exact: true })).toBeVisible();
			await expect(reader.getByRole('button', { name: '添加', exact: true })).toBeVisible();
			await reader.click();
			await reader.dispatchEvent('keydown', { key: 'Enter' });
			const row = skillRow(editor, write);
			const active = row.getByRole('switch', { name: '已启用' });
			const remove = row.getByRole('button', { name: '删除' });
			await expect(active).toBeChecked();
			await editor.screenshot({ path: `${evidence}/skill-management.png`, animations: 'disabled' });
			await row.click({ modifiers: ['Shift'] });
			await expect(editor).toHaveURL(`${BASE_URL}/workspace/skills`);

			const held = Promise.withResolvers<void>();
			const refused = await refuseFirstWrite(
				editor,
				'POST',
				`${path}/toggle`,
				'切换失败',
				held.promise
			);
			let refresh: Request | undefined;
			let stage = 'waiting for toggle 400';
			editor.on('response', (response) => {
				if (refused(response.request()) && response.status() === 400)
					stage = 'waiting for list GET';
				if (response.request() === refresh) stage = `list HTTP ${response.status()}`;
			});
			editor.on('request', (request) => {
				if (stage !== 'waiting for list GET' || request.method() !== 'GET') return;
				const url = new URL(request.url());
				url.searchParams.sort();
				if (url.href !== `${BASE_URL}${listPath}?page=1&view=all`) return;
				refresh = request;
				stage = 'waiting for list response';
			});
			editor.on('requestfinished', (request) => {
				if (request === refresh && stage === 'list HTTP 200') stage = 'list complete';
			});
			editor.on('requestfailed', (request) => {
				if (request === refresh) stage = 'list request failed';
			});
			try {
				await active.click();
				await expect(active).toBeDisabled();
			} finally {
				held.resolve();
			}
			await expect(editor.getByText('切换失败', { exact: true })).toBeVisible();
			await expect.poll(() => stage, { message: 'rejected toggle refresh' }).toBe('list complete');
			await expect(active, 'rejected toggle restores the checked switch').toBeChecked();
			for (const enabled of [false, true]) {
				const response = editor.waitForResponse(`**${path}/toggle`);
				await active.click();
				expect((await response).status()).toBe(200);
				await expect(active).toBeChecked({ checked: enabled });
				expect((await stored()).is_active).toBe(enabled);
				if (enabled) continue;
				await row.getByRole('button', { name: '编辑' }).click();
				await editor.getByRole('textbox', { name: '技能名称' }).fill('差旅申请');
				await editor.getByRole('button', { name: '保存', exact: true }).click();
				await expect(editor.getByText('技能更新成功')).toBeVisible();
				expect(await stored()).toMatchObject({
					name: '差旅申请',
					is_active: false,
					user_id: original.user_id
				});
				await tab(editor, 'skills').click();
				await expect(active).not.toBeChecked();
			}

			const installed = await editor.request.put(`/api/v1/skill-center/native/${write}/install`, {
				data: { added: true }
			});
			expect(await installed.json()).toMatchObject({ key: write, added: true });
			const beforeCancel = await stored();
			const dialog = editor.getByRole('dialog', { name: '要删除此技能吗？' });
			await expect(editor.getByText('技能更新成功')).toBeHidden();
			await remove.click({ modifiers: ['Shift'] });
			await expect(dialog).toContainText('差旅申请');
			await expect(dialog).toHaveCSS('opacity', '1');
			await editor.screenshot({ path: `${evidence}/skill-delete.png`, animations: 'disabled' });
			await dialog.getByRole('button', { name: '取消' }).click();
			await expect(dialog).toBeHidden();
			expect(deletes).toEqual([]);
			expect(await stored()).toEqual(beforeCancel);
			const mine = await editor.request.get('/api/v1/skill-center/?kind=native&view=mine');
			expect((await mine.json()).items).toContainEqual(
				expect.objectContaining({ key: write, added: true })
			);
			await refuseFirstWrite(editor, 'DELETE', `${path}/delete`, '删除失败');
			await remove.click();
			await dialog.getByRole('button', { name: '确认' }).click();
			await expect(editor.getByText('删除失败', { exact: true })).toBeVisible();
			await expect(editor.getByText('技能删除成功')).toHaveCount(0);
			expect(await stored()).toEqual(beforeCancel);
			expect(deletes.splice(0)).toEqual([`${path}/delete`]);
			await remove.click();
			await dialog.getByRole('button', { name: '确认' }).click();
			await expect(editor.getByText('技能删除成功')).toBeVisible();
			skills.pop();
			await editor.reload();
			await expect(reader).toBeVisible();
			await expect(row).toHaveCount(0);
			expect(deletes).toEqual([`${path}/delete`]);
			expect((await api.request.get(path, { headers: api.headers })).status()).toBe(404);
			errors();
		} finally {
			await context.close();
		}
	} finally {
		await cleanUp(api, { skills, userId: member.id });
	}
	check(0);
});

const listPath = '/api/v1/skill-center/';
const skillSearch = (page: Page) => page.getByRole('textbox', { name: '搜索技能' });

test('route /workspace/skills discards a search that read the state before the toggle', async ({
	page
}) => {
	test.setTimeout(90_000);
	const check = collectErrors(page);
	await openAuthenticatedPage(page);
	await page.evaluate(() => localStorage.setItem('locale', 'zh-CN'));
	const api = await admin(page);
	const id = runPrefix('racing');
	const second = `${id}-later`;
	const skills: string[] = [];
	const commit = Promise.withResolvers<void>();
	const release = Promise.withResolvers<void>();
	try {
		await addSkill(api, { id, name: id });
		skills.push(id);
		await page.goto('/workspace/skills');
		const toggle = skillRow(page, id).getByRole('switch', { name: '已启用', exact: true });
		const post = `**/api/v1/skills/id/${id}/toggle`;
		await page.route(post, async (route) => {
			await commit.promise;
			await route.continue();
		});
		const snapshot = Promise.withResolvers<void>();
		const matches = (url: URL) => url.pathname === listPath && url.searchParams.get('query') === id;
		await page.route(
			matches,
			async (route) => {
				const response = await route.fetch();
				expect(await response.json()).toMatchObject({
					items: [{ kind: 'native', key: id, is_active: true }],
					total: 1
				});
				snapshot.resolve();
				await release.promise;
				await route.fulfill({ response });
			},
			{ times: 1 }
		);
		const started = page.waitForRequest(post);
		await toggle.click();
		await started;
		await skillSearch(page).fill(id);
		await snapshot.promise;
		await addSkill(api, { id: second, name: second });
		skills.push(second);
		// Parallel specs add other rows. The current unfiltered response is the tab's oracle.
		const unfiltered = page.waitForResponse(
			(response) => {
				const url = new URL(response.url());
				return (
					url.pathname === listPath &&
					url.searchParams.get('view') === 'all' &&
					!url.searchParams.has('kind') &&
					!url.searchParams.has('query')
				);
			},
			{ timeout: 15_000 }
		);
		commit.resolve();
		const expectedTotal = (await (await unfiltered).json()).total;
		expect(expectedTotal).toBeGreaterThanOrEqual(2);
		await expect(skillRow(page, second)).toBeVisible();
		await expect(toggle).toBeEnabled();
		await expect(toggle).not.toBeChecked();
		const late = page.waitForResponse((response) => matches(new URL(response.url())));
		release.resolve();
		await (await late).finished();
		await afterPaint(page);
		await expect(toggle).not.toBeChecked();
		await expect(skillRow(page, second)).toBeVisible();
		await expect(tab(page, 'skills').locator('span').nth(1)).toHaveText(formatCount(expectedTotal));
		const stored = await api.request.get(`/api/v1/skills/id/${id}`, { headers: api.headers });
		expect((await stored.json()).is_active).toBe(false);
		check(0);
	} finally {
		commit.resolve();
		release.resolve();
		await cleanUp(api, { skills });
	}
});

test('route /workspace/skills retries only the read after a committed toggle and a failed refresh', async ({
	page
}) => {
	test.setTimeout(90_000);
	const id = runPrefix('uncertain');
	const path = `/api/v1/skills/id/${id}/toggle`;
	const check = collectErrors(page, [
		{ path, status: 400, times: 1 },
		{ path: listPath, status: 400, times: 1, clientLog: false }
	]);
	await openAuthenticatedPage(page);
	await page.evaluate(() => localStorage.setItem('locale', 'zh-CN'));
	const api = await admin(page);
	await addSkill(api, { id, name: id });
	try {
		await page.goto('/workspace/skills');
		const toggle = skillRow(page, id).getByRole('switch', { name: '已启用', exact: true });
		await expect(toggle).toBeChecked();
		let writes = 0;
		await page.route(`**${path}`, async (route) => {
			writes++;
			const response = await route.fetch();
			expect(await response.json()).toMatchObject({ id, is_active: false });
			await route.fulfill({ status: 400, json: { detail: { message: '无法确认保存结果' } } });
		});
		await page.route(
			(url) => url.pathname === listPath && !url.searchParams.has('kind'),
			(route) => route.fulfill({ status: 400, json: { detail: { message: '读取失败' } } }),
			{ times: 1 }
		);
		await toggle.click();
		await expect(page.getByText('无法确认保存结果')).toBeVisible();
		const retry = page.getByRole('button', { name: '重试', exact: true });
		await expect(retry).toBeVisible();
		await expect(toggle).toHaveCount(0);
		await retry.click();
		await expect(toggle).toBeEnabled();
		await expect(toggle).not.toBeChecked();
		expect(writes).toBe(1);
		check();
	} finally {
		await cleanUp(api, { skills: [id] });
	}
});

test('route /workspace/skills sends only view, search and page, and recovers the last page after one delete per confirmation', async ({
	page
}) => {
	test.setTimeout(120_000);
	const refused: { path: string; status: number; times: number }[] = [];
	const check = collectErrors(page, refused);
	await openAuthenticatedPage(page);
	await page.evaluate(() => {
		localStorage.setItem('locale', 'zh-CN');
		localStorage.setItem('workspaceViewOption', 'created');
	});
	const api = await admin(page);
	const prefix = runPrefix('pages');
	const queries: URLSearchParams[] = [];
	page.on('request', (request) => {
		const url = new URL(request.url());
		if (url.pathname === listPath && !url.searchParams.has('kind')) queries.push(url.searchParams);
	});
	const expectQuery = (number: number, query?: string) => {
		const params = queries.at(-1)!;
		expect(params.getAll('view')).toEqual(['all']);
		expect(params.getAll('page')).toEqual([String(number)]);
		expect(params.getAll('query')).toEqual(query ? [query] : []);
	};
	const skills = new Set<string>();
	const add = async (index: number) => {
		const id = `${prefix}-${index}`;
		await addSkill(api, { id, name: id });
		skills.add(id);
	};
	const rows = page.locator(`[id^="skill-item-native-${prefix}"]`);
	const filteredList = () =>
		page.waitForResponse(
			(response) => {
				const url = new URL(response.url());
				return url.pathname === listPath && url.searchParams.get('query') === prefix;
			},
			{ timeout: 20_000 }
		); // Leave time for the 30 owned rows to be cleaned up on failure.
	const searchLast = async () => {
		const filtered = filteredList();
		await skillSearch(page).fill(prefix);
		expect((await (await filtered).json()).total).toBe(31);
		await expect(rows).toHaveCount(30);
		expectQuery(1, prefix);
		await page.getByRole('button', { name: 'Page 2', exact: true }).click();
		await expect(rows).toHaveCount(1);
		expectQuery(2, prefix);
	};
	const deletes: string[] = [];
	page.on('request', (request) => {
		if (request.method() === 'DELETE') deletes.push(new URL(request.url()).pathname);
	});
	// Keep interception stable while each DELETE immediately triggers the list GET.
	let confirmation: { id: string; outcome: string };
	await page.route(`**/api/v1/skills/id/${prefix}-*/delete`, async (route) => {
		const { id, outcome } = confirmation;
		expect(new URL(route.request().url()).pathname).toBe(`/api/v1/skills/id/${id}/delete`);
		if (outcome !== 'refused') {
			const response = await route.fetch();
			expect(await response.json()).toBe(true);
			skills.delete(id);
			if (outcome === 'success') return route.fulfill({ response });
		}
		await route.fulfill({ status: 400, json: { detail: { message: outcome } } });
	});
	try {
		for (let i = 0; i < 31; i++) await add(i);
		await page.goto('/workspace/skills');
		const list = page.locator('#workspace-container');
		await expect(list.locator('[id^="skill-item-"]')).toHaveCount(30);
		expectQuery(1);
		await expect(list.getByRole('tab', { name: '全部', exact: true })).toHaveAttribute(
			'aria-selected',
			'true'
		);
		await expect(list.getByText(/^(由您创建|已共享给您)$/)).toHaveCount(0);
		await expect(list.getByRole('button', { name: '全部', exact: true })).toHaveCount(0);
		expect.soft(await list.getByRole('button', { name: /^(标题|更新于)$/ }).count()).toBe(0);
		await searchLast();
		await page.screenshot({ path: `${evidence}/skill-search.png` });
		await skillSearch(page).fill(`${prefix}-absent`);
		await expect(page.getByText('没有找到技能', { exact: true })).toBeVisible();
		await expect(list.getByText(/过滤器/)).toHaveCount(0);
		expectQuery(1, `${prefix}-absent`);
		await searchLast();
		await page.getByRole('button', { name: '清空搜索内容' }).click();
		await expect(skillSearch(page)).toHaveValue('');
		await expect(page.locator('[id^="skill-item-"]')).toHaveCount(30);
		expectQuery(1);
		expect(await page.evaluate(() => localStorage.getItem('workspaceViewOption'))).toBe('created');
		await searchLast();
		for (const outcome of ['refused', 'success', 'lost']) {
			if (outcome === 'lost') {
				await add(31);
				await page.goto('/workspace/skills');
				await searchLast();
			}
			const id = (await rows.getAttribute('id'))!.slice('skill-item-native-'.length);
			expect(skills.has(id)).toBe(true);
			const path = `/api/v1/skills/id/${id}/delete`;
			if (outcome !== 'success') {
				const declared = refused.find((item) => item.path === path);
				if (declared) declared.times++;
				else refused.push({ path, status: 400, times: 1 });
			}
			confirmation = { id, outcome };
			await rows.getByRole('button', { name: '删除' }).click();
			const refreshed = filteredList();
			await page.getByRole('dialog').getByRole('button', { name: '确认' }).click();
			expect((await (await refreshed).json()).total).toBe(skills.size);
			await expect(rows).toHaveCount(outcome === 'refused' ? 1 : 30);
			await expect(skillRow(page, id)).toHaveCount(outcome === 'refused' ? 1 : 0);
			expect(deletes.splice(0)).toEqual([path]);
		}
		for (const params of queries) {
			expect([...params.keys()].sort()).toEqual(
				params.has('query') ? ['page', 'query', 'view'] : ['page', 'view']
			);
		}
		check();
	} finally {
		await cleanUp(api, { skills: [...skills] });
	}
});

for (const [action, timing, firstStatus] of [
	['delete', 'failed shared read', 400],
	['disable', 'failed shared read', 200], // The successful HTTP response carries null.
	['refused', 'failed shared read', 400],
	['delete', 'edit reply during page refresh', 200],
	['disable', 'edit reply after shared refresh', 200]
] as const) {
	test(`route /workspace/skills refreshes chat after ${action} and ${timing}`, async ({ page }) => {
		test.setTimeout(90_000);
		const failRead = timing === 'failed shared read';
		const id = runPrefix('cache');
		const witness = `${id}-kept`;
		const shared = (url: URL) =>
			url.pathname === listPath &&
			url.searchParams.get('kind') === 'native' &&
			url.searchParams.get('usable') === 'true' &&
			url.searchParams.get('page') === '1' &&
			!url.searchParams.has('query');
		const path = `/api/v1/skills/id/${id}/${action === 'delete' ? 'delete' : 'toggle'}`;
		const check = collectErrors(page, [
			...(firstStatus === 400 ? [{ path: listPath, status: 400, times: 1, clientLog: false }] : []),
			...(action === 'refused' ? [{ path, status: 400, times: 1 }] : [])
		]);
		await openAuthenticatedPage(page);
		const api = await admin(page);
		const skills: string[] = [];
		const release = Promise.withResolvers<void>();
		try {
			for (const key of [witness, id]) {
				await addSkill(api, { id: key, name: key });
				skills.push(key);
			}
			// A selected model runs Chat.setDefaults even on the baseline stack with no provider.
			await offerLlms(page, [`${id}-model`]);
			await page.evaluate(() => localStorage.setItem('locale', 'zh-CN'));
			// Separate the automatic defaults read from the fresh check on each menu open.
			const enterChat = async (navigate: () => Promise<unknown>) => {
				const [response] = await Promise.all([
					page.waitForResponse(
						(res) => res.request().method() === 'GET' && shared(new URL(res.url())),
						{ timeout: 20_000 }
					),
					navigate()
				]);
				expect(response.status()).toBe(200);
				expect((await response.json()).items).toContainEqual(
					expect.objectContaining({ key: witness })
				);
				await expect(page.locator('#chat-input')).toBeVisible();
				await afterPaint(page);
			};
			const reads: number[] = [];
			page.on('response', (response) => {
				if (shared(new URL(response.url()))) reads.push(response.status());
			});
			await enterChat(() => page.goto(`/?models=${id}-model`));
			const documentStart = await page.evaluate(() => performance.timeOrigin);
			const option = (name: string) =>
				page.locator('button[aria-pressed]').getByText(name, { exact: true });
			const openSkills = async () => {
				await page.locator('#integration-menu-button').click();
				await page.getByRole('button', { name: /^技能\s*\d+/ }).click();
				await expect(option(witness)).toBeVisible();
			};
			await openSkills();
			await expect(option(id)).toBeVisible();
			expect(reads.splice(0)).toEqual([200, 200]);
			await page.keyboard.press('Escape');
			await page.locator('a[href="/workspace"]:visible').first().click();
			await expect(page).toHaveURL(`${BASE_URL}/workspace/models`);
			await tab(page, 'skills').click();
			const row = skillRow(page, id);
			await expect(row).toBeVisible();
			const releaseEdit = async () => {
				const old = page.waitForResponse((res) => shared(new URL(res.url())), {
					timeout: 20_000
				});
				release.resolve();
				await (await old).finished();
				await afterPaint(page);
			};
			if (failRead) {
				await page.route(
					shared,
					(route) =>
						action === 'disable'
							? route.fulfill({ contentType: 'application/json', body: 'null' })
							: route.fulfill({ status: 400, json: { detail: { message: '共享列表读取失败' } } }),
					{ times: 1 }
				);
			} else {
				await row.getByRole('button', { name: '编辑' }).click();
				const renamed = `${id}-edited`;
				await page.getByRole('textbox', { name: '技能名称' }).fill(renamed);
				const captured = Promise.withResolvers<void>();
				let first = true;
				await page.route(shared, async (route) => {
					if (!first) return route.continue();
					first = false;
					const response = await route.fetch();
					expect((await response.json()).items).toContainEqual(
						expect.objectContaining({ key: id, name: renamed, is_active: true })
					);
					captured.resolve();
					await release.promise;
					await route.fulfill({ response });
				});
				await page.getByRole('button', { name: '保存', exact: true }).click();
				await expect(page.getByText('技能更新成功')).toBeVisible();
				await captured.promise;
				await tab(page, 'skills').click();
				await expect(row).toContainText(renamed);
				if (action === 'delete') {
					await page.route(
						(url) => url.pathname === listPath && !url.searchParams.has('kind'),
						async (route) => {
							const response = await route.fetch();
							expect((await response.json()).items).not.toContainEqual(
								expect.objectContaining({ key: id })
							);
							await releaseEdit();
							await route.fulfill({ response });
						},
						{ times: 1 }
					);
				}
			}
			if (action === 'refused') {
				await page.route(`**${path}`, (route) =>
					route.fulfill({ status: 400, json: { detail: { message: '无法停用' } } })
				);
			}
			const write = page.waitForResponse(`**${path}`, { timeout: 20_000 });
			const refreshed = page.waitForResponse(
				(response) =>
					new URL(response.url()).pathname === listPath &&
					!new URL(response.url()).searchParams.has('kind'),
				{ timeout: 20_000 }
			);
			if (action === 'delete') {
				await row.getByRole('button', { name: '删除' }).click();
				await page.getByRole('dialog').getByRole('button', { name: '确认' }).click();
				expect(await (await write).json()).toBe(true);
				skills.pop();
			} else {
				await row.getByRole('switch', { name: '已启用', exact: true }).click();
				expect((await write).status()).toBe(action === 'refused' ? 400 : 200);
			}
			expect((await refreshed).status()).toBe(200);
			await expect(
				skillRow(page, witness).getByRole('switch', { name: '已启用', exact: true })
			).toBeEnabled();
			const back = () => page.locator('a[href="/"][aria-label="新对话"]:visible').first().click();
			if (failRead) {
				expect(reads).toEqual([firstStatus]);
				await enterChat(back);
			} else {
				if (action === 'disable') await releaseEdit();
				await back();
				await expect(page.locator('#chat-input')).toBeVisible();
			}
			await openSkills();
			expect(await page.evaluate(() => performance.timeOrigin)).toBe(documentStart);
			expect(reads).toEqual([firstStatus, 200, 200]);
			await expect(option(id)).toHaveCount(action === 'refused' ? 1 : 0);
			await expect(option(`${id}-edited`)).toHaveCount(0);
			check();
		} finally {
			release.resolve();
			await cleanUp(api, { skills });
		}
	});
}

test('workspace tabs: zh-CN labels in order, the agents count, addresses, landing and the guard', async ({
	page,
	browser
}) => {
	// Five cold workspace routes, a second browser context and the API set-up outlast 30 s.
	test.setTimeout(120_000);
	const check = collectErrors(page);
	// The app has booted (and cached its detected locale) before the switch; the reload applies it.
	await openAuthenticatedPage(page);
	await page.evaluate(() => localStorage.setItem('locale', 'zh-CN'));
	await page.reload();
	await expect(page.locator('#chat-input')).toBeVisible();
	const api = await admin(page);
	const prefix = runPrefix('workspace-tabs');
	const created: string[] = [];
	let userId: string | undefined;
	try {
		// The workspace list counts a model only when it has a base model (Models.search_models); the
		// baseline stack serves no model, so the base id is a name no connection provides.
		for (const id of [`${prefix}-a`, `${prefix}-b`]) {
			await createAgent(api, { id, name: id, baseModelId: `${prefix}-base` });
			created.push(id);
		}

		await page.goto('/workspace');
		await expect(page).toHaveURL(/\/workspace\/models$/);
		await expect(page.locator('a[data-workspace-tab] > span:first-child')).toHaveText(
			TABS.map(([, text]) => text)
		);
		await expect(page.locator('a[data-workspace-tab]').filter({ hasText: '模型' })).toHaveCount(0);
		await expect(tab(page, 'models')).toHaveAttribute('aria-current', 'page');
		await expect(page.locator('a[data-workspace-tab][aria-current="page"]')).toHaveCount(1);

		for (const [id] of [...TABS.slice(1), TABS[0]]) {
			await label(page, id).click();
			await expect(page).toHaveURL(new RegExp(`/workspace/${id}$`));
			await expect(tab(page, id)).toHaveAttribute('aria-current', 'page');
		}
		await expectListed(page, prefix, created);

		// Parallel specs move the total. The tab is a snapshot loaded on navigation, and the list page
		// writes it only for an unfiltered list, so each attempt reloads a page for a fresh snapshot.
		await expect(async () => {
			await page.goto('/workspace/skills');
			const total = await customModelTotal(api);
			await expect(tab(page, 'models').locator('span').nth(1)).toHaveText(formatCount(total), {
				timeout: 5_000
			});
		}).toPass({ timeout: 30_000 });
		await expect(tab(page, 'skills')).toHaveAttribute('aria-current', 'page');
		await expect(page.locator('a[data-workspace-tab][aria-current="page"]')).toHaveCount(1);
		await page.screenshot({ path: `${evidence}/workspace-tabs.png` });

		const member = await addMember(api, prefix);
		userId = member.id;
		const context = await openMemberContext(browser, member);
		try {
			const memberPage = await context.newPage();
			const memberCheck = collectErrors(memberPage);
			await memberPage.goto('/workspace/prompts');
			await expect(memberPage).toHaveURL(`${BASE_URL}/`);
			await expect(memberPage.locator('#chat-input')).toBeVisible();
			memberCheck(0);
		} finally {
			await context.close();
		}
	} finally {
		await cleanUp(api, { agents: created, userId });
	}
	check(0);
});
