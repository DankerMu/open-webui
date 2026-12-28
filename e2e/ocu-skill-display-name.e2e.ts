import { expect, type Locator, type Page } from '@playwright/test';
import { admin, openAuthenticatedPage, post, test } from './ocu-auth';
import {
	addMember,
	addSkill,
	cleanUp,
	collectErrors,
	openMemberContext,
	runPrefix
} from './agent-fixtures';
import { evidence } from './ocu-fixtures';
import { hold } from './chat-send-fixtures';
import {
	archive,
	UPLOAD_PATH,
	adminScreenshot,
	packageCard,
	packageManager,
	INVOICE,
	INVOICE_FIXTURE,
	SKILLS_PATH,
	STUB_MODEL,
	STUB_REPLY,
	byCy,
	enableStubProvider,
	leaveChat,
	openInChinese,
	removeQuietly,
	uploadRaw
} from './ocu-skill-fixtures';

const DISPLAY_NAME_PATH = `${SKILLS_PATH}/${INVOICE}/display-name`;
const DISPLAY_NAME = '发票生成';
// One character over the server's 32-character limit (design.md Decision 3, rule 1).
const TOO_LONG = '发'.repeat(33);
const TOO_LONG_REASON = 'display name must be at most 32 characters';

const displayNameSaved = (page: Page) =>
	page.waitForResponse(
		(response) =>
			new URL(response.url()).pathname === DISPLAY_NAME_PATH &&
			response.request().method() === 'POST'
	);

const labelButton = (page: Page, key: string) =>
	packageCard(page, key).getByRole('button', { name: '显示名', exact: true });

// A label editor can be destroyed while the server is still processing its save.
async function reopenDuringSave(page: Page, key: string, open: Locator, label: string) {
	const path = SKILLS_PATH + '/' + key + '/display-name';
	const field = byCy(page, 'ocu-skills-display-name-input-' + key);
	const pending = await hold(page, path, 'POST');
	const writes: string[] = [];
	page.on('request', (request) => {
		if (new URL(request.url()).pathname === path && request.method() === 'POST')
			writes.push(request.postDataJSON().display_name);
	});
	const reply = page.waitForResponse('**' + path);
	try {
		await field.fill(label);
		await byCy(page, 'ocu-skills-display-name-save-' + key).click();
		await pending.reached;
		await page.keyboard.press('Escape');
		await expect(field).toHaveCount(0);
		// Deliver a queued action even if the button has since become disabled.
		await open.dispatchEvent('click');
		await expect(open).toBeDisabled({ timeout: 2_000 });
		await expect(field).toHaveCount(0);
	} finally {
		pending.release();
	}
	expect((await reply).status()).toBe(200);
	const card = packageCard(page, key);
	await expect(card.getByText(label || key, { exact: true })).toBeVisible();
	await open.click();
	await expect(field).toBeEnabled();
	await expect(field).toHaveValue(label);
	expect(writes).toEqual([label]);
}

test('center: an owner saves, corrects and clears a package label without changing the key', async ({
	page,
	browser
}) => {
	test.setTimeout(120_000);
	const checks = collectErrors(page);
	await openInChinese(page);
	const api = await admin(page);
	const key = runPrefix('label');
	const member = await addMember(api, key, '技能作者');
	const path = SKILLS_PATH + '/' + key;
	try {
		const context = await openMemberContext(browser, member);
		try {
			await context.addInitScript(() => localStorage.setItem('locale', 'zh-CN'));
			const editor = await context.newPage();
			const check = collectErrors(editor, path + '/display-name');
			const zip = await archive(key, '每周报销');
			const created = await context.request.post(UPLOAD_PATH, {
				data: zip,
				headers: { 'Content-Type': 'application/zip' }
			});
			expect(created.status()).toBe(200);
			const stored = async () => {
				const response = await api.request.get(SKILLS_PATH + '/admin', { headers: api.headers });
				return (await response.json()).find((s: { name: string }) => s.name === key);
			};
			const before = await stored();
			await editor.goto('/workspace/skills');
			const card = packageCard(editor, key);
			const edit = labelButton(editor, key);
			const field = editor.getByRole('textbox', { name: '显示名', exact: true });
			const setLabel = async (label: string, status: number) => {
				await field.fill(label);
				const reply = editor.waitForResponse('**' + path + '/display-name');
				await editor.getByRole('button', { name: '保存', exact: true }).click();
				const result = await reply;
				expect(result.status()).toBe(status);
				if (status === 200) {
					expect(await result.json()).not.toHaveProperty('access_grants');
					await expect(field).toHaveCount(0);
				}
			};
			await expect(edit).toBeEnabled();
			await edit.click();
			await expect(field).toHaveValue('');
			await setLabel('  ' + DISPLAY_NAME + ' ', 200);
			await expect(card.getByText(DISPLAY_NAME, { exact: true })).toBeVisible();
			await expect(card.getByText('/' + key, { exact: true })).toBeVisible();
			await editor.reload();
			await edit.click();
			await expect(field).toHaveValue(DISPLAY_NAME);
			await editor.screenshot({
				path: evidence + '/skill-display-name.png',
				animations: 'disabled'
			});
			await setLabel(TOO_LONG, 400);
			await expect(editor.getByText(TOO_LONG_REASON, { exact: true })).toBeVisible();
			await expect(field).toHaveValue(TOO_LONG);
			expect((await stored()).display_name).toBe(DISPLAY_NAME);
			await setLabel('', 200);
			await expect(card.getByText(key, { exact: true })).toBeVisible();
			await expect(card.getByText('/' + key, { exact: true })).toHaveCount(0);
			await edit.click();
			await reopenDuringSave(editor, key, edit, '重开后核对');
			expect((await stored()).display_name).toBe('重开后核对');
			await reopenDuringSave(editor, key, edit, '');
			await editor.keyboard.press('Escape');
			expect(await stored()).toMatchObject({
				name: key,
				display_name: null,
				zip_sha256: before.zip_sha256,
				created_by: member.id,
				access_grants: before.access_grants
			});
			await editor.route('**/api/v1/auths/', async (route) => {
				const response = await route.fetch();
				const session = await response.json();
				session.permissions.workspace.skills = false;
				await route.fulfill({ response, json: session });
			});
			await editor.reload();
			await expect(card).toBeVisible();
			await expect(edit).toHaveCount(0);
			check(1);
		} finally {
			await context.close();
		}
	} finally {
		try {
			await removeQuietly(api, path);
		} finally {
			await cleanUp(api, { userId: member.id });
		}
	}
	checks(0);
});

test('administrator at the center: a saved display name survives a reload; a rejected one keeps the typed text', async ({
	page
}) => {
	const checkErrors = collectErrors(page, DISPLAY_NAME_PATH);
	await openInChinese(page);
	const api = await admin(page);
	await removeQuietly(api, `${SKILLS_PATH}/${INVOICE}`);
	try {
		await uploadRaw(api, INVOICE_FIXTURE);

		await page.goto('/workspace/skills');
		const manage = packageManager(page);
		const edit = labelButton(page, INVOICE);
		await manage.click();
		expect(new URL(page.url()).pathname).toBe('/workspace/skills');
		const field = byCy(page, `ocu-skills-display-name-input-${INVOICE}`);
		const save = byCy(page, `ocu-skills-display-name-save-${INVOICE}`);
		await expect(field).toHaveValue('');
		await field.fill(DISPLAY_NAME);
		const saved = displayNameSaved(page);
		await save.click();
		expect((await saved).status()).toBe(200);

		await expect(packageCard(page, INVOICE)).toContainText(DISPLAY_NAME);
		await page.reload();
		await manage.click();
		await expect(field).toHaveValue(DISPLAY_NAME);
		await adminScreenshot(page, 'ocu-skill-display-name-admin');

		await field.fill(TOO_LONG);
		const rejected = displayNameSaved(page);
		await save.click();
		expect((await rejected).status()).toBe(400);
		await expect(
			page.locator('[data-sonner-toast]').filter({ hasText: TOO_LONG_REASON })
		).toBeVisible();
		await expect(field).toHaveValue(TOO_LONG);
		const listed = await api.request.get(`${SKILLS_PATH}/admin`, { headers: api.headers });
		expect(listed.status()).toBe(200);
		expect((await listed.json()).find((skill: { name: string }) => skill.name === INVOICE)).toEqual(
			expect.objectContaining({ name: INVOICE, display_name: DISPLAY_NAME })
		);

		await reopenDuringSave(page, INVOICE, edit, '从管理清单保存');
		await reopenDuringSave(page, INVOICE, manage, '从卡片保存');
		await page.keyboard.press('Escape');
	} finally {
		await removeQuietly(api, `${SKILLS_PATH}/${INVOICE}`);
	}
	checkErrors(1);
});

test('personal card: a stored label precedes the English name in the center', async ({ page }) => {
	const checkErrors = collectErrors(page, DISPLAY_NAME_PATH);
	await openInChinese(page);
	const api = await admin(page);
	await removeQuietly(api, `${SKILLS_PATH}/${INVOICE}`);
	try {
		// The administrator owns the private upload and can read it.
		await uploadRaw(api, INVOICE_FIXTURE);
		await post(api, DISPLAY_NAME_PATH, { display_name: DISPLAY_NAME });

		await page.goto('/workspace/skills');
		expect(new URL(page.url()).pathname).toBe('/workspace/skills');
		const card = packageCard(page, INVOICE);
		const label = card.getByText(DISPLAY_NAME, { exact: true });
		const slug = card.getByText('/' + INVOICE, { exact: true });
		await expect(card).toHaveAccessibleName(DISPLAY_NAME);
		await expect(label).toBeVisible();
		await expect(slug).toBeVisible();
		await expect(label.or(slug)).toHaveText([DISPLAY_NAME, '/' + INVOICE]);
		await page.screenshot({
			path: `${evidence}/ocu-skill-display-name-personal.png`,
			fullPage: true,
			animations: 'disabled'
		});
	} finally {
		await removeQuietly(api, `${SKILLS_PATH}/${INVOICE}`);
	}
	checkErrors(0);
});

const MARKER = `<$ocu--${INVOICE}|${DISPLAY_NAME}>`;

/**
 * The stub provider and the uploaded skill named DISPLAY_NAME around `run`, which starts on a new
 * chat with the stub model; `send` returns the sent user message text. Restores the provider and
 * deletes the skill and the sent chat after.
 */
async function withNamedSkill(page: Page, run: (send: () => Promise<string>) => Promise<void>) {
	const checkErrors = collectErrors(page, DISPLAY_NAME_PATH);
	await openInChinese(page);
	const api = await admin(page);
	const openai = await enableStubProvider(api);
	let chatId: string | null = null;
	let restore: PromiseSettledResult<unknown>[] = [];
	const send = async (): Promise<string> => {
		const completion = page.waitForResponse(
			(response) =>
				new URL(response.url()).pathname === '/api/chat/completions' &&
				response.request().method() === 'POST'
		);
		await page.locator('#send-message-button').click();
		const answer = await completion;
		chatId = (await answer.json()).chat_id;
		expect(typeof chatId).toBe('string');
		return answer.request().postDataJSON().user_message.content;
	};
	try {
		await removeQuietly(api, `${SKILLS_PATH}/${INVOICE}`);
		await uploadRaw(api, INVOICE_FIXTURE);
		await post(api, DISPLAY_NAME_PATH, { display_name: DISPLAY_NAME });
		// A fresh load picks up the provider; the locale stays Chinese from openInChinese.
		await openAuthenticatedPage(page, `/?models=${STUB_MODEL}`);
		await expect(page.locator('#chat-input')).toBeVisible();
		await run(send);
	} finally {
		// Restore everything even when one step fails; a failure of the case itself still wins.
		const left = await Promise.allSettled([leaveChat(page)]);
		restore = [
			...left,
			...(await Promise.allSettled([
				...(chatId ? [removeQuietly(api, `/api/v1/chats/${chatId}`)] : []),
				removeQuietly(api, `${SKILLS_PATH}/${INVOICE}`),
				post(api, '/openai/config/update', openai)
			]))
		];
	}
	const failed = restore.find((result) => result.status === 'rejected');
	if (failed) throw failed.reason;
	checkErrors(0);
}

/** Pick the skill from the `/` menu by its display name and type a request after the chip. */
async function pickSkill(page: Page) {
	const input = page.locator('#chat-input');
	await input.click();
	await page.keyboard.type('/发票');
	const row = byCy(page, `ocu-skills-slash-${INVOICE}`);
	await expect(row).toBeVisible();
	await expect(row).toHaveAttribute('data-selected', 'true');
	await expect(row).toContainText(DISPLAY_NAME);
	await expect(row).toContainText(INVOICE);
	await page.keyboard.press('Enter');
	await expect(input.locator('[data-type="mention"]')).toHaveText(`$${DISPLAY_NAME}`);
	await page.keyboard.type(' 做发票');
}

test('slash menu: the display name is offered, inserted, sent in the marker and shown in the bubble', async ({
	page
}) => {
	// Admin set-up, the stub completion and the restore outlast 60 s on slow runners.
	test.setTimeout(120_000);
	await withNamedSkill(page, async (send) => {
		await pickSkill(page);
		expect(await send()).toContain(MARKER);
		const messages = page.locator('#messages-container');
		await expect(messages.getByText(STUB_REPLY)).toBeVisible();

		await expect(messages.locator('.mention', { hasText: `$${DISPLAY_NAME}` })).toBeVisible();
		await expect(messages.getByText(`$ocu--${INVOICE}`)).toHaveCount(0);
		await page.screenshot({
			path: `${evidence}/ocu-skill-display-name-slash.png`,
			fullPage: true,
			animations: 'disabled'
		});
	});
});

test('slash menu: identical keys and labels stay distinct in the sent message', async ({
	page,
	browser
}) => {
	test.setTimeout(120_000);
	await withNamedSkill(page, async (send) => {
		const api = await admin(page);
		const member = await addMember(api, runPrefix('slash'));
		const skills: string[] = [];
		try {
			const owner = await openMemberContext(browser, member);
			try {
				const result = await owner.request.post('/api/v1/skills/create', {
					data: { id: INVOICE, name: DISPLAY_NAME, content: '核对票面信息', published: true }
				});
				expect(result.status()).toBe(200);
				skills.push(INVOICE);
			} finally {
				await owner.close();
			}

			const input = page.locator('#chat-input');
			const chips = input.locator('[data-type="mention"]');
			const rows = page.locator('#suggestions-container button').filter({ hasText: DISPLAY_NAME });
			const pack = byCy(page, 'ocu-skills-slash-' + INVOICE);
			const search = async () => {
				const loaded = page.waitForResponse(
					(response) => {
						const url = new URL(response.url());
						return (
							url.pathname === '/api/v1/skill-center/' &&
							url.searchParams.get('kind') === 'native' &&
							url.searchParams.get('query') === '发票'
						);
					},
					{ timeout: 15000 }
				);
				await page.keyboard.type('/发票');
				expect((await loaded).status()).toBe(200);
				await expect(pack).toBeVisible();
			};
			await input.click();
			await search();
			// Public employee-owned skills need adding, even for an administrator.
			await expect(rows).toHaveCount(1);
			// Let the rich editor clear its own suggestion range before beginning the next query.
			await input.press('ControlOrMeta+a');
			await input.press('Backspace');
			await expect(input).toHaveText('');
			await expect(pack).toHaveCount(0);
			const added = await page.request.put('/api/v1/skill-center/native/' + INVOICE + '/install', {
				data: { added: true }
			});
			expect(await added.json()).toMatchObject({ key: INVOICE, added: true, enabled: true });
			await input.click();
			await search();
			await expect(rows).toHaveCount(2);
			await expect(rows.first()).toHaveAttribute('data-selected', 'true');
			await page.keyboard.press('ArrowDown');
			await expect(pack).toHaveAttribute('data-selected', 'true');
			await page.keyboard.press('ArrowUp');
			await expect(rows.first()).toHaveAttribute('data-selected', 'true');
			await expect(pack).toHaveAttribute('data-selected', 'false');
			await page.keyboard.press('ArrowDown');
			await expect(pack).toHaveAttribute('data-selected', 'true');
			await page.screenshot({ path: evidence + '/skill-slash.png', animations: 'disabled' });
			await page.keyboard.press('Enter');
			await expect(chips.first()).toHaveAttribute(
				'data-id',
				'ocu--' + INVOICE + '|' + DISPLAY_NAME
			);
			await page.keyboard.type(' ');
			await search();
			await expect(rows).toHaveCount(2);
			await rows.first().click();
			await expect(chips.nth(1)).toHaveAttribute('data-id', INVOICE + '|' + DISPLAY_NAME);
			await page.keyboard.type(' 请核对');
			const sent = await send();
			expect(sent).toContain(MARKER);
			expect(sent).toContain('<$' + INVOICE + '|' + DISPLAY_NAME + '>');
			await expect(page.locator('#messages-container .mention')).toHaveText([
				'$' + DISPLAY_NAME,
				'$' + DISPLAY_NAME
			]);
		} finally {
			await cleanUp(api, { skills, userId: member.id });
		}
	});
});

test('slash menu: a late native page keeps the chosen package in view', async ({ page }) => {
	test.setTimeout(120_000);
	await withNamedSkill(page, async () => {
		const api = await admin(page);
		const prefix = runPrefix('scroll');
		const skills: string[] = [];
		try {
			const first = await api.request.post(UPLOAD_PATH, {
				data: await archive(prefix, '先显示的包'),
				headers: { ...api.headers, 'Content-Type': 'application/zip' }
			});
			expect(first.status()).toBe(200);
			await post(api, SKILLS_PATH + '/' + prefix + '/display-name', { display_name: '发票' });
			for (let i = 0; i < 30; i++) {
				const id = prefix + '-' + i;
				await addSkill(api, { id, name: '发票校验 ' + i });
				skills.push(id);
			}

			const input = page.locator('#chat-input');
			const pack = byCy(page, 'ocu-skills-slash-' + INVOICE);
			const late = await hold(page, '/api/v1/skill-center/', 'GET');
			try {
				await input.click();
				await page.keyboard.type('/发票');
				await late.reached;
				await expect(byCy(page, 'ocu-skills-slash-' + prefix)).toHaveAttribute(
					'data-selected',
					'true'
				);
				await page.keyboard.press('ArrowDown');
				await expect(pack).toHaveAttribute('data-selected', 'true');
				await expect(pack).toBeInViewport({ ratio: 1 });
			} finally {
				late.release();
			}
			await expect(
				page.locator('#suggestions-container button').filter({ hasText: '发票校验' })
			).toHaveCount(30);
			await expect(pack).toHaveAttribute('data-selected', 'true');
			await expect(pack).toBeInViewport({ ratio: 1 });
			await page.keyboard.press('Enter');
			await expect(input.locator('[data-type="mention"]')).toHaveAttribute(
				'data-id',
				'ocu--' + INVOICE + '|' + DISPLAY_NAME
			);
		} finally {
			await removeQuietly(api, SKILLS_PATH + '/' + prefix);
			await cleanUp(api, { skills });
		}
	});
});

test('draft restore: a reloaded draft still sends the skill marker with its display name', async ({
	page
}) => {
	test.setTimeout(120_000);
	await withNamedSkill(page, async (send) => {
		await pickSkill(page);
		// The draft write is debounced (500 ms); reloading before it lands would restore nothing.
		await expect
			.poll(() =>
				page.evaluate(() => JSON.parse(sessionStorage.getItem('chat-input') ?? '{}').prompt ?? '')
			)
			.toContain(MARKER);

		await page.reload();
		const input = page.locator('#chat-input');
		await expect(input.locator('[data-type="mention"]')).toHaveText(`$${DISPLAY_NAME}`);
		await expect(input).toContainText('做发票');
		await page.screenshot({
			path: `${evidence}/ocu-skill-draft-label.png`,
			fullPage: true,
			animations: 'disabled'
		});
		// The chip reads the label even when the marker lost it; only the sent text proves the fix.
		expect(await send()).toContain(MARKER);
		await expect(page.locator('#messages-container').getByText(STUB_REPLY)).toBeVisible();
	});
});

// A Responses-style call and its output, as the backend stores them in message.output.
const toolCall = (id: string, name: string, args: object, text: string) => [
	{
		type: 'function_call',
		id: `fc-${id}`,
		call_id: `call-${id}`,
		name,
		arguments: JSON.stringify(args),
		status: 'completed'
	},
	{
		type: 'function_call_output',
		call_id: `call-${id}`,
		output: [{ type: 'input_text', text }],
		status: 'completed'
	}
];

test('tool calls: a skill read is labelled with the display name, collapsed and expanded', async ({
	page
}) => {
	const checkErrors = collectErrors(page, DISPLAY_NAME_PATH);
	await openInChinese(page);
	const api = await admin(page);
	let chatId: string | null = null;
	let cleanup: PromiseSettledResult<unknown>[] = [];
	try {
		await removeQuietly(api, `${SKILLS_PATH}/${INVOICE}`);
		// The owner's personal listing carries the display name.
		await uploadRaw(api, INVOICE_FIXTURE);
		await post(api, DISPLAY_NAME_PATH, { display_name: DISPLAY_NAME });

		await post(api, SKILLS_PATH + '/' + INVOICE + '/toggle', { enabled: false });
		const now = Math.floor(Date.now() / 1000);
		const skillMessage = {
			id: 'skill-read-a',
			parentId: null,
			childrenIds: ['skill-read-b'],
			role: 'assistant',
			content: '',
			timestamp: now,
			done: true,
			output: [
				...toolCall(
					'skill',
					'view',
					{ description: '读取技能说明', path: `/mnt/skills/user/${INVOICE}/SKILL.md` },
					`# ${INVOICE}`
				),
				...toolCall('bash', 'bash_tool', { command: 'ls' }, 'ok'),
				{
					type: 'message',
					role: 'assistant',
					content: [{ type: 'output_text', text: '技能已读取' }]
				}
			]
		};
		const builtinMessage = {
			id: 'skill-read-b',
			parentId: skillMessage.id,
			childrenIds: [],
			role: 'assistant',
			content: '',
			timestamp: now + 1,
			done: true,
			output: toolCall(
				'docx',
				'view',
				{ description: '读取内置技能', path: '/mnt/skills/public/docx/SKILL.md' },
				'# docx'
			)
		};
		const created = await post(api, '/api/v1/chats/new', {
			chat: {
				title: 'Skill display name tool calls',
				history: {
					messages: { [skillMessage.id]: skillMessage, [builtinMessage.id]: builtinMessage },
					currentId: builtinMessage.id
				}
			}
		});
		chatId = created.id;
		expect(typeof chatId).toBe('string');

		await page.goto(`/c/${chatId}`);
		const skillTurn = page.locator(`#message-${skillMessage.id}`);
		const visibleLabel = (row: Locator) => row.locator('[class~="@md:inline"]');
		const toggle = skillTurn.locator('[aria-label="展开/收起详情"]');
		await expect(toggle).toHaveAttribute('aria-expanded', 'false');
		await expect(toggle).toContainText('已分析');
		await expect(toggle).toContainText(`使用技能：${DISPLAY_NAME}, bash_tool`);
		await expect(skillTurn.locator('[id$="-tool-call"]')).toHaveCount(0);

		await toggle.click();
		await expect(toggle).toHaveAttribute('aria-expanded', 'true');
		await expect(visibleLabel(skillTurn.locator('[id$="-0-tool-call"]'))).toHaveText(
			`使用技能：${DISPLAY_NAME}`
		);
		await expect(visibleLabel(skillTurn.locator('[id$="-1-tool-call"]'))).toHaveText(
			'查看来自 bash_tool 的结果'
		);
		await expect(
			visibleLabel(page.locator(`#message-${builtinMessage.id} [id$="-tool-call"]`))
		).toHaveText('查看来自 view 的结果');
		await page.screenshot({
			path: `${evidence}/ocu-skill-display-name-tool-call.png`,
			fullPage: true,
			animations: 'disabled'
		});

		// Stay on the same page: the previous tool read has already warmed the name cache.
		const origin = await page.evaluate(() => performance.timeOrigin);
		await page.locator('a[href="/workspace"]:visible').first().click();
		await expect(page).toHaveURL(/\/workspace\/models$/);
		await page.locator('[data-workspace-tab="skills"]').click();
		await labelButton(page, INVOICE).click();
		const field = page.getByRole('textbox', { name: '显示名', exact: true });
		await expect(field).toHaveValue(DISPLAY_NAME);
		await field.fill('最新发票');
		const saved = displayNameSaved(page);
		await page.getByRole('button', { name: '保存', exact: true }).click();
		expect((await saved).status()).toBe(200);
		await expect(page.getByText('最新发票', { exact: true })).toBeVisible();
		const open = page.getByRole('button', { name: '展开侧边栏', exact: true });
		if (await open.isVisible()) await open.click();
		await page.locator(`a[href="/c/${chatId}"]`).first().click();
		await expect(toggle).toContainText('使用技能：最新发票, bash_tool');
		if ((await toggle.getAttribute('aria-expanded')) === 'false') await toggle.click();
		await expect(visibleLabel(skillTurn.locator('[id$="-0-tool-call"]'))).toHaveText(
			'使用技能：最新发票'
		);
		expect(await page.evaluate(() => performance.timeOrigin)).toBe(origin);
	} finally {
		const left = await Promise.allSettled([leaveChat(page)]);
		cleanup = [
			...left,
			...(await Promise.allSettled([
				...(chatId ? [removeQuietly(api, `/api/v1/chats/${chatId}`)] : []),
				removeQuietly(api, `${SKILLS_PATH}/${INVOICE}`)
			]))
		];
	}
	const failed = cleanup.find((result) => result.status === 'rejected');
	if (failed) throw failed.reason;
	checkErrors(0);
});
