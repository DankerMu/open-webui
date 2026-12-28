import * as path from 'node:path';
import { expect, type Page } from '@playwright/test';
import { admin, openAuthenticatedPage, post, test } from './ocu-auth';
import {
	addMember,
	addSkill,
	cleanUp,
	collectErrors,
	createAgent,
	openMemberContext,
	runPrefix
} from './agent-fixtures';
import { evidence } from './ocu-fixtures';
import {
	DEEP_LINK,
	INVOICE,
	INVOICE_FIXTURE,
	PERSONAL_DEEP_LINK,
	SKILLS_PATH,
	STUB_MODEL,
	STUB_REPLY,
	UPLOAD_PATH,
	byCy,
	enableStubProvider,
	leaveChat,
	openInChinese,
	removeQuietly,
	uploadRaw
} from './ocu-skill-fixtures';

// smoke/fixtures/ocu-smoke-skill.zip holds one SKILL.md named harness-smoke-skill (smoke/ocu-skills.hurl).
const FIXTURE = path.resolve('smoke/fixtures/ocu-smoke-skill.zip');
const SKILL = 'harness-smoke-skill';
const MARKER = `<$ocu--${INVOICE}|${INVOICE}>`;
// A native skill (/api/v1/skills), created and deleted by the native slash menu case.
const NATIVE_ID = 'harness-native-skill';
const NATIVE_NAME = 'Harness native skill';
const TAB = '工作区 Skills';
const PUBLIC_GRANTS = [{ principal_type: 'user', principal_id: '*', permission: 'read' }];

const settingsTabs = (page: Page) => page.locator('#settings-tabs-container').getByRole('tab');
const tabNamed = (page: Page, name: string) =>
	page.locator('#settings-tabs-container').getByRole('tab', { name, exact: true });
const settingsSearch = (page: Page) => page.locator('#search-input-settings-modal');
// Both tabs carry the title TAB; their panel ids tell them apart.
const adminTab = (page: Page) => page.locator('[aria-controls="tab-admin-ocu-skills"]');
const personalTab = (page: Page) => page.locator('[aria-controls="tab-ocu_skills"]');

/** Browser requests to the skill routes; page.request API calls never pass through the page. */
function skillRequests(page: Page) {
	const seen: string[] = [];
	page.on('request', (request) => {
		const { pathname } = new URL(request.url());
		if (pathname.startsWith(SKILLS_PATH)) seen.push(`${request.method()} ${pathname}`);
	});
	return seen;
}

async function search(page: Page, query: string) {
	await settingsSearch(page).fill(query);
}

/** A new chat with `modelId`, its defaults set once the Skills list loaded; sends one message. */
async function sendAs(page: Page, modelId: string) {
	const skillsLoaded = page.waitForResponse(
		(response) =>
			new URL(response.url()).pathname === '/api/v1/skill-center/' &&
			new URL(response.url()).searchParams.get('usable') === 'true' &&
			response.request().method() === 'GET'
	);
	await openAuthenticatedPage(page, `/?models=${modelId}`);
	await skillsLoaded;
	const input = page.locator('#chat-input');
	await expect(input).toBeVisible();
	await input.click();
	await page.keyboard.type('hello');
	const completion = page.waitForResponse(
		(response) =>
			new URL(response.url()).pathname === '/api/chat/completions' &&
			response.request().method() === 'POST'
	);
	await page.locator('#send-message-button').click();
	const answer = await completion;
	await expect(page.locator('#messages-container').getByText(STUB_REPLY)).toBeVisible();
	return { body: answer.request().postDataJSON(), chatId: (await answer.json()).chat_id as string };
}

test('admin tab: upload, reason, stored access, cancelled and confirmed delete', async ({
	page
}) => {
	const requests = skillRequests(page);
	const checkErrors = collectErrors(page, UPLOAD_PATH);
	await openInChinese(page);
	const api = await admin(page);
	await removeQuietly(api, `${SKILLS_PATH}/${SKILL}`);
	let groupId: string | null = null;
	try {
		// Editing packs from an overlay must refresh the workspace underneath it.
		const workspace = '/workspace/models' + new URL(DEEP_LINK, page.url()).search;
		const total = page.locator('[data-workspace-tab="skills"] span').nth(1);
		const all = await api.request.get('/api/v1/skill-center/?view=all&page=1', {
			headers: api.headers
		});
		const beforeUpload = (await all.json()).total;
		await page.goto(workspace);
		await expect(adminTab(page)).toHaveAttribute('aria-selected', 'true');
		await expect(total).toHaveText(String(beforeUpload));
		await expect(personalTab(page)).toHaveAttribute('aria-selected', 'false');
		await expect(byCy(page, 'ocu-skills-notice-revocation')).toBeVisible();
		await expect(byCy(page, 'ocu-skills-notice-replacement')).toBeVisible();

		// Positive control for the workspace-off search: with the flag on, `skills` finds both tabs.
		await search(page, 'skills');
		await expect(settingsTabs(page)).toHaveCount(2);
		await expect(tabNamed(page, TAB)).toHaveCount(2);
		await expect(personalTab(page)).toHaveCount(1);
		await expect(adminTab(page)).toHaveCount(1);
		await search(page, '');
		await expect(tabNamed(page, '数据库')).toBeVisible();

		// A marker set before the upload survives it: the list refreshed without a reload.
		await page.evaluate(() => Object.assign(window, { ocuSkillsMarker: 'before-upload' }));
		const upload = byCy(page, 'ocu-skills-upload');
		await upload.setInputFiles(FIXTURE);
		await expect(byCy(page, `ocu-skills-row-${SKILL}`)).toBeVisible();
		await expect(total).toHaveText(String(beforeUpload + 1));
		await expect(byCy(page, `ocu-skills-row-${SKILL}`)).toContainText(
			'Harness smoke skill, uploaded and deleted by make smoke.'
		);
		expect(
			await page.evaluate(() => (window as unknown as { ocuSkillsMarker?: string }).ocuSkillsMarker)
		).toBe('before-upload');
		await page.screenshot({ path: `${evidence}/ocu-skills-admin-tab.png`, fullPage: true });

		const listing = await api.request.get(`${SKILLS_PATH}/admin`, { headers: api.headers });
		expect(listing.status()).toBe(200);
		expect(await listing.json()).toContainEqual(
			expect.objectContaining({ name: SKILL, access_grants: [] })
		);

		// The server's 400 reason is shown verbatim.
		const rejection = page.waitForResponse(
			(response) =>
				new URL(response.url()).pathname === UPLOAD_PATH && response.request().method() === 'POST'
		);
		await upload.setInputFiles({
			name: 'not-a-zip.txt',
			mimeType: 'text/plain',
			buffer: Buffer.from('not a zip')
		});
		const rejected = await rejection;
		expect(rejected.status()).toBe(400);
		const detail = (await rejected.json()).detail;
		expect(typeof detail).toBe('string');
		expect(detail).not.toBe('');
		await expect(byCy(page, 'ocu-skills-upload-error')).toHaveText(detail);
		await expect(byCy(page, `ocu-skills-row-${SKILL}`)).toBeVisible();
		await page.screenshot({ path: `${evidence}/ocu-skills-upload-error.png`, fullPage: true });

		// SA-1: narrowed to a group through the API, the reopened editor starts from that grant.
		const groupName = `ocu-skills-e2e-${Date.now()}`;
		groupId = (await post(api, '/api/v1/groups/create', { name: groupName, description: '' })).id;
		const narrowed = await post(api, `${SKILLS_PATH}/${SKILL}/access`, {
			access_grants: [{ principal_type: 'group', principal_id: groupId, permission: 'read' }]
		});
		expect(narrowed.access_grants).toEqual([
			{ principal_type: 'group', principal_id: groupId, permission: 'read' }
		]);
		await page.goto(workspace);
		await expect(adminTab(page)).toHaveAttribute('aria-selected', 'true');
		await expect(total).toHaveText(String(beforeUpload + 1));
		await expect(personalTab(page)).toHaveAttribute('aria-selected', 'false');
		const before = requests.length;
		await byCy(page, `ocu-skills-access-${SKILL}`).click();
		const editor = page.locator('.modal').filter({ hasText: groupName });
		await expect(editor).toBeVisible();
		await expect(editor.locator('select').first()).toHaveValue('private');
		await page.screenshot({ path: `${evidence}/ocu-skills-access.png`, fullPage: true });
		await editor.locator('button').first().click();
		await expect(editor).toBeHidden();
		// Opening and closing the editor is not a change.
		expect(requests.slice(before).filter((request) => request.startsWith('POST'))).toEqual([]);
		const published = await post(api, `${SKILLS_PATH}/${SKILL}/access`, {
			access_grants: PUBLIC_GRANTS
		});
		expect(published.access_grants).toEqual(PUBLIC_GRANTS);

		const deletes = () => requests.filter((request) => request.startsWith('DELETE'));
		const confirm = page.getByRole('dialog', { name: '删除 skill' });
		await byCy(page, `ocu-skills-delete-${SKILL}`).click();
		await expect(confirm).toContainText(SKILL);
		await page.screenshot({ path: `${evidence}/ocu-skills-delete-confirm.png`, fullPage: true });
		await confirm.getByRole('button', { name: '取消', exact: true }).click();
		await expect(confirm).toBeHidden();
		expect(deletes()).toEqual([]);
		await expect(byCy(page, `ocu-skills-row-${SKILL}`)).toBeVisible();

		await byCy(page, `ocu-skills-delete-${SKILL}`).click();
		await confirm.getByRole('button', { name: '删除', exact: true }).click();
		await expect(byCy(page, `ocu-skills-row-${SKILL}`)).toHaveCount(0);
		await expect(total).toHaveText(String(beforeUpload));
		expect(deletes()).toEqual([`DELETE ${SKILLS_PATH}/${SKILL}`]);
		await page.screenshot({ path: `${evidence}/ocu-skills-deleted.png`, fullPage: true });
	} finally {
		await removeQuietly(api, `${SKILLS_PATH}/${SKILL}`);
		if (groupId) await removeQuietly(api, `/api/v1/groups/id/${groupId}/delete`);
	}
	checkErrors(1);
});

test('personal tab: the switch persists through toggle and reload', async ({ page }) => {
	const requests = skillRequests(page);
	const checkErrors = collectErrors(page, UPLOAD_PATH);
	await openInChinese(page);
	const api = await admin(page);
	await removeQuietly(api, `${SKILLS_PATH}/${SKILL}`);
	try {
		await uploadRaw(api, FIXTURE);

		await page.goto(PERSONAL_DEEP_LINK);
		await expect(personalTab(page)).toHaveAttribute('aria-selected', 'true');
		await expect(adminTab(page)).toHaveAttribute('aria-selected', 'false');
		await expect(byCy(page, 'ocu-skills-pref')).toBeVisible();
		const toggle = page.getByRole('switch', { name: SKILL, exact: true });
		await expect(byCy(page, `ocu-skills-pref-row-${SKILL}`)).toBeVisible();
		await expect(byCy(page, `ocu-skills-pref-row-${SKILL}`)).toContainText(
			'Harness smoke skill, uploaded and deleted by make smoke.'
		);
		await expect(byCy(page, `ocu-skills-pref-switch-${SKILL}`).getByRole('switch')).toBeVisible();
		await expect(toggle).toBeChecked();

		// Space is pressed while the first toggle is held. Chromium blurs the switch once its fieldset
		// disables it, so no keydown reaches it here; the component test sends one that does.
		const TOGGLE_ROUTE = `**${SKILLS_PATH}/${SKILL}/toggle`;
		let release!: () => void;
		const released = new Promise<void>((done) => (release = done));
		let held!: () => void;
		const holding = new Promise<void>((done) => (held = done));
		await page.route(TOGGLE_ROUTE, async (route) => {
			held();
			await released;
			await route.continue();
		});
		const toggled = page.waitForResponse(
			(response) =>
				new URL(response.url()).pathname === `${SKILLS_PATH}/${SKILL}/toggle` &&
				response.request().method() === 'POST'
		);
		await toggle.focus();
		await toggle.click();
		await holding;
		await page.keyboard.press('Space');
		release();
		const answer = await toggled;
		await page.unroute(TOGGLE_ROUTE);
		expect(answer.request().postDataJSON()).toEqual({ enabled: false });
		expect(answer.status()).toBe(200);
		expect(requests.filter((request) => request.startsWith('POST'))).toEqual([
			`POST ${SKILLS_PATH}/${SKILL}/toggle`
		]);
		await expect(toggle).not.toBeChecked();

		await page.reload();
		await expect(page.locator('#chat-input')).toBeVisible();
		await page.goto(PERSONAL_DEEP_LINK);
		await expect(personalTab(page)).toHaveAttribute('aria-selected', 'true');
		await expect(byCy(page, `ocu-skills-pref-row-${SKILL}`)).toBeVisible();
		await expect(toggle).not.toBeChecked();
		// After the reload, with the modal fade and switch transition finished: the stored state.
		await page.screenshot({
			path: `${evidence}/ocu-skills-personal.png`,
			fullPage: true,
			animations: 'disabled'
		});

		const listed = await api.request.get(`${SKILLS_PATH}/`, { headers: api.headers });
		expect(listed.status()).toBe(200);
		expect((await listed.json()).find((skill: { name: string }) => skill.name === SKILL)).toEqual(
			expect.objectContaining({ name: SKILL, enabled: false })
		);
	} finally {
		await removeQuietly(api, `${SKILLS_PATH}/${SKILL}`);
	}
	checkErrors(0);
});

test('slash menu: the enabled uploaded skill is offered and sent as a mention marker', async ({
	page
}) => {
	// Admin set-up, the stub completion and the restore outlast 60 s on slow runners.
	test.setTimeout(120_000);
	const checkErrors = collectErrors(page, UPLOAD_PATH);
	await openAuthenticatedPage(page);
	const api = await admin(page);
	const openai = await enableStubProvider(api);
	let chatId: string | null = null;
	let restore: PromiseSettledResult<unknown>[] = [];
	try {
		await removeQuietly(api, `${SKILLS_PATH}/${INVOICE}`);
		await removeQuietly(api, `${SKILLS_PATH}/${SKILL}`);
		await uploadRaw(api, INVOICE_FIXTURE);
		await uploadRaw(api, FIXTURE);
		const toggled = await post(api, `${SKILLS_PATH}/${SKILL}/toggle`, { enabled: false });
		expect(toggled).toEqual(expect.objectContaining({ name: SKILL, enabled: false }));
		// A fresh load picks up the provider; then reload in Chinese with the stub model selected.
		await openAuthenticatedPage(page, `/?models=${STUB_MODEL}`);
		await page.evaluate(() => localStorage.setItem('locale', 'zh-CN'));
		await page.reload();
		const input = page.locator('#chat-input');
		await expect(input).toBeVisible();

		await input.click();
		await page.keyboard.type('/');
		const group = byCy(page, 'ocu-skills-slash-group');
		await expect(group).toBeVisible();
		await expect(group).toContainText(TAB);
		// The disabled skill and every built-in OCU skill are absent: one row, the enabled upload.
		const rows = group.locator('[data-cy^="ocu-skills-slash-"]');
		await expect(rows).toHaveCount(1);
		await expect(rows).toHaveAttribute('data-cy', `ocu-skills-slash-${INVOICE}`);

		await page.keyboard.type('inv');
		const row = byCy(page, `ocu-skills-slash-${INVOICE}`);
		await expect(row).toBeVisible();
		await expect(row).toHaveAttribute('data-selected', 'true');
		await page.screenshot({ path: `${evidence}/ocu-skills-slash.png`, fullPage: true });
		await page.keyboard.press('Enter');
		await expect(group).toBeHidden();
		await page.keyboard.type(' 做发票');

		const completion = page.waitForResponse(
			(response) =>
				new URL(response.url()).pathname === '/api/chat/completions' &&
				response.request().method() === 'POST'
		);
		await page.locator('#send-message-button').click();
		// A new chat has no /api/v1/chats/new call: the backend creates it and answers with its id.
		const answer = await completion;
		chatId = (await answer.json()).chat_id;
		expect(typeof chatId).toBe('string');
		// A saved chat sends no history `messages`; the user text travels in `user_message`.
		const body = answer.request().postDataJSON();
		expect(body.user_message.content).toContain(MARKER);
		expect(body.skill_ids).toBeUndefined();
		await expect(page.locator('#messages-container').getByText(STUB_REPLY)).toBeVisible();
	} finally {
		// Restore everything even when one step fails; a failure of the case itself still wins.
		const left = await Promise.allSettled([leaveChat(page)]);
		restore = [
			...left,
			...(await Promise.allSettled([
				...(chatId ? [removeQuietly(api, `/api/v1/chats/${chatId}`)] : []),
				removeQuietly(api, `${SKILLS_PATH}/${INVOICE}`),
				removeQuietly(api, `${SKILLS_PATH}/${SKILL}`),
				post(api, '/openai/config/update', openai)
			]))
		];
	}
	const failed = restore.find((result) => result.status === 'rejected');
	if (failed) throw failed.reason;
	checkErrors(0);
});

test('slash menu: a native skill is sent as a $ mention and injected', async ({ page }) => {
	// Admin set-up, the stub completion and the restore outlast 60 s on slow runners.
	test.setTimeout(120_000);
	const checkErrors = collectErrors(page, UPLOAD_PATH);
	await openAuthenticatedPage(page);
	const api = await admin(page);
	const openai = await enableStubProvider(api);
	let chatId: string | null = null;
	let restore: PromiseSettledResult<unknown>[] = [];
	try {
		await removeQuietly(api, `/api/v1/skills/id/${NATIVE_ID}/delete`);
		await post(api, '/api/v1/skills/create', {
			id: NATIVE_ID,
			name: NATIVE_NAME,
			content: 'Harness native skill body.'
		});
		// A fresh load picks up the provider; then reload in Chinese with the stub model selected.
		await openAuthenticatedPage(page, `/?models=${STUB_MODEL}`);
		await page.evaluate(() => localStorage.setItem('locale', 'zh-CN'));
		await page.reload();
		const input = page.locator('#chat-input');
		await expect(input).toBeVisible();

		const searched = page.waitForRequest((request) => {
			const url = new URL(request.url());
			return (
				url.pathname === '/api/v1/skill-center/' &&
				url.searchParams.get('kind') === 'native' &&
				url.searchParams.get('usable') === 'true' &&
				url.searchParams.get('query') === 'harness'
			);
		});
		await input.click();
		await page.keyboard.type('/harness');
		await searched;
		const row = page.locator('#suggestions-container').locator('button', { hasText: NATIVE_NAME });
		await expect(row).toBeVisible();
		await expect(row).toHaveAttribute('data-selected', 'true');
		await page.keyboard.press('Enter');
		await page.keyboard.type(' 你好');

		const completion = page.waitForResponse(
			(response) =>
				new URL(response.url()).pathname === '/api/chat/completions' &&
				response.request().method() === 'POST'
		);
		await page.locator('#send-message-button').click();
		const answer = await completion;
		chatId = (await answer.json()).chat_id;
		expect(typeof chatId).toBe('string');
		const body = answer.request().postDataJSON();
		expect(body.user_message.content).toContain(`<$${NATIVE_ID}|${NATIVE_NAME}>`);
		expect(body.user_message.content).not.toContain('<@');
		// No `skill_ids`: the skill can only have been loaded through the mention.
		expect(body.skill_ids).toBeUndefined();
		// The stub names each full-content `<skill>` block, so the backend injected the skill.
		await expect(
			page.locator('#messages-container').getByText(`${STUB_REPLY} Skills: ${NATIVE_NAME}.`)
		).toBeVisible();
	} finally {
		// Restore everything even when one step fails; a failure of the case itself still wins.
		const left = await Promise.allSettled([leaveChat(page)]);
		restore = [
			...left,
			...(await Promise.allSettled([
				...(chatId ? [removeQuietly(api, `/api/v1/chats/${chatId}`)] : []),
				removeQuietly(api, `/api/v1/skills/id/${NATIVE_ID}/delete`),
				post(api, '/openai/config/update', openai)
			]))
		];
	}
	const failed = restore.find((result) => result.status === 'rejected');
	if (failed) throw failed.reason;
	checkErrors(0);
});

test('agent defaults: skillIds preselect a Skill only as a list (#1116)', async ({ page }) => {
	// Admin set-up, two page loads with a stub completion each and the restore outlast 60 s.
	test.setTimeout(150_000);
	const checkErrors = collectErrors(page, UPLOAD_PATH);
	await openAuthenticatedPage(page);
	const api = await admin(page);
	const openai = await enableStubProvider(api);
	const prefix = runPrefix('skill-defaults');
	// The publish rule's reading: a list names its Skills, a dict names nothing.
	const agents = { list: [NATIVE_ID], dict: { [NATIVE_ID]: true } };
	const chats: string[] = [];
	let restore: PromiseSettledResult<unknown>[] = [];
	try {
		await removeQuietly(api, `/api/v1/skills/id/${NATIVE_ID}/delete`);
		await addSkill(api, { id: NATIVE_ID, name: NATIVE_NAME });
		for (const [kind, skillIds] of Object.entries(agents)) {
			const id = `${prefix}-${kind}`;
			await createAgent(api, { id, name: id, baseModelId: STUB_MODEL, meta: { skillIds } });
		}

		const listed = await sendAs(page, `${prefix}-list`);
		chats.push(listed.chatId);
		expect(listed.body.skill_ids).toEqual([NATIVE_ID]);
		// A dict threw in the chat page's defaults before #1116; checkErrors(0) asserts no page error.
		const dict = await sendAs(page, `${prefix}-dict`);
		chats.push(dict.chatId);
		expect(dict.body.skill_ids).toBeUndefined();
	} finally {
		// Restore everything even when one step fails; a failure of the case itself still wins.
		const left = await Promise.allSettled([leaveChat(page)]);
		restore = [
			...left,
			...(await Promise.allSettled([
				...chats.map((id) => removeQuietly(api, `/api/v1/chats/${id}`)),
				cleanUp(api, {
					agents: Object.keys(agents).map((kind) => `${prefix}-${kind}`),
					skills: [NATIVE_ID]
				}),
				post(api, '/openai/config/update', openai)
			]))
		];
	}
	const failed = restore.find((result) => result.status === 'rejected');
	if (failed) throw failed.reason;
	checkErrors(0);
});

test('workspace off: no skills tab and no skill request, even on the deep links', async ({
	page
}) => {
	// Installed before the first navigation, so no page of this case ever sees the flag on.
	await page.route('**/api/config', async (route) => {
		const response = await route.fetch();
		const body = await response.json();
		body.features = { ...body.features, enable_ocu_workspace: false };
		await route.fulfill({ response, json: body });
	});
	const requests = skillRequests(page);
	const checkErrors = collectErrors(page, UPLOAD_PATH);
	await openInChinese(page);

	await page.goto('/?settings=general');
	await expect(settingsSearch(page)).toBeVisible();
	// Step 1, empty search: the admin section rendered, without the skills tab.
	await expect(tabNamed(page, '数据库')).toBeVisible();
	await expect(tabNamed(page, TAB)).toHaveCount(0);
	// Step 2: `skills` is one of the tab's keywords; nothing matches it while the flag is off.
	await search(page, 'skills');
	await expect(page.getByText('未找到匹配项')).toBeVisible();
	await expect(tabNamed(page, TAB)).toHaveCount(0);
	await page.screenshot({ path: `${evidence}/ocu-skills-workspace-off.png`, fullPage: true });

	await page.goto(DEEP_LINK);
	await expect(settingsSearch(page)).toBeVisible();
	await expect(tabNamed(page, '数据库')).toBeVisible();
	await expect(page.locator('[data-cy^="ocu-skills-"]')).toHaveCount(0);
	await page.screenshot({
		path: `${evidence}/ocu-skills-workspace-off-deep-link.png`,
		fullPage: true
	});

	// The personal deep link: the modal opens (positive control), without the tab or its content.
	await page.goto(PERSONAL_DEEP_LINK);
	await expect(settingsSearch(page)).toBeVisible();
	await expect(tabNamed(page, '数据库')).toBeVisible();
	await expect(page.locator('[data-cy^="ocu-skills-"]')).toHaveCount(0);
	await expect(page.getByRole('tab', { name: TAB })).toHaveCount(0);

	// Positive controls: commands, prompts and usable native skills still load.
	const api = await admin(page);
	const id = runPrefix('off');
	const prompt = await post(api, '/api/v1/prompts/create', {
		command: id,
		name: '提示词对照',
		content: '请整理回复'
	});
	try {
		await addSkill(api, { id, name: '原生技能对照' });
		await page.goto('/');
		const input = page.locator('#chat-input');
		await expect(input).toBeVisible();
		const nativeSkills = page.waitForRequest((request) => {
			const url = new URL(request.url());
			return (
				url.pathname === '/api/v1/skill-center/' &&
				url.searchParams.get('kind') === 'native' &&
				url.searchParams.get('usable') === 'true'
			);
		});
		await input.click();
		await page.keyboard.type('/');
		const menu = page.locator('#suggestions-container');
		await expect(menu.getByText('命令', { exact: true })).toBeVisible();
		await nativeSkills;
		await expect(menu.getByText('提示词对照', { exact: true })).toBeVisible();
		await expect(menu.getByText('原生技能对照', { exact: true })).toBeVisible();
		await expect(page.locator('[data-cy^="ocu-skills-slash-"]')).toHaveCount(0);
	} finally {
		await Promise.all([
			removeQuietly(api, '/api/v1/prompts/id/' + prompt.id + '/delete'),
			removeQuietly(api, '/api/v1/skills/id/' + id + '/delete')
		]);
	}

	expect(requests).toEqual([]);
	checkErrors(0);
});

test('skill center keeps identical keys independent across All, Mine and mixed pages', async ({
	page,
	browser
}) => {
	test.setTimeout(120_000);
	const check = collectErrors(page);
	await openInChinese(page);
	const api = await admin(page);
	const member = await addMember(api, runPrefix('center'), '陈知行');
	const native: string[] = [];
	// The same invoice ZIP as the slash command case, in this run's isolated WebUI.
	const file = `${SKILLS_PATH}/${INVOICE}`;
	let uploaded = false;
	try {
		await uploadRaw(api, INVOICE_FIXTURE);
		uploaded = true;
		await post(api, file + '/display-name', { display_name: '发票助手' });
		await post(api, file + '/publish', { published: true });
		const context = await openMemberContext(browser, member);
		try {
			await context.addInitScript(() => localStorage.setItem('locale', 'zh-CN'));
			const center = await context.newPage();
			const errors = collectErrors(center);
			await center.goto('/workspace/skills');
			const employee = await admin(center);
			const create = async (owner: typeof api, id: string, name: string, description: string) => {
				await post(owner, '/api/v1/skills/create', {
					id,
					name,
					description,
					content: 'Test instructions.',
					published: owner === api
				});
				native.push(id);
			};
			await create(
				employee,
				INVOICE,
				'发票助手',
				'校对发票抬头、税号与金额，标注需要人工复核的字段。'
			);
			await create(
				employee,
				'meeting-notes',
				'会议纪要',
				'归纳会议结论，按责任人整理待办事项和交付日期。'
			);
			await create(
				api,
				'expense-review',
				'报销审核',
				'按部门规则核对发票和费用明细，列出待补充的材料。'
			);
			for (const kind of ['native', 'uploaded']) {
				const installed = await center.request.put(
					`/api/v1/skill-center/${kind}/${INVOICE}/install`,
					{ data: { added: true } }
				);
				expect(await installed.json()).toMatchObject({ kind, key: INVOICE, added: true });
			}
			await post(employee, file + '/toggle', { enabled: false });
			await center.reload();
			const all = center.getByRole('tab', { name: '全部', exact: true });
			const mine = center.getByRole('tab', { name: '我的', exact: true });
			const total = center.locator('[data-workspace-tab="skills"] span').nth(1);
			const otherTabs = center.locator('[data-workspace-tab]:not([data-workspace-tab="skills"])');
			const expectTotal = async (expected: number) => {
				const response = await center.request.get('/api/v1/skill-center/?view=all&page=1');
				expect((await response.json()).total).toBe(expected);
				await expect(total).toHaveText(String(expected), { timeout: 8000 });
			};
			const rows = center.locator('[id^="skill-item-"]');
			const manual = center.locator('#skill-item-native-invoice-builder');
			const zip = center.locator('#skill-item-uploaded-invoice-builder');
			const meeting = center.locator('#skill-item-native-meeting-notes');
			const expense = center.locator('#skill-item-native-expense-review');
			await expect(all).toHaveAttribute('aria-selected', 'true');
			await expect(manual).toHaveCount(1);
			await expect(zip).toHaveCount(1);
			for (const row of [manual, zip]) {
				await expect(row.getByText('发票助手', { exact: true })).toBeVisible();
				await expect(row.getByText('/invoice-builder', { exact: true })).toBeVisible();
			}
			for (const label of ['说明型', '未发布', '可用', '陈知行'])
				await expect(manual.getByText(label, { exact: true })).toBeVisible();
			for (const label of ['脚本包', '已发布', '不可用'])
				await expect(zip.getByText(label, { exact: true })).toBeVisible();
			await expect(manual.getByRole('switch', { name: '已启用', exact: true })).toBeChecked();
			await expect(zip.locator('button, a, [role="switch"]')).toHaveCount(3);
			await expect(zip.getByRole('switch', { name: INVOICE, exact: true })).not.toBeChecked();
			await expect(zip.getByRole('button', { name: '下载', exact: true })).toBeEnabled();
			await expect(zip.getByRole('button', { name: '移除', exact: true })).toBeVisible();
			await expect(manual.getByRole('button', { name: '移除', exact: true })).toBeVisible();
			await expect(meeting.getByRole('button', { name: '添加', exact: true })).toHaveCount(0);
			await expect(expense.getByText('默认', { exact: true })).toBeVisible();
			await expect(expense.getByText('可用', { exact: true })).toBeVisible();
			await expect(rows.getByText(/^(我创建的|我添加的)$/)).toHaveCount(0);
			await expectTotal(4);
			const otherCounts = await otherTabs.allTextContents();
			expect(otherCounts.length).toBeGreaterThan(0);
			await center.screenshot({ path: `${evidence}/skill-center-all.png`, animations: 'disabled' });
			await mine.click();
			await expect(expense).toHaveCount(0);
			await expect(manual).toHaveCount(1);
			await expect(manual.getByText('我创建的')).toBeVisible();
			await expect(manual.getByText('我添加的')).toBeVisible();
			await expect(zip.getByText('我添加的')).toBeVisible();
			await expect(zip.getByText('我创建的')).toHaveCount(0);
			await expect(meeting.getByText('我创建的')).toBeVisible();
			await expect(meeting.getByText('我添加的')).toHaveCount(0);
			await expectTotal(4);
			await center.screenshot({
				path: `${evidence}/skill-center-mine.png`,
				animations: 'disabled'
			});
			for (let i = 0; i < 28; i++) await create(api, `invoice-${i}`, `发票复核 ${i}`, '复核');
			await all.click();
			await expectTotal(32);
			const filtered = center.waitForResponse(
				(res) => {
					const url = new URL(res.url());
					return (
						url.pathname === '/api/v1/skill-center/' && url.searchParams.get('query') === '发票'
					);
				},
				{ timeout: 20_000 }
			);
			await center.getByRole('textbox', { name: '搜索技能' }).fill('发票');
			expect((await (await filtered).json()).total).toBe(31);
			await expect(rows).toHaveCount(30);
			await expectTotal(32);
			const identities = () => rows.evaluateAll((cards) => cards.map((card) => card.id));
			const first = await identities();
			await center.getByRole('button', { name: 'Page 2', exact: true }).click();
			await expect(rows).toHaveCount(1);
			await expectTotal(32);
			const keys = new Set([...first, ...(await identities())]);
			expect(keys.size).toBe(31);
			expect(keys.has('skill-item-uploaded-invoice-builder')).toBe(true);
			expect(keys.has('skill-item-native-invoice-builder')).toBe(true);
			await mine.click();
			await expect(rows).toHaveCount(2);
			await expect(manual).toBeVisible();
			await expect(zip).toBeVisible();
			await expect(meeting).toHaveCount(0);
			await expectTotal(32);
			await expect(otherTabs).toHaveText(otherCounts);
			await center.screenshot({ path: `${evidence}/skill-tab-total.png`, animations: 'disabled' });
			const removed = center.waitForResponse(`**/api/v1/skill-center/uploaded/${INVOICE}/install`);
			await zip.getByRole('button', { name: '移除' }).click();
			expect(await (await removed).json()).toMatchObject({
				added: false,
				default_enabled: true,
				disabled: true,
				enabled: false
			});
			await expect(rows).toHaveCount(1);
			await expect(manual).toBeVisible();
			await all.click();
			await expect(rows).toHaveCount(30);
			await mine.click();
			await expect(rows).toHaveCount(1);
			await expect(manual).toBeVisible();
			await expectTotal(32);

			// A filtered delete removes the native item only, even after a lost reply.
			const deletion = `/api/v1/skills/id/${INVOICE}/delete`;
			const commit = Promise.withResolvers<void>();
			await center.route('**' + deletion, async (route) => {
				await commit.promise;
				const response = await route.fetch();
				expect(await response.json()).toBe(true);
				native.splice(native.indexOf(INVOICE), 1);
				await route.fulfill({ response, json: false });
			});
			try {
				await manual.getByRole('button', { name: '删除' }).click();
				const started = center.waitForRequest('**' + deletion, { timeout: 15000 });
				await center.getByRole('dialog').getByRole('button', { name: '确认' }).click();
				await started;
				// A profile refresh replaces the same employee's session object. Let its
				// full count arrive while the write is still waiting at the HTTP boundary.
				await center.locator('button[aria-label="用户菜单"]:visible').first().click();
				await center.getByRole('button', { name: '更新您的状态' }).click();
				await center.locator('#status-message').fill('核对发票');
				const session = center.waitForResponse('**/api/v1/auths/', { timeout: 15000 });
				const snapshot = center.waitForResponse('**/api/v1/skill-center/?view=all&page=1', {
					timeout: 15000
				});
				await center.getByRole('dialog').getByRole('button', { name: '保存' }).click();
				expect((await (await session).json()).id).toBe(member.id);
				expect((await (await snapshot).json()).total).toBe(32);
				await expectTotal(32);
				const completed = center.waitForResponse('**' + deletion, { timeout: 15000 });
				commit.resolve();
				expect(await (await completed).json()).toBe(false);
			} finally {
				commit.resolve();
			}
			await expectTotal(31);
			await expect(center.getByText('没有找到技能', { exact: true })).toBeVisible();
			await expect(mine).toHaveAttribute('aria-selected', 'true');
			await expect(center.getByRole('textbox', { name: '搜索技能' })).toHaveValue('发票');
			await center.getByRole('button', { name: '清空搜索内容' }).click();
			await expect(meeting).toBeVisible();
			await expectTotal(31);
			await expect(otherTabs).toHaveText(otherCounts);
			await center.getByRole('button', { name: '创建', exact: true }).click();
			const added = 'expense-summary';
			await center.getByRole('textbox', { name: '技能名称' }).fill(added);
			await center.getByRole('textbox', { name: '技能说明' }).fill('汇总部门费用。');
			await center.getByRole('button', { name: '保存并创建' }).click();
			await expect(center).toHaveURL(/\/workspace\/skills$/);
			native.push(added);
			await expectTotal(32);
			await expect(otherTabs).toHaveText(otherCounts);
			errors(0);
		} finally {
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
