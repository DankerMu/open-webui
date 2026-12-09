import { expect, type APIRequestContext, type Page } from '@playwright/test';
import * as fs from 'node:fs';
import { openAuthenticatedPage, test } from './ocu-auth';

// Workspace tabs (openspec/changes/webui-agent-platform-foundation/specs/webui-workspace-tabs/spec.md).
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
const RUN = Date.now();
// The workspace list counts a model only when it has a base model (Models.search_models); the
// baseline stack serves no model, so the base id is a name no connection provides.
const MODELS = [`e2e-workspace-tabs-a-${RUN}`, `e2e-workspace-tabs-b-${RUN}`];
const USER = { email: `workspace-tabs-${RUN}@harness.local`, password: 'workspace-tabs-e2e-pw' };

const tab = (page: Page, id: string) => page.locator(`a[data-workspace-tab="${id}"]`);
const label = (page: Page, id: string) => tab(page, id).locator('span').first();

function collectErrors(page: Page) {
	const errors: string[] = [];
	page.on('console', (message) => {
		if (message.type() === 'error') errors.push(message.text());
	});
	page.on('pageerror', (error) => errors.push(String(error)));
	return errors;
}

async function customModelTotal(api: APIRequestContext, headers: Record<string, string>) {
	const response = await api.get('/api/v1/models/list?page=1', { headers });
	expect(response.status()).toBe(200);
	return (await response.json()).total as number;
}

test('workspace tabs: zh-CN labels in order, the agents count, addresses, landing and the guard', async ({
	page,
	browser,
	playwright
}) => {
	// Five cold workspace routes, a second browser context and the API set-up outlast 30 s.
	test.setTimeout(120_000);
	const errors = collectErrors(page);
	// The app has booted (and cached its detected locale) before the switch; the reload applies it.
	await openAuthenticatedPage(page);
	await page.evaluate(() => localStorage.setItem('locale', 'zh-CN'));
	await page.reload();
	await expect(page.locator('#chat-input')).toBeVisible();
	const token = await page.evaluate(() => localStorage.token as string);
	const headers = { Authorization: `Bearer ${token}` };
	const api = await playwright.request.newContext({ baseURL: BASE_URL });
	const created: string[] = [];
	let userId: string | undefined;
	try {
		const before = await customModelTotal(api, headers);
		for (const id of MODELS) {
			const response = await api.post('/api/v1/models/create', {
				headers,
				data: { id, base_model_id: 'e2e-workspace-tabs-base', name: id, meta: {}, params: {} }
			});
			expect(response.status(), id).toBe(200);
			created.push(id);
		}
		expect(await customModelTotal(api, headers)).toBe(before + 2);

		await page.goto('/workspace');
		await expect(page).toHaveURL(/\/workspace\/models$/);
		await expect(page.locator('a[data-workspace-tab] > span:first-child')).toHaveText(
			TABS.map(([, text]) => text)
		);
		await expect(page.locator('a[data-workspace-tab]').filter({ hasText: '模型' })).toHaveCount(0);
		await expect(tab(page, 'models')).toHaveAttribute('aria-current', 'page');
		await expect(page.locator('a[data-workspace-tab][aria-current="page"]')).toHaveCount(1);
		await expect(tab(page, 'models').locator('span').nth(1)).toHaveText(String(before + 2));
		await page.screenshot({ path: `${evidence}/workspace-tabs.png` });

		for (const [id] of [...TABS.slice(1), TABS[0]]) {
			await label(page, id).click();
			await expect(page).toHaveURL(new RegExp(`/workspace/${id}$`));
			await expect(tab(page, id)).toHaveAttribute('aria-current', 'page');
		}

		await page.goto('/workspace/skills');
		await expect(tab(page, 'skills')).toHaveAttribute('aria-current', 'page');
		await expect(page.locator('a[data-workspace-tab][aria-current="page"]')).toHaveCount(1);

		const added = await api.post('/api/v1/auths/add', {
			headers,
			data: { name: 'Workspace Tabs E2E', role: 'user', ...USER }
		});
		expect(added.status()).toBe(200);
		userId = (await added.json()).id;
		const signin = await api.post('/api/v1/auths/signin', { data: USER });
		expect(signin.status()).toBe(200);
		const memberToken = (await signin.json()).token as string;
		const context = await browser.newContext({ baseURL: BASE_URL });
		try {
			await context.addInitScript((value) => localStorage.setItem('token', value), memberToken);
			const member = await context.newPage();
			const memberErrors = collectErrors(member);
			await member.goto('/workspace/prompts');
			await expect(member).toHaveURL(`${BASE_URL}/`);
			await expect(member.locator('#chat-input')).toBeVisible();
			expect(memberErrors, 'console and page errors as the role-user account').toEqual([]);
		} finally {
			await context.close();
		}
	} finally {
		const cleanup = await Promise.allSettled([
			...created.map((id) => api.post('/api/v1/models/model/delete', { headers, data: { id } })),
			...(userId ? [api.delete(`/api/v1/users/${userId}`, { headers })] : [])
		]);
		const statuses = cleanup.map((result) =>
			result.status === 'fulfilled' ? result.value.status() : String(result.reason)
		);
		await api.dispose();
		expect(statuses, 'cleanup of the models and the user').toEqual(statuses.map(() => 200));
	}
	expect(errors, 'console and page errors as the seeded admin').toEqual([]);
});
