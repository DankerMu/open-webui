import { expect, type Download } from '@playwright/test';
import { parse } from 'yaml';
import { admin, openAuthenticatedPage, post, test } from './ocu-auth';
import {
	addMember,
	afterPaint,
	cleanUp,
	collectErrors,
	openMemberContext,
	runPrefix
} from './agent-fixtures';

test('route /workspace/skills a reader downloads current SKILL.md without adding or reactivating', async ({
	page,
	browser
}) => {
	test.setTimeout(120_000);
	const check = collectErrors(page);
	await openAuthenticatedPage(page);
	const api = await admin(page);
	const id = runPrefix('download');
	const path = '/api/v1/skills/id/' + id;
	const member = await addMember(api, id);
	const skills: string[] = [];
	try {
		const access_grants = [{ principal_type: 'user', principal_id: member.id, permission: 'read' }];
		const row = {
			id,
			name: '会议纪要 · ' + id.slice(-6),
			description: '归纳会议结论和待办。',
			content: '初始说明'
		};
		await post(api, '/api/v1/skills/create', { ...row, access_grants });
		skills.push(id);
		await post(api, path + '/toggle');
		const context = await openMemberContext(browser, member);
		try {
			await context.addInitScript(() => localStorage.setItem('locale', 'zh-CN'));
			const reader = await context.newPage();
			reader.setDefaultTimeout(20_000);
			const errors: string[] = [];
			reader.on('console', (message) => {
				if (message.type() === 'error') errors.push(message.text());
			});
			reader.on('pageerror', (error) => errors.push(String(error)));
			await reader.route('**/api/v1/auths/', async (route) => {
				const response = await route.fetch();
				const session = await response.json();
				session.permissions.workspace = { skills: false, skills_export: false };
				await route.fulfill({ response, json: session });
			});
			await reader.goto('/workspace/skills');
			const card = reader.locator('#skill-item-native-' + id);
			const button = card.getByRole('button', { name: '下载', exact: true });
			await expect(card.getByText('只读')).toBeVisible();
			await expect(button).toBeEnabled();
			await expect(card.getByRole('button', { name: '添加', exact: true })).toBeVisible();
			await button.hover();
			await expect(reader.getByRole('tooltip').filter({ hasText: '下载' })).toHaveCSS(
				'opacity',
				'1'
			);
			await reader.screenshot({
				path: '.run/ui-evidence/skill-download.png',
				animations: 'disabled'
			});
			const downloads: Download[] = [];
			const requests: string[] = [];
			reader.on('download', (file) => downloads.push(file));
			reader.on('request', (request) => {
				const url = new URL(request.url());
				if (
					url.pathname.startsWith('/api/v1/skills/id/') ||
					(url.pathname.startsWith('/api/v1/skills/') && request.method() !== 'GET') ||
					url.pathname.endsWith('/install')
				)
					requests.push(request.method() + ' ' + url.pathname);
			});
			const name = '审核 "发票" ' + id;
			const description = '核对金额：\n---\n负责人 "张三"';
			const original = '# 操作\r\n\r\n检查费用。\r\n---\r\n';
			const invalid = '---\nname: [未闭合\n---\n' + original;
			const cases = [
				{ content: original, body: original, extra: {} },
				{
					content:
						'---\nname: stale\ndescription: old\ncategory: [invoice, office]\n---\n' + original,
					body: original,
					extra: { category: ['invoice', 'office'] }
				},
				{ content: invalid, body: invalid, extra: {} }
			];
			for (const { content, body, extra } of cases) {
				// The card is deliberately stale. The download must use the current detail.
				await post(api, path + '/update', { id, name, description, content });
				const [file] = await Promise.all([reader.waitForEvent('download'), button.click()]);
				expect(file.suggestedFilename()).toBe('SKILL.md');
				const chunks: Buffer[] = [];
				for await (const chunk of await file.createReadStream()) chunks.push(Buffer.from(chunk));
				const markdown = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks));
				const header = /^---\n([\s\S]*?\n)---\n/.exec(markdown);
				expect(header).not.toBeNull();
				expect(parse(header![1])).toEqual({ name, description, ...extra });
				expect(markdown.slice(header![0].length)).toBe(body);
			}
			const list = await reader.request.get('/api/v1/skill-center/?query=' + id);
			expect((await list.json()).items).toMatchObject([
				{ key: id, added: false, is_active: false, published: false }
			]);
			await post(api, path + '/access/update', { access_grants: [] });
			const denied = reader.waitForResponse('**' + path);
			await button.click();
			expect((await denied).status()).toBe(401);
			await expect(reader.getByText('下载失败', { exact: true })).toBeVisible();
			await expect(button).toBeEnabled();
			await post(api, path + '/access/update', { access_grants });
			await Promise.all([reader.waitForEvent('download'), button.click()]);
			expect(downloads).toHaveLength(4);
			// Opening another page must retire this list's in-flight download.
			const release = Promise.withResolvers<void>();
			const started = reader.waitForRequest('**' + path);
			await reader.route('**' + path, async (route) => {
				const response = await route.fetch();
				await release.promise;
				await route.fulfill({ response });
			});
			try {
				await button.click();
				await started;
				await expect(button).toBeDisabled();
				await reader.locator('a[href="/"][aria-label="新对话"]:visible').first().click();
				await expect(reader.locator('#chat-input')).toBeVisible();
				const late = reader.waitForResponse('**' + path);
				release.resolve();
				await (await late).finished();
				await afterPaint(reader);
				expect(downloads).toHaveLength(4);
			} finally {
				release.resolve();
			}
			expect(requests).toEqual(Array(6).fill('GET ' + path));
			expect(errors).toHaveLength(2);
			expect(errors).toEqual(
				expect.arrayContaining([
					expect.stringMatching(/Failed to load resource.*401/),
					expect.stringMatching(/detail: You do not have permission to access this resource/)
				])
			);
		} finally {
			await context.close();
		}
	} finally {
		await cleanUp(api, { skills, userId: member.id });
	}
	check(0);
});
