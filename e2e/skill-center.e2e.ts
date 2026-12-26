import { expect } from '@playwright/test';
import { admin, openAuthenticatedPage, post, test } from './ocu-auth';
import { submitSignIn } from './owner-sign-in';
import {
	addMember,
	afterPaint,
	cleanUp,
	collectErrors,
	openMemberContext,
	runPrefix
} from './agent-fixtures';

const listPath = '/api/v1/skill-center/';

test('route /workspace/skills retires a card when another tab signs in', async ({
	page,
	browser,
	baseURL
}) => {
	test.setTimeout(120_000);
	await openAuthenticatedPage(page);
	const api = await admin(page);
	const id = runPrefix('switch');
	const added: string[] = [];
	const users: string[] = [];
	const context = await browser.newContext({ baseURL, storageState: { cookies: [], origins: [] } });
	try {
		const first = await addMember(api, id + '-a');
		users.push(first.id);
		const next = await addMember(api, id + '-b');
		users.push(next.id);
		const access_grants = [first.id, next.id].map((principal_id) => ({
			principal_type: 'user',
			principal_id,
			permission: 'read'
		}));
		await post(api, '/api/v1/skills/create', {
			id,
			name: id,
			content: 'A shared skill',
			access_grants: [...access_grants, { ...access_grants[0], permission: 'write' }]
		});
		added.push(id);
		const install = listPath + 'native/' + id + '/install';
		// Both employees have personally added this skill before the switch.
		const setup = await openMemberContext(browser, next);
		try {
			expect(
				await (await setup.request.put(install, { data: { added: true } })).json()
			).toMatchObject({ added: true });
		} finally {
			await setup.close();
		}
		await context.addInitScript(() => localStorage.setItem('locale', 'zh-CN'));
		const original = await context.newPage();
		const login = await context.newPage();
		const checkOriginal = collectErrors(original);
		const checkLogin = collectErrors(login);
		await Promise.all([original.goto('/auth'), login.goto('/auth')]);
		await expect(login.locator('input[type=email]')).toBeVisible();
		await submitSignIn(original, first);
		expect(
			await (await original.request.put(install, { data: { added: true } })).json()
		).toMatchObject({ added: true });
		await original.goto('/workspace/skills');
		const row = original.locator('#skill-item-native-' + id);
		const remove = row.getByRole('button', { name: '移除', exact: true });
		await expect(row.getByRole('button', { name: '编辑' })).toBeVisible();
		await expect(remove).toBeEnabled();
		const writes: string[] = [];
		original.on('request', (request) => {
			if (request.method() === 'PUT') writes.push(new URL(request.url()).pathname);
		});
		// A click already in the event queue can run before the storage listener.
		await remove.evaluate((button) => {
			window.addEventListener(
				'storage',
				(event) => {
					if (event.key === 'token') (button as HTMLButtonElement).click();
				},
				{ capture: true }
			);
		});
		const resumed = original.waitForRequest(
			(req) => req.method() === 'PUT' || new URL(req.url()).pathname === '/api/v1/auths/',
			{ timeout: 20000 }
		);
		await submitSignIn(login, next);
		expect((await resumed).method()).toBe('GET');
		await expect(row.getByText('只读', { exact: true })).toBeVisible();
		await expect(row.getByRole('button', { name: '编辑' })).toHaveCount(0);
		await expect(remove).toBeEnabled();
		expect(writes).toEqual([]);
		const mine = await login.request.get(listPath + '?view=mine');
		expect((await mine.json()).items).toContainEqual(
			expect.objectContaining({ key: id, added: true })
		);
		await remove.click();
		await expect(row.getByRole('button', { name: '添加', exact: true })).toBeEnabled();
		expect(writes).toEqual([install]);
		checkOriginal(0);
		checkLogin(0);
	} finally {
		await context.close();
		await cleanUp(api, { skills: added, userId: users.pop() });
		if (users.length) await cleanUp(api, { userId: users.pop() });
	}
});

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
