import { expect } from '@playwright/test';
import { admin, openAuthenticatedPage, post, test } from './ocu-auth';
import {
	addMember,
	afterPaint,
	cleanUp,
	collectErrors,
	openMemberContext,
	runPrefix
} from './agent-fixtures';

const listPath = '/api/v1/skill-center/';

for (const status of [200, 400]) {
	test(`route /workspace/skills race ignores a delayed ${status} and retries only the chosen view`, async ({
		page,
		browser
	}) => {
		test.setTimeout(90_000);
		const check = collectErrors(page);
		await openAuthenticatedPage(page);
		const api = await admin(page);
		const id = runPrefix('scope');
		const member = await addMember(api, id);
		const skills: string[] = [];
		try {
			await post(api, '/api/v1/skills/create', {
				id,
				name: id,
				content: 'only in all',
				published: true
			});
			skills.push(id);
			const context = await openMemberContext(browser, member);
			const pending = Promise.withResolvers<void>();
			try {
				await context.addInitScript(() => localStorage.setItem('locale', 'zh-CN'));
				const view = await context.newPage();
				view.setDefaultTimeout(20_000);
				const errors = collectErrors(view, listPath);
				await view.goto('/workspace/skills');
				const all = view.getByRole('tab', { name: '全部', exact: true });
				const mine = view.getByRole('tab', { name: '我的', exact: true });
				const row = view.locator(`#skill-item-native-${id}`);
				const empty = view.getByText('没有找到技能', { exact: true });
				const error = view.getByRole('alert').filter({ hasText: '重试' });
				await expect(all).toHaveAttribute('aria-selected', 'true');
				await expect(row).toBeVisible();
				const matches = (url: URL) =>
					url.pathname === listPath && url.searchParams.get('query') === id;
				const search = (url: URL) => matches(url) && url.searchParams.get('view') === 'all';
				await view.route(
					search,
					async (route) => {
						const response = await route.fetch();
						expect((await response.json()).total).toBe(1);
						await pending.promise;
						if (status === 200) await route.fulfill({ response });
						else await route.fulfill({ status, json: { detail: 'late failure' } });
					},
					{ times: 1 }
				);
				const requested = view.waitForRequest((request) => search(new URL(request.url())), {
					timeout: 15_000
				});
				await view.getByRole('textbox', { name: '搜索技能' }).fill(id);
				await requested;
				await mine.click();
				await expect(mine).toHaveAttribute('aria-selected', 'true');
				await expect(empty).toBeVisible();
				const late = view.waitForResponse((reply) => search(new URL(reply.url())), {
					timeout: 15_000
				});
				pending.resolve();
				expect((await late).status()).toBe(status);
				await afterPaint(view);
				await expect(empty).toBeVisible();
				await expect(error).toHaveCount(0);
				await expect(row).toHaveCount(0);
				await all.click();
				await expect(row).toBeVisible();
				const mineRequest = (url: URL) =>
					matches(url) &&
					url.searchParams.get('view') === 'mine' &&
					url.searchParams.get('page') === '1';
				await view.route(
					mineRequest,
					(route) => route.fulfill({ status: 400, json: { detail: 'view failed' } }),
					{ times: 1 }
				);
				await mine.click();
				await expect(error).toBeVisible();
				await expect(empty).toHaveCount(0);
				await expect(row).toHaveCount(0);
				const retry = view.waitForRequest((request) => mineRequest(new URL(request.url())), {
					timeout: 15_000
				});
				await error.getByRole('button').click();
				await retry;
				await expect(empty).toBeVisible();
				await expect(error).toHaveCount(0);
				errors(status === 200 ? 1 : 2);
			} finally {
				pending.resolve();
				await context.close();
			}
		} finally {
			await cleanUp(api, { skills, userId: member.id });
		}
		check(0);
	});
}
