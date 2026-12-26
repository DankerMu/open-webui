import { expect } from '@playwright/test';
import { admin, openAuthenticatedPage, post, test } from './ocu-auth';
import { addMember, cleanUp, collectErrors, openMemberContext, runPrefix } from './agent-fixtures';

for (const models of [false, true]) {
	test(`route /workspace a consumer with ${models ? 'only agents' : 'no permissions'} can browse but not manage skills`, async ({
		page,
		browser
	}) => {
		test.setTimeout(180_000);
		const check = collectErrors(page);
		await openAuthenticatedPage(page);
		const api = await admin(page);
		const id = runPrefix('consumer');
		const member = await addMember(api, id, '技能读者');
		const skills: string[] = [];
		try {
			await post(api, '/api/v1/skills/create', {
				id,
				name: '工作周报',
				description: '归纳工作进展，整理下周安排。',
				content: 'Test instructions.',
				access_grants: ['read', 'write'].map((permission) => ({
					principal_type: 'user',
					principal_id: member.id,
					permission
				}))
			});
			skills.push(id);
			const context = await openMemberContext(browser, member);
			try {
				const reader = await context.newPage();
				reader.setDefaultTimeout(20_000);
				const errors = collectErrors(reader);
				await reader.addInitScript(() => localStorage.setItem('locale', 'zh-CN'));
				// Project the workspace permissions on this session only. Even a resource-level
				// write grant on the real API must not expose a management action here.
				await reader.route('**/api/v1/auths/', async (route) => {
					const response = await route.fetch();
					const session = await response.json();
					expect(session.role).toBe('user');
					session.permissions.workspace = models ? { models: true, skills: false } : {};
					await route.fulfill({ response, json: session });
				});
				if (!models) {
					await reader.route('**/api/config', async (route) => {
						const response = await route.fetch();
						const config = await response.json();
						config.features.enable_ocu_workspace = false;
						await route.fulfill({ response, json: config });
					});
				}
				const management: string[] = [];
				reader.on('request', (request) => {
					const path = new URL(request.url()).pathname;
					if (path.startsWith('/api/v1/skills/id/') || path === '/api/v1/skills/create')
						management.push(path);
				});
				const skillsTab = reader.locator('[data-workspace-tab="skills"]');
				const chat = reader.locator('#chat-input');
				const center = async () => {
					await expect(reader).toHaveURL(/\/workspace\/skills$/);
					await expect(skillsTab).toHaveAttribute('aria-current', 'page');
					const row = reader.locator('#skill-item-native-' + id);
					await expect(row.getByText('工作周报', { exact: true })).toBeVisible();
					await expect(row.locator('button, a, [role="switch"]')).toHaveCount(2);
					await expect(row.getByRole('button', { name: '下载', exact: true })).toBeVisible();
					await expect(row.getByRole('button', { name: '添加', exact: true })).toBeVisible();
					await expect(reader.getByRole('button', { name: '创建', exact: true })).toHaveCount(0);
				};
				await reader.goto('/');
				await expect(chat).toBeVisible();
				await reader.locator('a[href="/workspace"]:visible').first().click();
				if (models) {
					await expect(reader).toHaveURL(/\/workspace\/models$/);
					await expect(reader.locator('[data-workspace-tab="models"]')).toHaveAttribute(
						'aria-current',
						'page'
					);
					await skillsTab.click();
				}
				await center();
				await expect(reader.locator('[data-workspace-tab] > span:first-child')).toHaveText(
					models ? ['智能体', '技能'] : ['技能']
				);
				if (!models) {
					await reader.screenshot({
						path: '.run/ui-evidence/skill-consumer.png',
						animations: 'disabled'
					});
					await reader.goto('/');
					await expect(chat).toBeVisible();
					await reader.locator('button[aria-label="用户菜单"]:visible').first().click();
					await reader.locator('.app-dropdown-menu a[href="/workspace"]').click();
					await center();
				}
				for (const path of ['/workspace/skills/create', '/workspace/skills/edit?id=' + id]) {
					await reader.goto(path);
					await expect(chat).toBeVisible();
					await expect(reader).toHaveURL(/\/$/);
					await reader.goto('/workspace/skills');
					await center();
					const origin = await reader.evaluate((href) => {
						// An internal link exercises the already mounted workspace layout.
						const link = Object.assign(document.createElement('a'), { href });
						document.body.append(link);
						link.click();
						link.remove();
						return performance.timeOrigin;
					}, path);
					await expect(chat).toBeVisible();
					await expect(reader).toHaveURL(/\/$/);
					expect(await reader.evaluate(() => performance.timeOrigin)).toBe(origin);
				}
				expect(management).toEqual([]);
				await reader.goto('/workspace/prompts');
				await expect(chat).toBeVisible();
				await expect(reader).toHaveURL(/\/$/);
				errors(0);
			} finally {
				await context.close();
			}
		} finally {
			await cleanUp(api, { skills, userId: member.id });
		}
		check(0);
	});
}
