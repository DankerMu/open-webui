import { expect, type Page } from '@playwright/test';
import { createHash } from 'node:crypto';
import {
	addMember,
	addSkill,
	cleanUp,
	collectErrors,
	openMemberContext,
	runPrefix
} from './agent-fixtures';
import { admin, post, test, type Admin } from './ocu-auth';
import { evidence } from './ocu-fixtures';
import {
	archive,
	byCy,
	openInChinese,
	removeQuietly,
	SKILLS_PATH,
	UPLOAD_PATH,
	uploadRaw
} from './ocu-skill-fixtures';

const start = (page: Page) => page.getByRole('button', { name: '上传脚本包', exact: true });
const input = (page: Page) => byCy(page, 'ocu-skills-upload');
const center = '/api/v1/skill-center/';
const digest = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');

async function managedPackage(api: Admin, name: string) {
	const list = await api.request.get(SKILLS_PATH + '/admin', { headers: api.headers });
	expect(list.status()).toBe(200);
	return (await list.json()).find((row: { name: string }) => row.name === name);
}

async function send(
	editor: Page,
	data: Buffer | string,
	status: number,
	expected: string,
	owner = editor.request
) {
	const response = editor.waitForResponse('**' + UPLOAD_PATH);
	const picker = input(editor);
	if (status === 413) {
		// Build the oversized body in Chromium instead of passing it over Playwright's 50 MiB pipe.
		await picker.evaluate((el: HTMLInputElement) => {
			const files = new DataTransfer();
			files.items.add(new File([new Uint8Array(50 * 1024 * 1024 + 1)], 'large.zip'));
			el.files = files.files;
			el.dispatchEvent(new Event('change'));
		});
	} else {
		await picker.setInputFiles(
			typeof data === 'string'
				? data
				: {
						name: 'plan.zip',
						mimeType: 'application/zip',
						buffer: data
					}
		);
	}
	const reply = await response;
	expect(reply.status()).toBe(status);
	expect(reply.request().headers()['content-type']).toBe('application/zip');
	if (status === 200) {
		// Chromium omits file-backed POST data from the trace. Verify the stored bytes instead.
		const original = await owner.get(SKILLS_PATH + '/' + expected + '/download');
		expect(original.status()).toBe(200);
		expect(await original.body()).toEqual(data);
		await expect(picker).toHaveCount(0);
	} else {
		// Chromium can evict a file POST's response from its inspector cache.
		await expect(byCy(editor, 'ocu-skills-upload-error')).toHaveText(expected);
		await expect(picker).toBeEnabled();
	}
}

// Playwright gives fixture teardown a separate time budget. If reopening
// fails, it retains the click error and still removes this run's rows.
const employeeTest = test.extend<{
	upload: { api: Admin; name: string; memberId: string; editor: Page; conflict: Buffer };
}>({
	upload: async ({ page, browser }, use) => {
		const check = collectErrors(page);
		await openInChinese(page);
		const api = await admin(page);
		const name = runPrefix('plan');
		const other = name + '-other';
		const conflict = await archive(other, '另一个包');
		const member = await addMember(api, name);
		try {
			await uploadRaw(api, conflict);
			const context = await openMemberContext(browser, member);
			try {
				await context.addInitScript(() => localStorage.setItem('locale', 'zh-CN'));
				const editor = await context.newPage();
				await use({ api, name, memberId: member.id, editor, conflict });
			} finally {
				await context.close();
			}
		} finally {
			const cleanup = await Promise.allSettled(
				[name, other].map(async (key) => {
					await removeQuietly(api, SKILLS_PATH + '/' + key);
					expect(await managedPackage(api, key), key).toBeUndefined();
				})
			);
			await cleanUp(api, { userId: member.id });
			expect(cleanup.filter((result) => result.status === 'rejected')).toEqual([]);
		}
		check(0);
	}
});

employeeTest(
	'an employee uploads and replaces a private ZIP without losing grants or preferences',
	async ({ upload }) => {
		test.setTimeout(120_000);
		const { api, name, memberId, editor, conflict } = upload;
		const path = SKILLS_PATH + '/' + name;
		const managed = () => managedPackage(api, name);
		const errors = collectErrors(
			editor,
			[400, 409, 413].map((status) => ({
				path: UPLOAD_PATH,
				status,
				times: 1,
				clientLog: false
			}))
		);
		const total = editor.locator('[data-workspace-tab="skills"] span').nth(1);
		const card = editor.locator('#skill-item-uploaded-' + name);
		await editor.goto('/workspace/skills');
		const employee = await admin(editor);
		const before = (await (await editor.request.get(center)).json()).total;
		await expect(total).toHaveText(String(before));
		const origin = await editor.evaluate(() => performance.timeOrigin);
		await expect(start(editor)).toBeEnabled();
		await editor.getByRole('textbox', { name: '搜索技能' }).fill('明年计划');
		await expect(editor.getByText('没有找到技能')).toBeVisible();
		await start(editor).click();
		const dialog = editor.getByRole('dialog');
		for (const text of ['默认私有', '未经审核', '新建沙箱', '重建', '60–420', '同名']) {
			await expect(dialog).toContainText(text);
		}
		await editor.screenshot({ path: evidence + '/skill-upload.png', animations: 'disabled' });
		const first = await archive(name, '第一版计划');
		const receipt = editor.locator('[data-sonner-toast]').filter({ hasText: name + '.zip' });
		// Report a blocked pointer action before it can consume the entire test budget.
		const pointer = { timeout: 15_000 };
		// Start hovering as the receipt appears: the pointer can pause its dismissal.
		await Promise.all([send(editor, first, 200, name), receipt.hover(pointer)]);
		await expect(receipt).toContainText('文件上传成功');
		await expect(receipt).toContainText(digest(first).slice(0, 12));
		await expect(card).toContainText('第一版计划');
		await expect(card).toContainText('未发布');
		await expect(total).toHaveText(String(before + 1));
		expect(await managed()).toMatchObject({
			created_by: memberId,
			access_grants: [],
			zip_sha256: digest(first)
		});
		const grant = { principal_type: 'user', principal_id: memberId, permission: 'read' };
		await post(api, path + '/display-name', { display_name: '每周计划' });
		await post(api, path + '/access', { access_grants: [grant] });
		await post(employee, path + '/publish', { published: true });
		await post(employee, path + '/toggle', { enabled: false });
		const saved = await managed();
		expect(saved.access_grants).toContainEqual(grant);
		expect(saved.access_grants).toContainEqual({ ...grant, principal_id: '*' });
		await expect(receipt).toBeVisible();
		await card.hover(pointer);
		await expect(receipt).toBeHidden();
		await start(editor).click(pointer);
		await expect(dialog).toBeVisible();
		for (const [file, status, detail] of [
			[conflict, 409, "skill '" + name + "-other' already exists"],
			[
				Buffer.from('not a zip'),
				400,
				"not a readable ZIP archive (BadZipFile: 'File is not a zip file')"
			],
			['large.zip', 413, 'skill ZIP exceeds 50 MB']
		] as const) {
			await send(editor, file, status, detail);
			expect(await managed()).toEqual(saved);
			await expect(total).toHaveText(String(before + 1));
		}
		const second = await archive(name, '第二版计划');
		await send(editor, second, 200, name);
		for (const label of ['每周计划', '第二版计划', '已禁用', '已发布'])
			await expect(card).toContainText(label);
		await expect(total).toHaveText(String(before + 1));
		expect(await managed()).toMatchObject({
			name,
			created_by: memberId,
			display_name: '每周计划',
			access_grants: saved.access_grants,
			zip_sha256: digest(second)
		});
		expect(await editor.evaluate(() => performance.timeOrigin)).toBe(origin);
		await editor.route('**/api/v1/auths/', async (route) => {
			const response = await route.fetch();
			const session = await response.json();
			session.permissions.workspace.skills = false;
			await route.fulfill({ response, json: session });
		});
		await editor.reload();
		await expect(card).toBeVisible();
		await expect(start(editor)).toHaveCount(0);
		await expect(input(editor)).toHaveCount(0);
		await expect(card.getByRole('button', { name: '删除' })).toHaveCount(0);
		errors();
	}
);

test('an administrator sees the replacement receipt outside the personal list', async ({
	page,
	browser
}) => {
	const check = collectErrors(page);
	await openInChinese(page);
	const api = await admin(page);
	const name = runPrefix('private');
	const member = await addMember(api, name);
	try {
		const owner = await openMemberContext(browser, member);
		try {
			const first = await owner.request.post(UPLOAD_PATH, {
				data: await archive(name, '员工私有包'),
				headers: { 'Content-Type': 'application/zip' }
			});
			expect(first.status()).toBe(200);
			// Only project the personal listing. The owner, management API and ZIP are real.
			await page.route(
				(url) => url.pathname === center,
				(route) => route.fulfill({ json: { items: [], total: 0 } })
			);
			await page.goto('/workspace/skills');
			const origin = await page.evaluate(() => performance.timeOrigin);
			const total = page.locator('[data-workspace-tab="skills"] span').nth(1);
			const empty = page.getByText('没有找到技能');
			await expect(empty).toBeVisible();
			await expect(total).toHaveText('0');
			await start(page).click();
			const replacement = await archive(name, '管理员更新');
			const refreshed = page.waitForResponse(
				(response) => new URL(response.url()).pathname === center
			);
			await send(page, replacement, 200, name, owner.request);
			const confirmation = page.locator('[data-sonner-toast]').filter({ hasText: '文件上传成功' });
			await expect(confirmation).toContainText(name + '.zip');
			await expect(confirmation).toContainText(digest(replacement).slice(0, 12));
			expect((await refreshed).status()).toBe(200);
			await expect(empty).toBeVisible();
			await expect(total).toHaveText('0');
			await expect(page.locator('#skill-item-uploaded-' + name)).toHaveCount(0);
			await expect(page.getByRole('button', { name: /^(下载|添加)$/ })).toHaveCount(0);
			expect(await page.evaluate(() => performance.timeOrigin)).toBe(origin);
			expect(await managedPackage(api, name)).toMatchObject({
				created_by: member.id,
				access_grants: [],
				description: '管理员更新',
				zip_sha256: digest(replacement)
			});
			// The receipt covers Manage, and hovering over it pauses its dismissal.
			await empty.hover();
			await expect(confirmation).toBeHidden();
			await page.getByRole('button', { name: '管理 · 脚本包' }).click();
			const remove = byCy(page, 'ocu-skills-delete-' + name);
			await expect(remove).toBeVisible();
			await remove.click();
			const dialog = page.getByRole('dialog', { name: '要删除此技能吗？' });
			await expect(dialog).toContainText(name);
			await dialog.getByRole('button', { name: '确认', exact: true }).click();
			await expect(remove).toHaveCount(0);
			await expect(total).toHaveText('0');
			expect(await managedPackage(api, name)).toBeUndefined();
		} finally {
			await owner.close();
		}
	} finally {
		try {
			await removeQuietly(api, SKILLS_PATH + '/' + name);
		} finally {
			await cleanUp(api, { userId: member.id });
		}
	}
	check(0);
});

test('an owner confirms package deletion on the last page without touching the same native key', async ({
	page,
	browser
}) => {
	test.setTimeout(120_000);
	const check = collectErrors(page);
	await openInChinese(page);
	const api = await admin(page);
	const name = runPrefix('delete');
	const path = SKILLS_PATH + '/' + name;
	const member = await addMember(api, name);
	const skills: string[] = [];
	try {
		const context = await openMemberContext(browser, member);
		try {
			await context.addInitScript(() => localStorage.setItem('locale', 'zh-CN'));
			const editor = await context.newPage();
			const errors = collectErrors(editor, [{ path, status: 403, times: 1, clientLog: false }]);
			await editor.goto('/workspace/skills');
			const employee = await admin(editor);
			const before = (await (await editor.request.get(center)).json()).total;
			const response = await editor.request.post(UPLOAD_PATH, {
				data: await archive(name, '每周报告'),
				headers: { 'Content-Type': 'application/zip' }
			});
			expect(response.status()).toBe(200);
			await post(employee, path + '/display-name', { display_name: '每周总结' });
			// All newly created native rows precede the package, even on tied timestamps.
			for (let i = 0; i < 30; i++) {
				const id = i ? name + '-' + i : name;
				await addSkill(employee, { id, name: '报告 ' + id });
				skills.push(id);
			}
			await editor.reload();
			const total = editor.locator('[data-workspace-tab="skills"] span').nth(1);
			const rows = editor.locator('[id^="skill-item-"]');
			const native = editor.locator('#skill-item-native-' + name);
			const pack = editor.locator('#skill-item-uploaded-' + name);
			const remove = pack.getByRole('button', { name: '删除', exact: true });
			await editor.getByRole('textbox', { name: '搜索技能' }).fill(name);
			await expect(total).toHaveText(String(before + 31));
			await expect(native).toBeVisible();
			await editor.getByRole('button', { name: 'Page 2', exact: true }).click();
			await expect(rows).toHaveCount(1);
			await expect(remove).toBeEnabled();
			const deletes: string[] = [];
			editor.on('request', (request) => {
				if (request.method() === 'DELETE') deletes.push(new URL(request.url()).pathname);
			});
			const dialog = editor.getByRole('dialog', { name: '要删除此技能吗？' });
			await remove.click({ modifiers: ['Shift'] });
			for (const text of ['脚本包', name, '每周总结', '保留', '重建'])
				await expect(dialog).toContainText(text);
			await editor.screenshot({
				path: evidence + '/skill-package-delete.png',
				animations: 'disabled'
			});
			await dialog.getByRole('button', { name: '取消', exact: true }).click();
			await expect(dialog).toHaveCount(0);
			expect(deletes).toEqual([]);
			await editor.route('**' + path, (route) =>
				deletes.length === 1
					? route.fulfill({ status: 403, json: { detail: '删除被拒绝' } })
					: route.continue()
			);
			await remove.click();
			await dialog.getByRole('button', { name: '确认', exact: true }).click();
			await expect(editor.getByText('删除被拒绝', { exact: true })).toBeVisible();
			await expect(remove).toBeEnabled();
			await expect(total).toHaveText(String(before + 31));
			expect(await managedPackage(api, name)).toMatchObject({ created_by: member.id });
			await remove.click();
			await dialog.getByRole('button', { name: '确认', exact: true }).click();
			await expect(native).toBeVisible();
			await expect(rows).toHaveCount(30);
			await expect(total).toHaveText(String(before + 30));
			await expect(pack).toHaveCount(0);
			expect(deletes).toEqual([path, path]);
			expect(await managedPackage(api, name)).toBeUndefined();
			expect((await editor.request.get('/api/v1/skills/id/' + name)).status()).toBe(200);
			errors();
		} finally {
			await context.close();
		}
	} finally {
		try {
			await removeQuietly(api, path);
		} finally {
			await cleanUp(api, { skills, userId: member.id });
		}
	}
	check(0);
});
