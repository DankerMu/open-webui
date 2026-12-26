import JSZip from 'jszip';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { expect, type BrowserContext, type Locator, type Page } from '@playwright/test';
import {
	addGroup,
	addMember,
	addSkill,
	cleanUp,
	collectErrors,
	openMemberContext,
	runPrefix
} from './agent-fixtures';
import { admin, post, test } from './ocu-auth';
import { evidence } from './ocu-fixtures';
import { hold } from './chat-send-fixtures';
import {
	DEEP_LINK,
	INVOICE,
	INVOICE_FIXTURE,
	SKILLS_PATH,
	UPLOAD_PATH,
	openInChinese,
	overlapPackageAccess,
	removeQuietly,
	uploadRaw
} from './ocu-skill-fixtures';

const center = '/api/v1/skill-center/';
const install = (kind: string) => `${center}${kind}/${INVOICE}/install`;
const choice = (card: Locator, name: '添加' | '移除') =>
	card.getByRole('button', { name, exact: true });

async function openReader(context: BrowserContext) {
	await context.addInitScript(() => localStorage.setItem('locale', 'zh-CN'));
	const reader = await context.newPage();
	reader.setDefaultTimeout(15_000);
	await reader.route('**/api/v1/auths/', async (route) => {
		const response = await route.fetch();
		const session = await response.json();
		session.permissions.workspace = {};
		await route.fulfill({ response, json: session });
	});
	return reader;
}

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
			const reader = await openReader(context);
			const errors = collectErrors(reader, [
				{ path: install('native'), status: 400, times: 1, clientLog: false },
				{ path: install('uploaded'), status: 404, times: 1, clientLog: false }
			]);
			await reader.goto('/workspace/skills');
			const employee = await admin(reader);
			const all = reader.getByRole('tab', { name: '全部' });
			const mine = reader.getByRole('tab', { name: '我的' });
			const manual = reader.locator('#skill-item-native-' + INVOICE);
			const pack = reader.locator('#skill-item-uploaded-' + INVOICE);
			const error = reader.getByText('发生错误', { exact: true });
			for (const card of [manual, pack]) {
				await expect(card).toBeVisible();
				await expect(card.locator('button, a, [role="switch"]')).toHaveCount(2);
				await expect(card.getByRole('button', { name: '下载', exact: true })).toBeEnabled();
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

async function expectOriginalZip(reader: Page, button: Locator) {
	const [file] = await Promise.all([reader.waitForEvent('download'), button.click()]);
	expect(file.suggestedFilename()).toBe(INVOICE + '.zip');
	const chunks: Buffer[] = [];
	for await (const chunk of await file.createReadStream()) chunks.push(Buffer.from(chunk));
	const bytes = Buffer.concat(chunks);
	expect(bytes).toEqual(readFileSync(INVOICE_FIXTURE));
	expect(createHash('sha256').update(bytes).digest('hex')).toBe(
		'd421e2f8c090b3cf6b43784077603066e39462964a6ef193b92fec7a2333080c'
	);
}

async function retireDownload(reader: Page, button: Locator, path: string) {
	const ready = Promise.withResolvers<void>();
	const release = Promise.withResolvers<void>();
	await reader.route(
		'**' + path,
		async (route) => {
			const response = await route.fetch();
			expect(response.status()).toBe(200);
			ready.resolve();
			await release.promise;
			await route.fulfill({ response });
		},
		{ times: 1 }
	);
	try {
		await button.dblclick();
		await ready.promise;
		await expect(button).toBeDisabled();
		// A changed credential retires the page. The member fixture signs back in on reload.
		await reader.evaluate(() => localStorage.removeItem('token'));
		const reloaded = reader.waitForEvent('load');
		release.resolve();
		await reloaded;
		await expect(button).toBeEnabled();
	} finally {
		release.resolve();
	}
}

async function exercisePackageDownload(reader: Page, path: string, revoke: () => Promise<void>) {
	const card = reader.locator('#skill-item-uploaded-' + INVOICE);
	const button = card.getByRole('button', { name: '下载', exact: true });
	const failure = reader.getByText('下载失败', { exact: true });
	const requests: string[] = [];
	const files: string[] = [];
	reader.on('download', (file) => files.push(file.suggestedFilename()));
	reader.on('request', (request) => {
		const { pathname, search } = new URL(request.url());
		if (pathname.startsWith(SKILLS_PATH) || pathname.endsWith('/install'))
			requests.push(request.method() + ' ' + pathname + search);
	});
	await reader.goto('/workspace/skills');
	await expect(card.getByText('发票助手', { exact: true })).toBeVisible();
	await expect(choice(card, '添加')).toBeEnabled();
	await expect(button).toBeEnabled();
	const urls = await reader.evaluateHandle(() => {
		const live = new Set<string>();
		const create = URL.createObjectURL;
		const revoke = URL.revokeObjectURL;
		let created = 0;
		URL.createObjectURL = (file) => {
			const url = create(file);
			if (file instanceof Blob && file.type === 'application/zip') {
				live.add(url);
				created++;
			}
			return url;
		};
		URL.revokeObjectURL = (url) => {
			live.delete(url);
			revoke(url);
		};
		return () => [created, live.size];
	});
	await button.hover();
	await expect(reader.getByRole('tooltip').filter({ hasText: '下载' })).toHaveCSS('opacity', '1');
	await reader.screenshot({
		path: `${evidence}/skill-package-download.png`,
		animations: 'disabled'
	});
	await expectOriginalZip(reader, button);
	expect(await urls.evaluate((counts) => counts())).toEqual([1, 0]);
	const employee = await admin(reader);
	const state = async () => {
		const list = await reader.request.get(center, { headers: employee.headers });
		expect(list.status()).toBe(200);
		return (await list.json()).items.find(
			(item: { kind: string; key: string }) => item.kind === 'uploaded' && item.key === INVOICE
		);
	};
	expect(await state()).toMatchObject({ added: false, disabled: false, published: false });
	const added = await reader.request.put(install('uploaded'), { data: { added: true } });
	expect(added.status()).toBe(200);
	await post(employee, `${SKILLS_PATH}/${INVOICE}/toggle`, { enabled: false });
	await reader.reload();
	await expect(card.getByText('已禁用', { exact: true })).toBeVisible();
	await reader.route('**' + path, (route) => route.abort(), { times: 1 });
	await button.click();
	await expect(failure).toBeVisible();
	await expect(button).toBeEnabled();
	await expectOriginalZip(reader, button);
	expect(await state()).toMatchObject({ added: true, disabled: true, published: false });
	await expect(failure).toBeHidden();
	await retireDownload(reader, button, path);
	await revoke();
	const denied = reader.waitForResponse('**' + path);
	await button.click();
	expect((await denied).status()).toBe(404);
	await expect(failure).toBeVisible();
	await expect(button).toBeEnabled();
	expect(requests).toEqual(Array(5).fill('GET ' + path));
	expect(files).toEqual([INVOICE + '.zip', INVOICE + '.zip']);
}

test('a reader downloads the original package before adding and while disabled', async ({
	page,
	browser
}) => {
	test.setTimeout(120_000);
	const check = collectErrors(page);
	await openInChinese(page);
	const api = await admin(page);
	const file = `${SKILLS_PATH}/${INVOICE}`;
	const path = file + '/download';
	const member = await addMember(api, runPrefix('download'));
	let uploaded = false;
	try {
		await uploadRaw(api, INVOICE_FIXTURE);
		uploaded = true;
		await post(api, file + '/display-name', { display_name: '发票助手' });
		await post(api, file + '/access', {
			access_grants: [{ principal_type: 'user', principal_id: member.id, permission: 'read' }]
		});
		const context = await openMemberContext(browser, member);
		try {
			const reader = await openReader(context);
			const errors: string[] = [];
			reader.on('pageerror', (error) => errors.push(String(error)));
			reader.on('console', (message) => {
				if (message.type() === 'error')
					errors.push(
						new URL(message.location().url || 'about:blank').pathname + ' ' + message.text()
					);
			});
			await exercisePackageDownload(reader, path, async () => {
				await post(api, file + '/access', { access_grants: [] });
			});
			expect(errors).toEqual([
				path + ' Failed to load resource: net::ERR_FAILED',
				expect.stringContaining(
					path + ' Failed to load resource: the server responded with a status of 404'
				)
			]);
		} finally {
			await context.close();
		}
	} finally {
		try {
			if (uploaded) await removeQuietly(api, file);
		} finally {
			await cleanUp(api, { userId: member.id });
		}
	}
	check(0);
});

async function publishBoth(editor: Page, key: string, changeGrants: () => Promise<void>) {
	const native = '/api/v1/skills/id/' + key + '/access/update';
	const pack = SKILLS_PATH + '/' + key + '/publish';
	const card = (kind: string) => editor.locator('#skill-item-' + kind + '-' + key);
	const publish = (kind: string) => card(kind).getByRole('switch', { name: '发布', exact: true });
	const manual = publish('native');
	const zip = publish('uploaded');
	const errors = collectErrors(editor, [
		{ path: pack, status: 403, times: 1, clientLog: false },
		{ path: center, status: 400, times: 1, clientLog: false }
	]);
	const writes: unknown[] = [];
	editor.on('request', (request) => {
		const path = new URL(request.url()).pathname;
		if (request.method() === 'POST' && [pack, native].includes(path))
			writes.push([path, request.postDataJSON()]);
	});
	await editor.reload();
	await expect(manual).toBeEnabled();
	await expect(zip).toBeEnabled();
	await expect(editor.getByRole('button', { name: '访问', exact: true })).toHaveCount(0);
	await expect(editor.getByRole('button', { name: '管理 · 脚本包', exact: true })).toHaveCount(0);
	const error = editor.getByText('发生错误', { exact: true });
	await editor.route('**' + pack, (route) => route.fulfill({ status: 403, json: {} }), {
		times: 1
	});
	await zip.click();
	await expect(error).toBeVisible();
	await expect(zip).toBeEnabled();
	await expect(zip).not.toBeChecked();
	await expect(error).toBeHidden();

	// Admin changes both lists after the employee's click. Only the native POST commits;
	// its reply falsely says private, then the first recovery read fails.
	const release = Promise.withResolvers<void>();
	await editor.route(
		'**' + native,
		async (route) => {
			await release.promise;
			const response = await route.fetch();
			expect(response.status()).toBe(200);
			await route.fulfill({ response, json: { id: key, access_grants: [] } });
		},
		{ times: 1 }
	);
	const pending = editor.waitForRequest('**' + native);
	try {
		await manual.dblclick();
		await pending;
		await expect(manual).toBeDisabled();
		await expect(zip).toBeDisabled();
		await changeGrants();
		await editor.route(
			(url) => url.pathname === center,
			(route) => route.fulfill({ status: 400, json: {} }),
			{ times: 1 }
		);
	} finally {
		release.resolve();
	}
	await expect(
		editor.locator('[data-sonner-toast]').getByText('发生错误', { exact: true })
	).toBeVisible();
	await expect(editor.getByRole('alert').getByRole('button', { name: '重试' })).toBeVisible();
	await expect(manual).toHaveCount(0);
	await editor.getByRole('button', { name: '重试', exact: true }).click();
	await expect(manual).toBeChecked();
	await expect(zip).not.toBeChecked();
	await expect(error).toBeHidden();
	await editor.route(
		'**' + pack,
		async (route) => {
			const response = await route.fetch();
			expect(await response.json()).toEqual({ name: key, published: true });
			await route.fulfill({ response, json: { name: key, published: false } });
		},
		{ times: 1 }
	);
	await zip.click();
	await expect(error).toBeVisible();
	await expect(zip).toBeEnabled();
	await expect(zip).toBeChecked();
	await expect(error).toBeHidden();
	await editor.screenshot({ path: evidence + '/skill-publication.png', animations: 'disabled' });
	expect(writes).toEqual([
		[pack, { published: true }],
		[native, { published: true }],
		[pack, { published: true }]
	]);
	const current = async (published: boolean) => {
		const response = await editor.request.get(center);
		const items = (await response.json()).items.filter((item: { key: string }) => item.key === key);
		expect(items).toHaveLength(2);
		expect(items).toEqual(
			expect.arrayContaining([
				expect.objectContaining({ kind: 'native', published, is_active: false, added: false }),
				expect.objectContaining({ kind: 'uploaded', published, disabled: true, added: false })
			])
		);
	};
	await current(true);
	// A manager without the public sharing permission can still remove existing wildcards.
	await editor.route('**/api/v1/auths/', async (route) => {
		const response = await route.fetch();
		const session = await response.json();
		session.permissions.sharing.public_skills = false;
		await route.fulfill({ response, json: session });
	});
	await editor.reload();
	for (const control of [manual, zip]) {
		await expect(control).toBeChecked();
		await control.click();
		await expect(control).toHaveCount(0);
	}
	await expect(card('native').getByText('未发布', { exact: true })).toBeVisible();
	await expect(card('uploaded').getByText('未发布', { exact: true })).toBeVisible();
	await expect(manual).toHaveCount(0);
	await expect(zip).toHaveCount(0);
	await expect(error).toBeHidden();
	await current(false);
	expect(writes.slice(3)).toEqual([
		[native, { published: false }],
		[pack, { published: false }]
	]);
	errors();
}

test('a writer publishes and withdraws the two same-key skills without replaying named grants', async ({
	page,
	browser
}) => {
	test.setTimeout(120_000);
	const check = collectErrors(page);
	await openInChinese(page);
	const api = await admin(page);
	const key = runPrefix('publish');
	const member = await addMember(api, key, '技能作者');
	const groups: string[] = [];
	const skills: string[] = [];
	const path = SKILLS_PATH + '/' + key;
	const native = '/api/v1/skills/id/' + key;
	let uploaded = false;
	try {
		const context = await openMemberContext(browser, member);
		try {
			await context.addInitScript(() => localStorage.setItem('locale', 'zh-CN'));
			const editor = await context.newPage();
			await editor.goto('/workspace/skills');
			const employee = await admin(editor);
			// A unique English key avoids reusing package names reserved by earlier owners.
			const archive = new JSZip().file(
				'SKILL.md',
				'---\nname: ' + key + '\ndescription: 汇总本周的工作安排。\n---\nWeekly plan'
			);
			const result = await editor.request.post(UPLOAD_PATH, {
				data: await archive.generateAsync({ type: 'nodebuffer' }),
				headers: { ...employee.headers, 'Content-Type': 'application/zip' }
			});
			expect(result.status()).toBe(200);
			uploaded = true;
			await post(api, path + '/display-name', { display_name: '每周计划' });
			await post(employee, path + '/toggle', { enabled: false });
			await post(api, '/api/v1/skills/create', {
				id: key,
				name: '每周计划',
				description: '汇总本周的工作安排。',
				content: 'Weekly plan'
			});
			skills.push(key);
			await post(api, native + '/toggle');
			const writer = ['read', 'write'].map((permission) => ({
				principal_type: 'user',
				principal_id: member.id,
				permission
			}));
			const group = (id: string) => ({
				principal_type: 'group',
				principal_id: id,
				permission: 'read'
			});
			const replace = async (index: number) => {
				groups.push(await addGroup(api, key + '-' + index));
				const grant = group(groups[index]);
				await post(api, native + '/access/update', { access_grants: [...writer, grant] });
				await post(api, path + '/access', { access_grants: [grant] });
			};
			await replace(0);
			await publishBoth(editor, key, () => replace(1));
			const detail = await api.request.get(native, { headers: api.headers });
			const listing = await api.request.get(SKILLS_PATH + '/admin', { headers: api.headers });
			const stored = (await detail.json()).access_grants;
			expect(stored).toHaveLength(3);
			expect(stored).toEqual(
				expect.arrayContaining([...writer, group(groups[1])].map((g) => expect.objectContaining(g)))
			);
			const pack = (await listing.json()).find((row: { name: string }) => row.name === key);
			expect(pack.access_grants).toEqual([group(groups[1])]);
		} finally {
			await context.close();
		}
	} finally {
		try {
			if (uploaded) await removeQuietly(api, path);
		} finally {
			await cleanUp(api, { skills, groups, userId: member.id });
		}
	}
	check(0);
});

test('administrator grants separate access to same-key skills and a management-only package', async ({
	page
}) => {
	test.setTimeout(120_000);
	page.setDefaultTimeout(12_000);
	const path = SKILLS_PATH + '/' + INVOICE;
	const native = '/api/v1/skills/id/' + INVOICE;
	const check = collectErrors(page, [
		{ path: path + '/access', status: 403, times: 1, clientLog: false }
	]);
	await openInChinese(page);
	const api = await admin(page);
	const prefix = runPrefix('access');
	const member = await addMember(api, prefix, '临时同事');
	const groups: string[] = [];
	const skills: string[] = [];
	let uploaded = false;
	try {
		await uploadRaw(api, INVOICE_FIXTURE);
		uploaded = true;
		await addSkill(api, { id: INVOICE, name: '编写发票' });
		skills.push(INVOICE);
		groups.push(await addGroup(api, prefix));
		const userGrant = { principal_type: 'user', principal_id: member.id, permission: 'read' };
		const groupGrant = { principal_type: 'group', principal_id: groups[0], permission: 'read' };
		const manual = page.locator('#skill-item-native-' + INVOICE);
		const pack = page.locator('#skill-item-uploaded-' + INVOICE);
		const access = (row: Locator) => row.getByRole('button', { name: '访问', exact: true });
		const published = (row: Locator) => row.getByRole('switch', { name: '发布', exact: true });
		const dialog = page.getByRole('dialog').last();
		const visibility = dialog.locator('select#models');
		const level = dialog.getByRole('combobox', { name: '访问级别' });
		const packageGrants = async () => {
			const res = await api.request.get(SKILLS_PATH + '/admin', { headers: api.headers });
			return (await res.json()).find((item: { name: string }) => item.name === INVOICE)
				.access_grants;
		};
		const nativeGrants = async () => {
			const res = await api.request.get(native, { headers: api.headers });
			return (await res.json()).access_grants;
		};
		const add = async (name: string) => {
			await dialog.getByRole('button', { name: '添加访问' }).click();
			await dialog.getByRole('button', { name: new RegExp(name) }).click();
			await dialog.getByRole('button', { name: '添加', exact: true }).click();
		};
		const remove = async (name: string) => {
			await dialog
				.locator('div.justify-between')
				.filter({ hasText: name })
				.last()
				.getByRole('button')
				.click();
		};
		const requests: string[] = [];
		page.on('request', (req) => {
			const pathname = new URL(req.url()).pathname;
			if (pathname.startsWith(SKILLS_PATH) || pathname.startsWith(native))
				requests.push(req.method() + ' ' + pathname);
		});
		await page.goto('/workspace/skills');
		await expect(access(manual)).toBeEnabled();
		await expect(access(pack)).toBeEnabled();
		expect(requests).not.toContain('GET ' + SKILLS_PATH + '/admin');
		await access(manual).click();
		await expect(visibility).toHaveValue('private');
		await page.keyboard.press('Escape');
		await expect(dialog).toHaveCount(0);
		expect(requests.filter((req) => req.startsWith('POST'))).toEqual([]);
		await access(manual).click();
		await add('临时同事');
		await expect(level).toBeEnabled();
		await level.selectOption('write');
		await expect
			.poll(nativeGrants)
			.toEqual(
				expect.arrayContaining([
					expect.objectContaining(userGrant),
					expect.objectContaining({ ...userGrant, permission: 'write' })
				])
			);
		await visibility.selectOption('public');
		await expect(published(manual)).toBeChecked();
		await expect(published(pack)).not.toBeChecked();
		await remove('临时同事');
		await expect
			.poll(nativeGrants)
			.toEqual([expect.objectContaining({ principal_id: '*', permission: 'read' })]);
		await page.keyboard.press('Escape');
		await published(manual).click();
		await expect(published(manual)).not.toBeChecked();
		await access(manual).click();
		await expect(visibility).toHaveValue('private');
		await page.keyboard.press('Escape');

		await access(pack).click();
		await add(prefix + '-group');
		await expect.poll(packageGrants).toEqual([groupGrant]);
		await expect(level).toHaveCount(0);
		await expect(visibility).toBeEnabled();
		await page.keyboard.press('Escape');
		await published(pack).click();
		await expect(published(pack)).toBeChecked();
		await access(pack).click();
		await expect(visibility).toHaveValue('public');
		await visibility.selectOption('private');
		await expect(published(pack)).not.toBeChecked();
		await expect.poll(packageGrants).toEqual([groupGrant]);
		await page.keyboard.press('Escape');

		// The old settings overlay can still edit the same package over a mounted center.
		await page.goto('/workspace/skills' + new URL(DEEP_LINK, page.url()).search);
		await expect(published(pack)).not.toBeChecked();
		await page.locator('[data-cy="ocu-skills-access-' + INVOICE + '"]').click();
		await expect(visibility).toHaveValue('private');
		await visibility.selectOption('public');
		await expect(published(pack)).toBeChecked();
		await visibility.selectOption('private');
		await expect.poll(packageGrants).toEqual([groupGrant]);
		await expect(published(pack)).not.toBeChecked();
		const manage = page.getByRole('button', { name: '管理 · 脚本包', exact: true });
		const writes = () => requests.filter((req) => req === 'POST ' + path + '/access').length;
		const before = writes();
		await overlapPackageAccess(page, manage, published(pack), true);
		expect(writes()).toBe(before + 1);
		expect(await packageGrants()).toContainEqual({
			...groupGrant,
			principal_type: 'user',
			principal_id: '*'
		});
		await overlapPackageAccess(page, access(pack), published(pack), false);
		expect(writes()).toBe(before + 2);
		expect(await packageGrants()).toEqual([groupGrant]);
		await page.goto('/workspace/skills');

		// Project only the personal list. The full administration list and access writes stay real.
		await page.route(
			(url) => url.pathname === center,
			async (route) => {
				const response = await route.fetch();
				const body = await response.json();
				const items = body.items.filter(
					(item: { kind: string; key: string }) => item.kind !== 'uploaded' || item.key !== INVOICE
				);
				await route.fulfill({
					response,
					json: { items, total: body.total - (body.items.length - items.length) }
				});
			}
		);
		await page.reload();
		await expect(manual).toBeVisible();
		await expect(pack).toHaveCount(0);
		await manage.click();
		await expect(dialog).toContainText(INVOICE);
		await expect(dialog.getByRole('button', { name: /下载|添加/ })).toHaveCount(0);
		await access(dialog).click();
		await expect(dialog.getByText(prefix + '-group')).toBeVisible();
		await page.screenshot({ path: evidence + '/skill-access.png', animations: 'disabled' });
		await page.route(
			'**' + path + '/access',
			(route) => route.fulfill({ status: 403, json: { detail: '禁止修改授权' } }),
			{ times: 1 }
		);
		await remove(prefix + '-group');
		await expect(page.getByText('禁止修改授权', { exact: true })).toBeVisible();
		await expect(dialog.getByText(prefix + '-group')).toBeVisible();
		expect(await packageGrants()).toEqual([groupGrant]);
		const checkRead = await hold(page, SKILLS_PATH + '/admin', 'GET');
		const beforeRemoval = writes();
		try {
			await remove(prefix + '-group');
			await checkRead.reached;
			await page.keyboard.press('Escape');
			await expect(page.getByRole('dialog')).toHaveCount(1);
		} finally {
			checkRead.release();
		}
		await expect.poll(packageGrants).toEqual([]);
		expect(writes()).toBe(beforeRemoval + 1);
		await access(dialog).click();
		await expect(visibility).toHaveValue('private');
		await expect(dialog.getByText(prefix + '-group')).toHaveCount(0);
		await expect(pack).toHaveCount(0);
		expect(requests).not.toContain('GET ' + path + '/download');
		expect(await nativeGrants()).toEqual([]);
	} finally {
		try {
			if (uploaded) await removeQuietly(api, path);
		} finally {
			await cleanUp(api, { skills, groups, userId: member.id });
		}
	}
	check();
});
