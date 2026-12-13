import { expect, type Page } from '@playwright/test';
import * as fs from 'node:fs';
import { admin, openAuthenticatedPage, test, type Admin } from './ocu-auth';
import {
	addMember,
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
