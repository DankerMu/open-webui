import { expect, type Page, type Request, type Route } from '@playwright/test';
import { admin, openAuthenticatedPage, post, test, type Admin } from './ocu-auth';
import {
	addGroup,
	addMember,
	addSkill,
	cleanUp,
	collectErrors,
	openMemberContext,
	runPrefix
} from './agent-fixtures';

const publish = (page: Page) => page.getByRole('switch', { name: '发布', exact: true });
const access = (page: Page) => page.getByRole('button', { name: '访问', exact: true });
const text = (page: Page) => page.getByRole('textbox', { name: '技能说明' });
const resource = (id: string) => `/api/v1/skills/id/${id}`;
const wildcard = { principal_type: 'user', principal_id: '*', permission: 'read' };

async function storedSkill(api: Admin, id: string) {
	const response = await api.request.get(resource(id), { headers: api.headers });
	expect(response.status()).toBe(200);
	return response.json();
}

async function saveSkill(page: Page, id?: string, status = 200) {
	const path = id ? `${resource(id)}/update` : '/api/v1/skills/create';
	const response = page.waitForResponse(`**${path}`, { timeout: 20_000 });
	await page.getByRole('button', { name: id ? '保存' : '保存并创建', exact: true }).click();
	const result = await response;
	expect(result.status()).toBe(status);
	return result.request().postDataJSON();
}

test('route /workspace/skills/editor creates privately or publishes and synchronizes administrator access', async ({
	page
}) => {
	test.setTimeout(150_000);
	page.setDefaultTimeout(20_000);
	const check = collectErrors(page);
	await openAuthenticatedPage(page);
	await page.evaluate(() => localStorage.setItem('locale', 'zh-CN'));
	const api = await admin(page);
	const prefix = runPrefix('editor');
	const group = await addGroup(api, prefix);
	const skills: string[] = [];
	try {
		for (const on of [false, true]) {
			const id = `${prefix}-${on}`;
			await page.goto('/workspace/skills/create');
			await expect(publish(page)).not.toBeChecked();
			await expect(publish(page)).toBeVisible();
			await page.getByRole('textbox', { name: '技能名称' }).fill(id);
			await text(page).fill('summary');
			if (on) await publish(page).click();
			const sent = await saveSkill(page);
			skills.push(id);
			expect(sent).toEqual({
				id,
				name: id,
				description: '',
				content: 'summary',
				...(on ? { published: true } : {})
			});
			await expect(page).toHaveURL(/\/workspace\/skills$/);
			expect((await storedSkill(api, id)).access_grants).toEqual(
				on ? [expect.objectContaining(wildcard)] : []
			);
		}
		const id = skills[1];
		const read = { principal_type: 'group', principal_id: group, permission: 'read' };
		await post(api, resource(id) + '/access/update', { access_grants: [read, wildcard] });
		await page.goto('/workspace/skills/edit?id=' + id);
		await expect(publish(page)).toBeChecked();
		await access(page).click();
		const dialog = page.getByRole('dialog');
		await dialog.locator('select#models').selectOption('private');
		await expect(dialog.getByText(prefix + '-group')).toBeVisible();
		await dialog.getByRole('combobox', { name: '访问级别' }).selectOption('write');
		await expect(dialog.getByRole('combobox', { name: '访问级别' })).toHaveValue('write');
		await page.screenshot({
			path: '.run/ui-evidence/skill-editor-access.png',
			animations: 'disabled'
		});
		await page.keyboard.press('Escape');
		await expect(dialog).toBeHidden();
		await expect(publish(page)).not.toBeChecked();
		// A directed replacement is destructive. Refuse a stale draft until access is reviewed.
		await post(api, resource(id) + '/access/update', { access_grants: [read] });
		await page.getByRole('button', { name: '保存', exact: true }).click();
		await expect(page.getByText('访问控制 · 刷新', { exact: true })).toBeVisible();
		await expect(text(page)).toHaveValue('summary');
		expect((await storedSkill(api, id)).access_grants).toEqual([expect.objectContaining(read)]);
		await page.getByText('访问控制 · 刷新', { exact: true }).click();
		await expect(dialog.locator('select#models')).toHaveValue('private');
		await expect(dialog.getByRole('combobox', { name: '访问级别' })).toHaveValue('read');
		await dialog.getByRole('combobox', { name: '访问级别' }).selectOption('write');
		await page.keyboard.press('Escape');
		await expect(dialog).toBeHidden();
		const sent = await saveSkill(page, id);
		expect(sent).not.toHaveProperty('published');
		const grants = [read, { ...read, permission: 'write' }].map((g) => expect.objectContaining(g));
		expect(sent.access_grants).toEqual(expect.arrayContaining(grants));
		await expect(page.getByText('技能更新成功')).toBeVisible();
		const stored = await storedSkill(api, id);
		expect(stored.access_grants).toHaveLength(2);
		expect(stored.access_grants).toEqual(expect.arrayContaining(grants));
		// The success toast covers the two controls at the top right while present.
		await expect(page.getByText('技能更新成功')).toBeHidden();
		await publish(page).click();
		await access(page).click();
		await expect(dialog.locator('select#models')).toHaveValue('public');
		await page.keyboard.press('Escape');
		await expect(dialog).toBeHidden();
		await post(api, resource(id) + '/access/update', { access_grants: [read] });
		expect(await saveSkill(page, id)).toEqual({
			id,
			name: id,
			description: '',
			content: 'summary',
			published: true
		});
		await expect(publish(page)).toBeEnabled();
		expect((await storedSkill(api, id)).access_grants).toHaveLength(2);
		check(0);
	} finally {
		await cleanUp(api, { skills, groups: [group] });
	}
});

test('route /workspace/skills/editor preserves concurrent grants, inactive state and failed edits', async ({
	page,
	browser
}) => {
	test.setTimeout(180_000);
	const check = collectErrors(page);
	await openAuthenticatedPage(page);
	const api = await admin(page);
	const id = runPrefix('collaborator');
	const path = resource(id);
	const member = await addMember(api, id);
	const groups: string[] = [];
	const skills: string[] = [];
	try {
		await addSkill(api, { id, name: id });
		skills.push(id);
		for (const suffix of ['before', 'after']) groups.push(await addGroup(api, id + '-' + suffix));
		const writer = ['read', 'write'].map((permission) => ({
			principal_type: 'user',
			principal_id: member.id,
			permission
		}));
		const group = (index: number) => ({
			principal_type: 'group',
			principal_id: groups[index],
			permission: 'read'
		});
		const change = (grants: object[]) =>
			post(api, path + '/access/update', { access_grants: grants });
		await change([...writer, group(0)]);
		const original = await storedSkill(api, id);
		const context = await openMemberContext(browser, member);
		try {
			await context.addInitScript(() => localStorage.setItem('locale', 'zh-CN'));
			const editor = await context.newPage();
			editor.setDefaultTimeout(20_000);
			const errors = collectErrors(editor, [{ path: path + '/update', status: 403, times: 1 }]);
			await editor.goto('/workspace/skills/edit?id=' + id);
			await expect(text(editor)).toBeVisible();
			await expect(access(editor)).toHaveCount(0);
			await expect(publish(editor)).toBeVisible();
			await change([...writer, group(1)]);
			await post(api, path + '/toggle');
			await text(editor).fill('保留输入');
			await publish(editor).click();
			await editor.route(
				'**' + path + '/update',
				(route) => route.fulfill({ status: 403, json: { detail: { message: '发布被拒绝' } } }),
				{ times: 1 }
			);
			const expected = { id, name: id, description: '', content: '保留输入', published: true };
			expect(await saveSkill(editor, id, 403)).toEqual(expected);
			await expect(editor.getByText('发布被拒绝')).toBeVisible();
			await expect(text(editor)).toHaveValue('保留输入');
			await expect(publish(editor)).toBeChecked();
			expect((await storedSkill(api, id)).content).toBe(original.content);
			expect(await saveSkill(editor, id)).toEqual(expected);
			await expect(editor.getByText('技能更新成功')).toBeVisible();
			const published = await storedSkill(api, id);
			expect(published).toMatchObject({
				is_active: false,
				user_id: original.user_id,
				content: '保留输入'
			});
			expect(published.access_grants).toHaveLength(4);
			expect(published.access_grants).toEqual(
				expect.arrayContaining(
					[...writer, group(1), wildcard].map((g) => expect.objectContaining(g))
				)
			);
			await editor.reload();
			await expect(publish(editor)).toBeChecked();
			await editor.screenshot({
				path: '.run/ui-evidence/skill-editor-publish.png',
				animations: 'disabled'
			});
			await change([...writer, group(0)]);
			await text(editor).fill('只改内容');
			expect(await saveSkill(editor, id)).toEqual({
				id,
				name: id,
				description: '',
				content: '只改内容'
			});
			await expect(editor.getByText('技能更新成功')).toBeVisible();
			await expect(publish(editor)).not.toBeChecked();
			const updated = await storedSkill(api, id);
			expect(updated.is_active).toBe(false);
			expect(updated.access_grants).toHaveLength(3);
			expect(updated.access_grants).toContainEqual(expect.objectContaining(group(0)));
			// Project permission loss in this browser only. Do not mutate global harness defaults.
			await editor.route('**/api/v1/auths/', async (route) => {
				const response = await route.fetch();
				const session = await response.json();
				session.permissions.sharing.public_skills = false;
				await route.fulfill({ response, json: session });
			});
			await change([...writer, group(0), wildcard]);
			await editor.reload();
			await expect(publish(editor)).toBeChecked();
			await publish(editor).click();
			await expect(publish(editor)).toHaveCount(0);
			expect(await saveSkill(editor, id)).toEqual({
				id,
				name: id,
				description: '',
				content: '只改内容',
				published: false
			});
			await expect(editor.getByText('技能更新成功')).toBeVisible();
			await editor.reload();
			await expect(text(editor)).toHaveValue('只改内容');
			await expect(publish(editor)).toHaveCount(0);
			expect((await storedSkill(api, id)).access_grants).toHaveLength(3);
			await change([writer[0]]);
			await editor.reload();
			await expect(editor.getByText('只读', { exact: true })).toBeVisible();
			await expect(editor.getByRole('button', { name: '保存', exact: true })).toHaveCount(0);
			await expect(access(editor)).toHaveCount(0);
			errors();
		} finally {
			await context.close();
		}
	} finally {
		await cleanUp(api, { skills, groups, userId: member.id });
	}
	check(0);
});

async function retrySkillDetail(editor: Page, id: string, draft: string) {
	const path = resource(id);
	const detail = new URL(path, editor.url()).href;
	const retry = editor.getByRole('button', { name: '重试', exact: true });
	const save = editor.getByRole('button', { name: '保存', exact: true });
	const reads: Request[] = [];
	const writes: string[] = [];
	const finished = new Set<Request>();
	editor.on('request', (request) => {
		if (request.url() === detail && request.method() === 'GET') reads.push(request);
		if (request.url().endsWith(path + '/update')) writes.push(request.method());
	});
	editor.on('requestfinished', (request) => {
		if (reads.includes(request)) finished.add(request);
	});
	// The moving toast can take the pointer release after Retry received the press.
	await editor.mouse.move(0, 0);
	await expect(editor.getByText('发生错误', { exact: true })).toBeHidden();
	const held = Promise.withResolvers<void>();
	let refused: Request | undefined;
	await editor.route(detail, async (route) => {
		if (refused || route.request().method() !== 'GET') return route.fallback();
		refused = route.request();
		await held.promise;
		return route.fulfill({ contentType: 'application/json', body: 'null' });
	});
	for (const attempt of [1, 2]) {
		await expect(retry).toBeEnabled();
		expect(reads.length, 'no detail read before Retry').toBe(attempt - 1);
		try {
			await retry.click();
			await expect.poll(() => reads.length, { message: 'Retry starts a detail GET' }).toBe(attempt);
			if (attempt === 1) await expect(retry).toBeDisabled();
		} finally {
			if (attempt === 1) held.resolve();
		}
		const read = reads[attempt - 1];
		await expect
			.poll(() => (read.failure() ? 'failed' : finished.has(read) ? 'complete' : 'pending'), {
				message: 'Retry completes the detail GET'
			})
			.toBe('complete');
		const response = read.existingResponse()!;
		expect(response.status(), 'Retry detail status').toBe(200);
		const current = await response.json().catch(() => {
			// A JSON parse error can include part of the skill content.
			throw new Error('Retry returned unreadable skill details');
		});
		if (attempt === 1) {
			expect(read === refused && current === null, 'first retry has no receipt').toBe(true);
			await expect(retry).toBeEnabled();
			await expect(save).toHaveCount(0);
			await expect(publish(editor)).toHaveCount(0);
			await expect(text(editor)).toHaveCount(0);
		} else {
			expect(
				current?.id === id && current.write_access === true,
				'retry confirms write access'
			).toBe(true);
			await expect(text(editor), 'Retry restores the editable draft').toBeEditable();
			expect((await text(editor).inputValue()) === draft, 'Retry preserves the draft').toBe(true);
			await expect(publish(editor)).not.toBeChecked();
			await expect(save).toBeEnabled();
		}
		expect(reads.length, 'one detail GET per Retry').toBe(attempt);
		expect(writes).toEqual([]);
	}
}

// A success notice can disappear before the error assertion finishes.
function watchWithdrawalNotices(editor: Page) {
	return editor.evaluateHandle(() => {
		const seen = { error: false, success: false };
		const observer = new MutationObserver(() => {
			for (const toast of document.querySelectorAll('[data-sonner-toast]')) {
				if (!toast.getClientRects().length) continue;
				if (toast.textContent?.includes('发生错误')) seen.error = true;
				if (toast.textContent?.includes('技能更新成功')) seen.success = true;
			}
		});
		observer.observe(document.body, { childList: true, subtree: true, characterData: true });
		return { seen, observer };
	});
}

async function withdrawWithoutReceipt(editor: Page, id: string, groupWriter: boolean) {
	const round = groupWriter ? 'group writer' : 'named reader';
	const detail = new URL(resource(id), editor.url()).href;
	const update = detail + '/update';
	const error = editor.getByText('发生错误', { exact: true });
	const success = editor.getByText('技能更新成功', { exact: true });
	await expect(error.or(success), `${round}: no earlier notice`).toHaveCount(0);
	const saves: Request[] = [];
	const reads: Request[] = [];
	const finished = new Set<Request>();
	let earlyRead = false;
	const started = (request: Request) => {
		if (request.url() === update && request.method() === 'POST') saves.push(request);
		if (request.url() === detail && request.method() === 'GET') {
			if (!saves[0]?.existingResponse()) earlyRead = true;
			reads.push(request);
		}
	};
	const completed = (request: Request) => {
		if (reads.includes(request) || saves.includes(request)) finished.add(request);
	};
	const progress = (request?: Request) => {
		if (!request) return 'not started';
		if (request.failure()) return 'failed';
		const response = request.existingResponse();
		if (!response) return 'waiting for response';
		return `${response.status()} ${finished.has(request) ? 'complete' : 'pending'}`;
	};
	// Keep routing through the recheck. Removing the last route after the POST can strand its GET.
	const notices = await watchWithdrawalNotices(editor);
	let replaced: Request | undefined;
	let invalid: Request | undefined;
	let earlyError = false;
	const emptySave = async (route: Route) => {
		if (replaced || route.request().method() !== 'POST') return route.fallback();
		replaced = route.request();
		const response = await route.fetch();
		if (response.status() !== 200) return route.fulfill({ response });
		earlyError = await notices.evaluate(({ seen }) => seen.error);
		await route.fulfill({ response, json: {} });
	};
	const emptyDetail = async (route: Route) => {
		if (invalid || !replaced || route.request().method() !== 'GET') return route.fallback();
		invalid = route.request();
		await route.fulfill({ contentType: 'application/json', body: 'null' });
	};
	editor.on('request', started);
	editor.on('requestfinished', completed);
	try {
		await editor.route(update, emptySave);
		if (groupWriter) await editor.route(detail, emptyDetail);
		const [sent] = await Promise.all([
			test.step(`${round}: withdraw public write`, () => saveSkill(editor, id)),
			expect
				.poll(
					async () => ({
						save: progress(saves[0]),
						detail: progress(reads[0]),
						...(await notices.evaluate(({ seen }) => seen)),
						visible: await error.isVisible()
					}),
					{ message: `${round}: empty save receipt, detail recheck and notice` }
				)
				.toEqual({
					save: '200 complete',
					detail: '200 complete',
					error: true,
					success: false,
					visible: true
				})
		]);
		expect(earlyRead || earlyError, `${round}: nothing predates the receipt`).toBe(false);
		expect(replaced === saves[0], `${round}: replaced this update`).toBe(true);
		const [receipt, current] = await Promise.all(
			[saves[0], reads[0]].map((request) => request.existingResponse()!.json())
		).catch(() => {
			// A parse error can include part of the skill content.
			throw new Error(`${round}: unreadable skill receipt`);
		});
		expect(
			receipt !== null &&
				typeof receipt === 'object' &&
				!Array.isArray(receipt) &&
				!Object.keys(receipt).length,
			`${round}: empty update receipt`
		).toBe(true);
		expect(
			groupWriter
				? invalid === reads[0] && current === null
				: current?.id === id && current.write_access === false,
			`${round}: expected detail receipt`
		).toBe(true);
		await expect(error, `${round}: error after the detail recheck`).toBeVisible();
		expect(await success.count(), `${round}: no success for an empty receipt`).toBe(0);
		expect(saves.length, `${round}: one update`).toBe(1);
		expect(reads.length, `${round}: one recheck`).toBe(1);
		return sent;
	} finally {
		editor.off('request', started);
		editor.off('requestfinished', completed);
		await Promise.all([
			editor.unroute(update, emptySave),
			groupWriter && editor.unroute(detail, emptyDetail),
			notices.evaluate(({ observer }) => observer.disconnect()).finally(() => notices.dispose())
		]);
	}
}

test('route /workspace/skills/editor rechecks the writer after withdrawing public write', async ({
	page,
	browser
}) => {
	test.setTimeout(180_000);
	const check = collectErrors(page);
	await openAuthenticatedPage(page);
	const api = await admin(page);
	const id = runPrefix('withdraw');
	const member = await addMember(api, id);
	const skills: string[] = [];
	const groups: string[] = [];
	try {
		await addSkill(api, { id, name: id });
		skills.push(id);
		const group = await addGroup(api, id);
		groups.push(group);
		await post(api, '/api/v1/groups/id/' + group + '/users/add', { user_ids: [member.id] });
		const groupAccess = ['read', 'write'].map((permission) => ({
			principal_type: 'group',
			principal_id: group,
			permission
		}));
		const named = { ...wildcard, principal_id: member.id };
		const path = resource(id);
		const context = await openMemberContext(browser, member);
		try {
			await context.addInitScript(() => localStorage.setItem('locale', 'zh-CN'));
			const editor = await context.newPage();
			editor.setDefaultTimeout(20_000);
			const errors = collectErrors(editor);
			const draft = '重试读取时保留';
			for (const [retained, invalidReply] of [
				[groupAccess, false],
				[[named], false],
				[[named], true],
				[groupAccess, true]
			] as const) {
				await post(api, path + '/access/update', {
					access_grants: [...retained, wildcard, { ...wildcard, permission: 'write' }]
				});
				await editor.goto('/workspace/skills/edit?id=' + id);
				await expect(publish(editor)).toBeChecked();
				await publish(editor).click();
				if (invalidReply && retained === groupAccess) await text(editor).fill(draft);
				const sent = invalidReply
					? await withdrawWithoutReceipt(editor, id, retained === groupAccess)
					: await saveSkill(editor, id);
				expect(sent.published).toBe(false);
				expect(sent).not.toHaveProperty('access_grants');
				if (!invalidReply)
					await expect(editor.getByText('技能更新成功', { exact: true })).toBeVisible();
				expect((await storedSkill(api, id)).access_grants).toHaveLength(retained.length);
				const save = editor.getByRole('button', { name: '保存', exact: true });
				if (retained === groupAccess) {
					if (invalidReply) {
						await expect(save).toHaveCount(0);
						await expect(publish(editor)).toHaveCount(0);
						await retrySkillDetail(editor, id, draft);
					}
					await expect(save).toBeEnabled();
					await text(editor).fill('仍有组写权');
					const followup = await saveSkill(editor, id);
					if (invalidReply) expect(followup.published).toBe(false);
					else expect(followup).not.toHaveProperty('published');
					await expect(save).toBeEnabled();
					expect((await storedSkill(api, id)).content).toBe('仍有组写权');
				} else {
					await expect(editor.getByText('只读', { exact: true })).toBeVisible();
					await expect(save).toHaveCount(0);
					await expect(publish(editor)).toHaveCount(0);
					await expect(text(editor)).toHaveCount(0);
				}
			}
			errors(0);
			const noReader = await context.newPage();
			noReader.setDefaultTimeout(20_000);
			const failures: string[] = [];
			noReader.on('pageerror', (error) => failures.push(String(error)));
			noReader.on('console', (message) => {
				if (message.type() === 'error') failures.push(message.text());
			});
			await post(api, path + '/access/update', {
				access_grants: [wildcard, { ...wildcard, permission: 'write' }]
			});
			await noReader.goto('/workspace/skills/edit?id=' + id);
			await expect(publish(noReader)).toBeChecked();
			await publish(noReader).click();
			const denied = noReader.waitForResponse('**' + path, { timeout: 20000 });
			await saveSkill(noReader, id);
			expect((await denied).status()).toBe(401);
			await expect(noReader).toHaveURL(/\/workspace\/skills$/);
			expect(failures).toHaveLength(2);
			expect(failures).toEqual(
				expect.arrayContaining([
					expect.stringMatching(/Failed to load resource.*401/),
					expect.stringMatching(/detail: You do not have permission to access this resource/)
				])
			);
		} finally {
			await context.close();
		}
	} finally {
		await cleanUp(api, { skills, groups, userId: member.id });
	}
	check(0);
});

for (const [initial, refresh] of [
	[false, false],
	[true, false],
	[false, true]
] as const) {
	const action = refresh
		? 'accepts fresh grants without republishing'
		: `saves an explicit return to published=${initial}`;
	test(`route /workspace/skills/editor ${action} after an invalid reply`, async ({ page }) => {
		test.setTimeout(100_000);
		page.setDefaultTimeout(20_000);
		const check = collectErrors(page);
		await openAuthenticatedPage(page);
		await page.evaluate(() => localStorage.setItem('locale', 'zh-CN'));
		const api = await admin(page);
		const id = runPrefix('uncertain-save');
		const path = resource(id);
		const group = await addGroup(api, id);
		const read = { principal_type: 'group', principal_id: group, permission: 'read' };
		const skills: string[] = [];
		const expected = (on: boolean) =>
			[read, ...(on ? [wildcard] : [])].map((g) => expect.objectContaining(g));
		try {
			await addSkill(api, { id, name: id });
			skills.push(id);
			await post(api, path + '/access/update', {
				access_grants: initial ? [wildcard, read] : [read]
			});
			await page.goto('/workspace/skills/edit?id=' + id);
			await expect(publish(page)).toBeChecked({ checked: initial });
			await text(page).fill('已提交但回执无效');
			await publish(page).click();
			await page.route(
				'**' + path + '/update',
				async (route) => {
					const response = await route.fetch();
					expect(response.status()).toBe(200);
					await route.fulfill({
						response,
						json: { ...(await response.json()), id: 'another-skill' }
					});
				},
				{ times: 1 }
			);
			expect((await saveSkill(page, id)).published).toBe(!initial);
			await expect(page.getByText('发生错误', { exact: true })).toBeVisible();
			await expect(text(page)).toHaveValue('已提交但回执无效');
			await expect(publish(page)).toBeChecked({ checked: !initial });
			const committed = await storedSkill(api, id);
			expect(committed.access_grants).toEqual(expect.arrayContaining(expected(!initial)));
			expect(committed.access_grants).toHaveLength(expected(!initial).length);
			await expect(page.getByText('发生错误', { exact: true })).toBeHidden();
			await text(page).fill('保留新输入');
			if (refresh) {
				const dialog = page.getByRole('dialog');
				const level = dialog.getByRole('combobox', { name: '访问级别' });
				await access(page).click();
				await level.selectOption('write');
				await expect(level).toHaveValue('write');
				await page.keyboard.press('Escape');
				await expect(dialog).toBeHidden();
				await page.getByRole('button', { name: '保存', exact: true }).click();
				await page.getByRole('button', { name: '访问控制 · 刷新' }).click();
				await expect(level).toHaveValue('read');
				await expect(dialog.locator('select#models')).toHaveValue('public');
				await page.keyboard.press('Escape');
				await expect(dialog).toBeHidden();
				await expect(text(page)).toHaveValue('保留新输入');
				// Another administrator withdraws after this editor accepted the refreshed grants.
				await post(api, path + '/access/update', { published: false });
				expect((await storedSkill(api, id)).access_grants).toEqual([expect.objectContaining(read)]);
				await text(page).fill('只保存正文');
			} else if (initial) {
				await access(page).click();
				await page.getByRole('dialog').locator('select#models').selectOption('public');
				await page.keyboard.press('Escape');
				await expect(page.getByRole('dialog')).toBeHidden();
			} else await publish(page).click();
			const sent = await saveSkill(page, id);
			expect(sent).toEqual({
				id,
				name: id,
				description: '',
				content: refresh ? '只保存正文' : '保留新输入',
				...(refresh ? {} : { published: initial })
			});
			await expect(page.getByText('技能更新成功')).toBeVisible();
			const stored = await storedSkill(api, id);
			expect(stored.access_grants).toEqual(expect.arrayContaining(expected(initial)));
			expect(stored.access_grants).toHaveLength(expected(initial).length);
			await page.reload();
			await expect(text(page)).toHaveValue(sent.content);
			await expect(publish(page)).toBeChecked({ checked: initial });
			check(0);
		} finally {
			await cleanUp(api, { skills, groups: [group] });
		}
	});
}

for (const target of ['group', 'user with publication', 'public'] as const) {
	test(`route /workspace/skills/editor reviews an unconfirmed ${target} write before reverting`, async ({
		page
	}) => {
		test.setTimeout(100_000);
		page.setDefaultTimeout(20_000);
		const check = collectErrors(page);
		await openAuthenticatedPage(page);
		await page.evaluate(() => localStorage.setItem('locale', 'zh-CN'));
		const api = await admin(page);
		const id = runPrefix('grant-retry');
		const path = resource(id);
		const member = await addMember(api, id);
		const groups: string[] = [];
		const skills: string[] = [];
		try {
			const group = await addGroup(api, id);
			groups.push(group);
			const groupRead = { principal_type: 'group', principal_id: group, permission: 'read' };
			const named = { ...wildcard, principal_id: member.id };
			const principal = target === 'group' ? groupRead : target === 'public' ? wildcard : named;
			const initial = [groupRead, named, ...(target === 'public' ? [wildcard] : [])];
			const reviewed = [groupRead, named, ...(target === 'group' ? [] : [wildcard])];
			const elevated = [...reviewed, { ...principal, permission: 'write' }];
			const verify = async (grants: typeof initial) => {
				const row = await storedSkill(api, id);
				expect(row.access_grants).toHaveLength(grants.length);
				expect(row.access_grants).toEqual(
					expect.arrayContaining(grants.map((g) => expect.objectContaining(g)))
				);
			};
			await addSkill(api, { id, name: id });
			skills.push(id);
			await post(api, path + '/access/update', { access_grants: initial });
			await page.goto('/workspace/skills/edit?id=' + id);
			const dialog = page.getByRole('dialog');
			const changeWrite = async (before: boolean, after: boolean) => {
				const levels = dialog.getByRole('combobox', { name: '访问级别' });
				await expect(levels).toHaveCount(2);
				if (target === 'public') {
					const toggle = dialog.getByRole('switch');
					await expect(toggle).toBeChecked({ checked: before });
					if (before !== after) await toggle.click();
					await expect(toggle).toBeChecked({ checked: after });
				} else {
					// AccessControl lists the single group before the single user.
					const level = levels.nth(target === 'group' ? 0 : 1);
					await expect(level).toHaveValue(before ? 'write' : 'read');
					if (before !== after) await level.selectOption(after ? 'write' : 'read');
					await expect(level).toHaveValue(after ? 'write' : 'read');
				}
				await page.keyboard.press('Escape');
				await expect(dialog).toBeHidden();
			};
			if (target === 'user with publication') await publish(page).click();
			await access(page).click();
			await changeWrite(false, true);
			await page.route(
				'**' + path + '/update',
				async (route) => {
					const response = await route.fetch();
					expect(response.status()).toBe(200);
					await route.fulfill({ response, json: {} });
				},
				{ times: 1 }
			);
			const attempted = await saveSkill(page, id);
			expect(attempted).not.toHaveProperty('published');
			expect(attempted.access_grants).toEqual(expect.arrayContaining(elevated));
			const error = page.getByText('发生错误', { exact: true });
			await expect(error).toBeVisible();
			await verify(elevated);
			await expect(error).toBeHidden();
			await access(page).click();
			await changeWrite(true, false);
			await text(page).fill('保留降权后的正文');
			const requests: string[] = [];
			page.on('request', (request) => {
				const url = new URL(request.url()).pathname;
				if (url === path || url === path + '/update') requests.push(request.method());
			});
			const save = page.getByRole('button', { name: '保存', exact: true });
			// A failed preflight must not clear the unresolved replacement.
			await page.route(
				'**' + path,
				(route) => route.fulfill({ contentType: 'application/json', body: 'null' }),
				{ times: 1 }
			);
			await save.click();
			await expect.poll(() => requests.length).toBeGreaterThan(0);
			expect(requests).toEqual(['GET']);
			await expect(error).toBeVisible();
			await expect(error).toBeHidden();
			await save.click();
			const refresh = page.getByRole('button', { name: '访问控制 · 刷新' });
			await expect(refresh).toBeVisible();
			expect(requests).toEqual(['GET', 'GET']);
			await expect(page.getByText('技能更新成功')).toHaveCount(0);
			await expect(text(page)).toHaveValue('保留降权后的正文');
			await verify(elevated);
			await access(page).click();
			await changeWrite(false, false);
			await refresh.click();
			await changeWrite(true, false);
			const corrected = await saveSkill(page, id);
			expect(corrected.access_grants).toHaveLength(reviewed.length);
			expect(corrected.access_grants).toEqual(expect.arrayContaining(reviewed));
			expect(corrected).not.toHaveProperty('published');
			await expect(page.getByText('技能更新成功')).toBeVisible();
			await verify(reviewed);
			await page.reload();
			await expect(text(page)).toHaveValue('保留降权后的正文');
			await access(page).click();
			await changeWrite(false, false);
			check(0);
		} finally {
			await cleanUp(api, { skills, groups, userId: member.id });
		}
	});
}
