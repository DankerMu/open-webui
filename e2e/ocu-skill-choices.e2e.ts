import { expect, type Locator } from '@playwright/test';
import { addMember, cleanUp, collectErrors, openMemberContext, runPrefix } from './agent-fixtures';
import { admin, post, test } from './ocu-auth';
import { evidence } from './ocu-fixtures';
import {
	INVOICE,
	INVOICE_FIXTURE,
	SKILLS_PATH,
	openInChinese,
	removeQuietly,
	uploadRaw
} from './ocu-skill-fixtures';

const center = '/api/v1/skill-center/';
const install = (kind: string) => `${center}${kind}/${INVOICE}/install`;
const choice = (card: Locator, name: '添加' | '移除') =>
	card.getByRole('button', { name, exact: true });

test('a consumer adds and removes each kind without changing default or disabled access', async ({
	page,
	browser
}) => {
	test.setTimeout(120_000);
	const check = collectErrors(page);
	await openInChinese(page);
	const api = await admin(page);
	const member = await addMember(api, runPrefix('consumer'), '技能读者');
	const access_grants = [{ principal_type: 'user', principal_id: member.id, permission: 'read' }];
	const file = `${SKILLS_PATH}/${INVOICE}`;
	const skill = `/api/v1/skills/id/${INVOICE}`;
	const native: string[] = [];
	let uploaded = false;
	try {
		await uploadRaw(api, INVOICE_FIXTURE);
		uploaded = true;
		await post(api, file + '/display-name', { display_name: '发票助手' });
		await post(api, file + '/access', { access_grants });
		await post(api, '/api/v1/skills/create', {
			id: INVOICE,
			name: '发票助手',
			description: '核对发票抬头与金额。',
			content: 'Test instructions.',
			access_grants
		});
		native.push(INVOICE);
		const context = await openMemberContext(browser, member);
		const release = Promise.withResolvers<void>();
		const remove = Promise.withResolvers<void>();
		try {
			await context.addInitScript(() => localStorage.setItem('locale', 'zh-CN'));
			const reader = await context.newPage();
			reader.setDefaultTimeout(15_000);
			const errors = collectErrors(reader, [
				{ path: install('native'), status: 400, times: 1, clientLog: false },
				{ path: install('uploaded'), status: 404, times: 1, clientLog: false }
			]);
			await reader.route('**/api/v1/auths/', async (route) => {
				const response = await route.fetch();
				const session = await response.json();
				session.permissions.workspace = {};
				await route.fulfill({ response, json: session });
			});
			await reader.goto('/workspace/skills');
			const employee = await admin(reader);
			const all = reader.getByRole('tab', { name: '全部' });
			const mine = reader.getByRole('tab', { name: '我的' });
			const manual = reader.locator('#skill-item-native-' + INVOICE);
			const pack = reader.locator('#skill-item-uploaded-' + INVOICE);
			const error = reader.getByText('发生错误', { exact: true });
			for (const card of [manual, pack]) {
				await expect(card).toBeVisible();
				await expect(card.locator('button, a, [role="switch"]')).toHaveCount(
					card === manual ? 2 : 1
				);
				await expect(card.getByRole('button', { name: '下载' })).toHaveCount(
					card === manual ? 1 : 0
				);
				await expect(choice(card, '添加')).toBeEnabled();
			}
			await reader.route(
				'**' + install('native'),
				(route) => route.fulfill({ status: 400, json: {} }),
				{ times: 1 }
			);
			await choice(manual, '添加').click();
			await expect(error).toBeVisible();
			await expect(choice(manual, '添加')).toBeEnabled();
			await expect(manual.getByText('不可用')).toBeVisible();
			// The error toast covers the view tabs until it retires.
			await expect(error).toBeHidden();
			const writes: string[] = [];
			reader.on('request', (request) => {
				if (request.method() === 'PUT') writes.push(new URL(request.url()).pathname);
			});
			await reader.route(
				'**' + install('native'),
				async (route) => {
					expect(route.request().postDataJSON()).toEqual({ added: true });
					await release.promise;
					await route.continue();
				},
				{ times: 1 }
			);
			const add = choice(manual, '添加');
			await add.dblclick();
			await expect(add).toBeDisabled();
			await mine.click();
			await expect(reader.getByText('没有找到技能')).toBeVisible();
			release.resolve();
			await expect(choice(manual, '移除')).toBeEnabled();
			await expect(manual.getByText('我添加的')).toBeVisible();
			expect(writes).toEqual([install('native')]);
			await expect(pack).toHaveCount(0);
			await all.click();
			await reader.route(
				'**' + install('uploaded'),
				async (route) => {
					const response = await route.fetch();
					expect((await response.json()).added).toBe(true);
					await route.fulfill({ response, json: { kind: 'native' } });
				},
				{ times: 1 }
			);
			await choice(pack, '添加').click();
			await expect(error).toBeVisible();
			await expect(choice(pack, '移除')).toBeEnabled();
			await post(employee, file + '/toggle', { enabled: false });
			await reader.reload();
			await expect(pack.getByText('已禁用', { exact: true })).toBeVisible();
			await expect(manual.getByText('可用', { exact: true })).toBeVisible();
			// Leave and return while removal is uncommitted. The remounted page
			// must not offer another write against the previous selection.
			await reader.route(
				'**' + install('uploaded'),
				async (route) => {
					await remove.promise;
					await route.continue();
				},
				{ times: 1 }
			);
			const started = reader.waitForRequest('**' + install('uploaded'), { timeout: 15000 });
			await choice(pack, '移除').click();
			await started;
			const origin = await reader.evaluate(() => performance.timeOrigin);
			await reader.locator('a[href="/"][aria-label="新对话"]:visible').first().click();
			await expect(reader.locator('#chat-input')).toBeVisible();
			const before = reader.waitForResponse('**/api/v1/skill-center/?view=all&page=1', {
				timeout: 15000
			});
			await reader.locator('a[href="/workspace"]:visible').first().click();
			await expect(reader).toHaveURL(/\/workspace\/skills$/);
			await (await before).finished();
			expect(await reader.evaluate(() => performance.timeOrigin)).toBe(origin);
			remove.resolve();
			await choice(pack, '添加').click();
			await expect(choice(pack, '移除')).toBeEnabled();
			await expect(pack.getByText('已禁用', { exact: true })).toBeVisible();
			await expect(pack.getByText('不可用', { exact: true })).toBeVisible();
			await expect(error).toBeHidden();
			await reader.screenshot({ path: `${evidence}/skill-choices.png`, animations: 'disabled' });
			expect(writes).toEqual([install('native'), ...Array(3).fill(install('uploaded'))]);
			const other = await api.request.get(center, { headers: api.headers });
			const pair = (await other.json()).items.filter(
				(item: { key: string }) => item.key === INVOICE
			);
			expect(pair).toHaveLength(2);
			for (const row of pair)
				expect(row).toMatchObject({ added: false, enabled: true, published: false });
			await post(api, skill + '/access/update', { published: true });
			await reader.reload();
			await choice(manual, '移除').click();
			await expect(manual.getByText('默认', { exact: true })).toBeVisible();
			await expect(manual.getByText('可用', { exact: true })).toBeVisible();
			await expect(manual.getByRole('button')).toHaveCount(1);
			await expect(manual.getByRole('button', { name: '下载' })).toBeVisible();
			await mine.click();
			await expect(manual).toHaveCount(0);
			await expect(pack).toBeVisible();
			await post(api, file + '/access', { access_grants: [] });
			await choice(pack, '移除').click();
			await expect(error).toBeVisible();
			await expect(reader.getByText('没有找到技能')).toBeVisible();
			await post(api, file + '/access', { access_grants });
			await reader.reload();
			await mine.click();
			await expect(choice(pack, '移除')).toBeEnabled();
			await expect(pack.getByText('已禁用', { exact: true })).toBeVisible();
			await expect(manual).toHaveCount(0);
			errors();
		} finally {
			release.resolve();
			remove.resolve();
			await context.close();
		}
	} finally {
		try {
			if (uploaded) await removeQuietly(api, file);
		} finally {
			await cleanUp(api, { skills: native, userId: member.id });
		}
	}
	check(0);
});
