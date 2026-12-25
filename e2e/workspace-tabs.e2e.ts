import { expect, type Page } from '@playwright/test';
import * as fs from 'node:fs';
import { admin, openAuthenticatedPage, test, type Admin } from './ocu-auth';
import {
	addMember,
	addSkill,
	cleanUp,
	collectErrors,
	createAgent,
	expectListed,
	openMemberContext,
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
		const row = list.getByRole('button').filter({ hasText: skill.id });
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
		await row.hover();
		await row.locator('button[aria-label="技能菜单"]').click();
		for (const name of ['编辑', '复制', '导出', '删除'])
			await expect(page.getByRole('button', { name, exact: true })).toBeVisible();
		await expect(page).toHaveURL(/\/workspace\/skills$/);
		expect(await page.evaluate(() => sessionStorage.getItem('skill'))).toBeNull();
		await page.screenshot({ path: `${evidence}/workspace-skills.png` });
		await page.getByRole('button', { name: '编辑', exact: true }).click();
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
