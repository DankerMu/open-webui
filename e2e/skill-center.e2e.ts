import { expect, type Page } from '@playwright/test';
import { admin, openAuthenticatedPage, post, test, type Admin } from './ocu-auth';
import { createChat, finishedTurn, MODEL } from './chat-send-fixtures';
import { submitSignIn } from './owner-sign-in';
import {
	addMember,
	addSkill,
	afterPaint,
	cleanUp,
	collectErrors,
	createAgent,
	openMemberContext,
	runPrefix
} from './agent-fixtures';

const listPath = '/api/v1/skill-center/';

async function seedPersonalSkills(employee: Admin, skills: string[], id: string, title: string) {
	// Oldest and lexically last within a tied second, so 31 is always on a later page.
	for (let n = 31; n >= 0; n--) {
		const number = String(n).padStart(2, '0');
		const key = id + '-' + number;
		await addSkill(employee, { id: key, name: title + ' ' + number });
		skills.push(key);
	}
	await post(employee, '/api/v1/skills/id/' + id + '-00/toggle');
}

async function checkDollarPicker(chat: Page, id: string) {
	const input = chat.locator('#chat-input');
	const row = (name: string) =>
		chat.locator('#suggestions-container button').filter({ hasText: name });
	const chip = input.locator('[data-type="mention"]');
	const history = chat.locator('#messages-container .mention');
	const shared = row('工时核对');
	const origin = await chat.evaluate(() => performance.timeOrigin);
	const search = async (query: string) => {
		await input.click();
		// Let the editor update its own selection before removing the previous mention.
		await input.press('ControlOrMeta+a');
		await input.press('Backspace');
		await expect(input).toHaveText('');
		await chat.keyboard.type('$');
		await chat.keyboard.insertText(query);
	};
	const choose = async (added: boolean) => {
		const result = await chat.request.put(listPath + 'native/' + id + '/install', {
			data: { added }
		});
		expect(await result.json()).toMatchObject({ key: id, added, enabled: added });
	};
	await expect(history).toHaveText('$原有标签');
	await search('工时');
	await expect(row('工时统计 01')).toBeVisible();
	await expect(shared).toHaveCount(0);
	await expect(row('工时统计 00')).toHaveCount(0);
	const last = row('工时统计 31');
	await expect(last).toBeAttached();
	await last.click();
	await expect(chip).toHaveAttribute('data-id', id + '-31|工时统计 31');
	await choose(true);
	await search('工时核对');
	await expect(shared).toHaveAttribute('data-selected', 'true');
	await chat.keyboard.press('Enter');
	await expect(chip).toHaveText('$工时核对');
	await expect(chip).toHaveAttribute('data-id', id + '|工时核对');
	await expect(chip).toHaveAttribute('data-mention-suggestion-char', '$');
	await choose(false);
	await search('工时');
	await expect(row('工时统计 01')).toBeVisible();
	await expect(shared).toHaveCount(0);
	const options = chat.locator('#suggestions-container button');
	await expect(options).toHaveCount(31);
	await expect(options.first()).toHaveAttribute('data-selected', 'true');
	await chat.keyboard.press('ArrowDown');
	await expect(options.nth(1)).toHaveAttribute('data-selected', 'true');
	await chat.keyboard.press('ArrowUp');
	await expect(options.first()).toHaveAttribute('data-selected', 'true');
	const first = (await options.first().locator('.truncate').first().innerText()).trim();
	await chat.screenshot({ path: '.run/ui-evidence/skill-dollar.png', animations: 'disabled' });
	await chat.keyboard.press('Tab');
	await expect(chip).toHaveText('$' + first);
	await expect(history).toHaveText('$原有标签');
	expect(await chat.evaluate(() => performance.timeOrigin)).toBe(origin);
}

test('route /workspace/skills/dollar mentions use the current personal set and preserve history', async ({
	page,
	browser
}) => {
	test.setTimeout(120_000);
	const check = collectErrors(page);
	await openAuthenticatedPage(page);
	const api = await admin(page);
	const id = runPrefix('dollar');
	const member = await addMember(api, id);
	const skills: string[] = [];
	try {
		await post(api, '/api/v1/skills/create', {
			id,
			name: '工时核对',
			content: '检查工时',
			access_grants: [{ principal_type: 'user', principal_id: member.id, permission: 'read' }]
		});
		skills.push(id);
		const context = await openMemberContext(browser, member);
		try {
			await context.addInitScript(() => localStorage.setItem('locale', 'zh-CN'));
			const chat = await context.newPage();
			const errors = collectErrors(chat);
			await chat.goto('/workspace/skills');
			const employee = await admin(chat);
			await seedPersonalSkills(employee, skills, id, '工时统计');
			const turn = finishedTurn(MODEL);
			turn.history.messages.u1.content = '<$' + id + '|原有标签>';
			const chatId = await createChat(chat, MODEL, {}, '工时记录', turn);
			try {
				await chat.route('**/api/models*', (route) =>
					route.fulfill({ json: { data: [{ id: MODEL, name: '助理', owned_by: 'openai' }] } })
				);
				await chat.goto('/c/' + chatId);
				await checkDollarPicker(chat, id);
				errors(0);
			} finally {
				expect((await chat.request.delete('/api/v1/chats/' + chatId)).ok()).toBe(true);
			}
		} finally {
			await context.close();
		}
	} finally {
		await cleanUp(api, { skills, userId: member.id });
	}
	check(0);
});

const menuRow = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

async function exerciseMenuSearch(page: Page) {
	const search = page.getByRole('textbox', { name: '搜索技能' });
	const last = menuRow(page, '月度汇总 31');
	const results = (query: string) => (url: URL) =>
		url.pathname === listPath && url.searchParams.get('query') === query;
	const release = Promise.withResolvers<void>();
	const delayed = results('月度汇总 01');
	await page.route(delayed, async (route) => {
		const response = await route.fetch();
		await release.promise;
		await route.fulfill({ response });
	});
	try {
		const started = page.waitForRequest((request) => delayed(new URL(request.url())));
		await search.fill('月度汇总 01');
		await started;
		const second = page.waitForResponse((response) => {
			const url = new URL(response.url());
			return results('月度汇总')(url) && url.searchParams.get('page') === '2';
		});
		await search.fill('月度汇总');
		expect((await second).status()).toBe(200);
		await expect(last).toBeVisible();
		const late = page.waitForResponse((response) => delayed(new URL(response.url())));
		release.resolve();
		await (await late).finished();
		await afterPaint(page);
		await last.click();
		await expect(last).toHaveAttribute('aria-pressed', 'true');
		await search.fill('月度汇总 31');
		await expect(menuRow(page, '月度汇总 01')).toHaveCount(0);
		await expect(last).toHaveAttribute('aria-pressed', 'true');
		await page.screenshot({ path: '.run/ui-evidence/skill-menu.png', animations: 'disabled' });
	} finally {
		release.resolve();
	}
}

test('route /workspace/skills/menu selects usable native skills independently of bindings', async ({
	page,
	browser
}) => {
	test.setTimeout(120_000);
	const check = collectErrors(page);
	await openAuthenticatedPage(page);
	const api = await admin(page);
	const id = runPrefix('menu');
	const member = await addMember(api, id);
	const skills: string[] = [];
	const agents: string[] = [];
	try {
		const grants = [{ principal_type: 'user', principal_id: member.id, permission: 'read' }];
		const name = '采购审批';
		await post(api, '/api/v1/skills/create', { id, name, content: '审批', access_grants: grants });
		skills.push(id);
		await createAgent(api, {
			id,
			name: '助理',
			baseModelId: id + '-base',
			meta: { skillIds: [id] },
			grants
		});
		agents.push(id);
		const stored = async () => {
			const response = await api.request.get('/api/v1/models/model?id=' + id, {
				headers: api.headers
			});
			expect(response.status()).toBe(200);
			return response.json();
		};
		const context = await openMemberContext(browser, member);
		try {
			await context.addInitScript(() => localStorage.setItem('locale', 'zh-CN'));
			const chat = await context.newPage();
			chat.setDefaultTimeout(15_000);
			const errors = collectErrors(chat, [
				{ path: listPath, status: 400, times: 1, clientLog: false }
			]);
			await chat.goto('/workspace/skills');
			const employee = await admin(chat);
			await seedPersonalSkills(employee, skills, id, '月度汇总');
			// The baseline has no model provider. Offer the saved agent in its model list.
			const info = await stored();
			await chat.route(
				(url) => url.pathname === '/api/models',
				(route) => route.fulfill({ json: { data: [{ id, name: info.name, info }] } })
			);
			const requests: string[] = [];
			chat.on('request', (request) => {
				const url = new URL(request.url());
				if (url.pathname === listPath && url.searchParams.get('kind') === 'native')
					requests.push(url.searchParams.get('usable') ?? '');
			});
			await chat.goto('/?models=' + id);
			const origin = await chat.evaluate(() => performance.timeOrigin);
			const open = async () => {
				await chat.locator('#integration-menu-button').click();
				await chat.getByRole('button', { name: /^技能\s*\d+/ }).click();
				await expect(menuRow(chat, '月度汇总 01')).toBeVisible();
			};
			const shared = menuRow(chat, name);
			await open();
			await expect(shared).toHaveCount(0);
			await expect(menuRow(chat, '月度汇总 00')).toHaveCount(0);
			await exerciseMenuSearch(chat);
			const search = chat.getByRole('textbox', { name: '搜索技能' });
			await search.fill(name);
			await expect(chat.getByText('没有找到技能', { exact: true })).toBeVisible();
			const choose = async (added: boolean) => {
				const response = await chat.request.put(listPath + 'native/' + id + '/install', {
					data: { added }
				});
				expect(await response.json()).toMatchObject({ key: id, added, enabled: added });
			};
			await choose(true);
			await search.fill('');
			await expect(shared).toBeVisible();
			await expect(menuRow(chat, '月度汇总 31')).toHaveAttribute('aria-pressed', 'true');
			await shared.click();
			await expect(shared).toHaveAttribute('aria-pressed', 'true');
			await chat.keyboard.press('Escape');
			await choose(false);
			await open();
			await expect(shared).toHaveCount(0);
			await choose(true);
			await search.fill(name);
			await expect(shared).toHaveAttribute('aria-pressed', 'false');
			// This search found a newly added skill the previous full read could not include.
			await shared.click();
			await expect(shared).toHaveAttribute('aria-pressed', 'true');
			const badge = chat.getByRole('button', { name: 'Available Skills' });
			await expect(badge).toHaveText('2');
			await post(api, '/api/v1/skills/id/' + id + '/access/update', { access_grants: [] });
			await search.fill('');
			await expect(menuRow(chat, '月度汇总 01')).toBeVisible();
			await expect(shared).toHaveCount(0);
			await chat.route(
				(url) => url.pathname === listPath && url.searchParams.get('query') === '失败',
				(route) => route.fulfill({ status: 400, json: {} })
			);
			await search.fill('失败');
			await expect(chat.getByText('发生错误', { exact: true })).toBeVisible();
			await expect(menuRow(chat, '月度汇总 31')).toHaveCount(0);
			await search.fill('');
			await expect(menuRow(chat, '月度汇总 31')).toHaveAttribute('aria-pressed', 'true');
			await chat.keyboard.press('Escape');
			await expect(badge).toHaveText('1');
			await badge.click();
			const dialog = chat.getByRole('dialog');
			await expect(dialog.getByText('月度汇总 31', { exact: true })).toBeVisible();
			await expect(dialog.getByText(name, { exact: true })).toHaveCount(0);
			expect(requests.length).toBeGreaterThan(5);
			expect(requests.every((usable) => usable === 'true')).toBe(true);
			expect(await chat.evaluate(() => performance.timeOrigin)).toBe(origin);
			expect((await stored()).meta.skillIds).toEqual([id]);
			errors();
		} finally {
			await context.close();
		}
	} finally {
		await cleanUp(api, { agents, skills, userId: member.id });
	}
	check(0);
});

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
