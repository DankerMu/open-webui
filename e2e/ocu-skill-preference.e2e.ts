import { expect, type Page, type Request } from '@playwright/test';
import {
	addMember,
	addLlm,
	createAgent,
	cleanUp,
	collectErrors,
	openMemberContext,
	runPrefix
} from './agent-fixtures';
import { admin, post, test } from './ocu-auth';
import { evidence } from './ocu-fixtures';
import { hold, createChat, finishedTurn } from './chat-send-fixtures';
import {
	INVOICE,
	INVOICE_FIXTURE,
	STUB_MODEL,
	enableStubProvider,
	SKILLS_PATH,
	byCy,
	openInChinese,
	openReader,
	removeQuietly,
	uploadRaw
} from './ocu-skill-fixtures';

const path = SKILLS_PATH + '/' + INVOICE;
const toggle = path + '/toggle';
const center = '/api/v1/skill-center/';
const card = (page: Page) => page.locator('#skill-item-uploaded-' + INVOICE);
const preference = (page: Page) => card(page).getByRole('switch', { name: INVOICE, exact: true });

async function stored(page: Page) {
	const response = await page.request.get(center);
	expect(response.status()).toBe(200);
	return (await response.json()).items.find((item: { key: string }) => item.key === INVOICE);
}

async function beforeAdding(page: Page) {
	const check = collectErrors(page, [{ path: toggle, status: 404, times: 1, clientLog: false }]);
	await page.goto('/workspace/skills');
	const row = card(page);
	const control = preference(page);
	const requests: string[] = [];
	page.on('request', (request) => {
		if (
			request.method() === 'PUT' ||
			(request.method() === 'POST' && new URL(request.url()).pathname === toggle)
		)
			requests.push(request.postData()!);
	});
	await expect(control).toBeChecked();
	await expect(row.getByText('不可用', { exact: true })).toBeVisible();
	await expect(row.getByText('未添加', { exact: true })).toBeVisible();
	await expect(row.getByText('只读', { exact: true })).toBeVisible();
	await page.route(
		'**' + toggle,
		(route) => route.fulfill({ status: 404, json: { detail: '本次切换被拒绝' } }),
		{ times: 1 }
	);
	await control.click();
	await expect(page.getByText('本次切换被拒绝')).toBeVisible();
	await expect(control).toBeChecked();
	await expect(control).toBeEnabled();
	expect(await stored(page)).toMatchObject({ added: false, disabled: false, enabled: false });
	await expect(page.getByText('本次切换被拒绝')).toBeHidden();
	const pause = await hold(page, toggle, 'POST');
	try {
		await control.dblclick();
		await pause.reached;
		await expect(control).toBeDisabled();
		await control.dispatchEvent('keydown', { key: ' ' });
	} finally {
		pause.release();
	}
	await expect(row.getByText('已禁用', { exact: true })).toBeVisible();
	await expect(row.getByText('未添加', { exact: true })).toBeVisible();
	await expect(control).not.toBeChecked();
	await page.screenshot({ path: evidence + '/skill-personal-switch.png', animations: 'disabled' });
	const answer = page.waitForResponse('**' + toggle);
	await control.click();
	expect(await (await answer).json()).toMatchObject({ name: INVOICE, enabled: false });
	await expect(row.getByText('已禁用', { exact: true })).toHaveCount(0);
	await expect(control).toBeChecked();
	await expect(row.getByText('不可用', { exact: true })).toBeVisible();
	expect(await stored(page)).toMatchObject({ added: false, disabled: false, enabled: false });
	expect(requests.map((body) => JSON.parse(body))).toEqual([
		{ enabled: false },
		{ enabled: false },
		{ enabled: true }
	]);
	await row.getByRole('button', { name: '添加', exact: true }).click();
	await expect(row.getByText('可用', { exact: true })).toBeVisible();
	await control.click();
	await expect(row.getByText('已禁用', { exact: true })).toBeVisible();
	expect(await stored(page)).toMatchObject({ added: true, disabled: true, enabled: false });
	check();
}

// Defer only the new-chat draft across both menu checks in the unsaved case.
// Leaving the timer to race the click would make the missing-draft case nondeterministic.
async function holdDraft(page: Page) {
	return page.evaluateHandle(() => {
		const write = Storage.prototype.setItem;
		let pending: string | undefined;
		Storage.prototype.setItem = function (key, value) {
			if (this === sessionStorage && key === 'chat-input') pending = value;
			else write.call(this, key, value);
		};
		return () => {
			Storage.prototype.setItem = write;
			if (pending !== undefined) sessionStorage.setItem('chat-input', pending);
		};
	});
}

async function openSlash(page: Page, restored: boolean) {
	await page.locator('a[href="/"][aria-label="新对话"]:visible').first().click();
	const input = page.locator('#chat-input');
	await expect(input).toHaveText(restored ? '/' : '');
	await input.click();
	if (!restored) await page.keyboard.type('/');
	await expect(input).toHaveText('/');
}

async function checkMenu(page: Page, enabled: boolean, restored: boolean) {
	// A restored slash can fetch before the input is clickable. Reject late responses
	// from requests that began before this navigation.
	const reads = new Set<Request>();
	const observe = (request: Request) => {
		if (request.method() === 'GET' && new URL(request.url()).pathname === SKILLS_PATH + '/')
			reads.add(request);
	};
	page.on('request', observe);
	try {
		const [list] = await Promise.all([
			page.waitForResponse((response) => reads.has(response.request())),
			openSlash(page, restored)
		]);
		expect(list.status()).toBe(200);
		expect(await list.json()).toContainEqual(expect.objectContaining({ name: INVOICE, enabled }));
		await expect(page.locator('#suggestions-container')).toBeVisible();
		const row = byCy(page, 'ocu-skills-slash-' + INVOICE);
		await expect(row).toHaveCount(enabled ? 1 : 0);
		if (enabled) await expect(row).toBeVisible();
		expect(reads.size).toBe(1);
		await page.keyboard.press('Escape');
	} finally {
		page.off('request', observe);
	}
}

async function afterLogin(page: Page, saved: boolean) {
	const check = collectErrors(page);
	await page.goto('/workspace/skills');
	const control = preference(page);
	await expect(control).not.toBeChecked();
	await expect(card(page).getByText('已禁用', { exact: true })).toBeVisible();
	const origin = await page.evaluate(() => performance.timeOrigin);
	const draft = () =>
		page.evaluate(() => JSON.parse(sessionStorage.getItem('chat-input') ?? '{}').prompt ?? '');
	const held = saved ? undefined : await holdDraft(page);
	try {
		for (const enabled of [false, true]) {
			if (enabled) {
				await control.click();
				await expect(card(page).getByText('可用', { exact: true })).toBeVisible();
			}
			const restored = enabled && saved;
			expect(await draft()).toBe(restored ? '/' : '');
			await checkMenu(page, enabled, restored);
			if (!enabled && saved) await expect.poll(draft).toBe('/');
			await page.locator('a[href="/workspace"]:visible').first().click();
			await expect(control).toBeChecked({ checked: enabled });
			await expect(page.locator('#suggestions-container')).toHaveCount(0);
		}
	} finally {
		await held?.evaluate((release) => release());
	}
	expect(await page.evaluate(() => performance.timeOrigin)).toBe(origin);
	check(0);
}

for (const saved of [true, false]) {
	test(`a reader sets the personal switch independently of adding, then signs in again (${saved ? 'saved' : 'unsaved'} slash)`, async ({
		page,
		browser
	}) => {
		test.setTimeout(120_000);
		const check = collectErrors(page);
		await openInChinese(page);
		const api = await admin(page);
		const member = await addMember(api, runPrefix('switch'), '技能读者');
		try {
			await uploadRaw(api, INVOICE_FIXTURE);
			await post(api, path + '/display-name', { display_name: '发票助手' });
			await post(api, path + '/access', {
				access_grants: [{ principal_type: 'user', principal_id: member.id, permission: 'read' }]
			});
			for (const exercise of [beforeAdding, (reader: Page) => afterLogin(reader, saved)]) {
				const session = await openMemberContext(browser, member);
				try {
					await exercise(await openReader(session));
					expect(await stored(page)).toMatchObject({
						added: false,
						disabled: false,
						enabled: true
					});
				} finally {
					await session.close();
				}
			}
		} finally {
			try {
				await removeQuietly(api, path);
			} finally {
				await cleanUp(api, { userId: member.id });
			}
		}
		check(0);
	});
}

test('manual defaults, drafts and sends follow personal access independently of agent bindings', async ({
	page,
	browser
}) => {
	test.setTimeout(120_000);
	const check = collectErrors(page);
	await openInChinese(page);
	const api = await admin(page);
	const agent = runPrefix('selections');
	const bound = agent + '-bound';
	const removable = agent + '-remove';
	const disabled = agent + '-disable';
	const skills: string[] = [],
		agents: string[] = [],
		llms: string[] = [],
		chats: string[] = [];
	const failures: unknown[] = [];
	const record = (error: unknown) => failures.push(error);
	let previous: Awaited<ReturnType<typeof enableStubProvider>>;
	const member = await addMember(api, agent);
	try {
		previous = await enableStubProvider(api);
		const grants = [{ principal_type: 'user', principal_id: member.id, permission: 'read' }];
		// A shared agent still requires a direct grant on its base model.
		expect(
			(
				await api.request.get('/api/v1/models/model?id=' + STUB_MODEL, { headers: api.headers })
			).status()
		).toBe(404);
		await addLlm(api, STUB_MODEL, grants);
		llms.push(STUB_MODEL);
		for (const [id, name] of [
			[bound, 'probe-invoice'],
			[removable, 'probe-report'],
			[disabled, 'probe-summary']
		]) {
			await post(api, '/api/v1/skills/create', {
				id,
				name,
				content: 'fixture body',
				access_grants: grants
			});
			skills.push(id);
		}
		await createAgent(api, {
			id: agent,
			name: '核对助手',
			baseModelId: STUB_MODEL,
			grants,
			meta: { skillIds: [bound, removable] }
		});
		agents.push(agent);
		const session = await openMemberContext(browser, member);
		try {
			const chat = await openReader(session);
			const errors = collectErrors(chat);
			await chat.goto('/workspace/skills');
			const add = async (key: string, added: boolean) => {
				const result = await chat.request.put(center + 'native/' + key + '/install', {
					data: { added }
				});
				expect(await result.json()).toMatchObject({ key, added });
			};
			await add(removable, true);
			const badge = chat.getByRole('button', { name: 'Available Skills' });
			const modal = chat.getByRole('dialog');
			const input = chat.locator('#chat-input');
			const open = async (name: string) => {
				await expect(badge).toHaveText('1');
				await badge.click();
				await expect(modal.getByText(name, { exact: true })).toBeVisible();
				await expect(modal.getByText('probe-invoice', { exact: true })).toHaveCount(0);
			};
			const send = async (text: string) => {
				await input.fill(text);
				const sent = chat.waitForResponse(
					(r) =>
						new URL(r.url()).pathname === '/api/chat/completions' && r.request().method() === 'POST'
				);
				await chat.locator('#send-message-button').click();
				const answer = await sent;
				expect(answer.status()).toBe(200);
				const id = (await answer.json()).chat_id;
				if (id && !chats.includes(id)) chats.push(id);
				const body = answer.request().postDataJSON();
				expect(body.model).toBe(agent);
				expect(body.skill_ids).toBeUndefined();
				await expect(
					chat
						.locator('#messages-container')
						.getByText(
							'Stub reply. Saw: no OCU system prompt. Skill counts: native-list:probe-invoice=1, native-list:probe-report=1.',
							{ exact: true }
						)
				).toBeVisible();
				await expect(badge).toHaveCount(0);
			};
			await chat.goto('/?models=' + agent);
			await open('probe-report');
			await chat.screenshot({ path: evidence + '/skill-selections.png', animations: 'disabled' });
			await chat.keyboard.press('Escape');
			// Another tab removes the only eligible default after the user saw its name.
			await add(removable, false);
			await send('检查智能体的独立绑定');
			await add(disabled, true);
			const turn = finishedTurn(agent);
			turn.history.messages.u1.content = '<$historical|原有标签>';
			const id = await createChat(chat, agent, {}, '恢复手选', turn);
			chats.push(id);
			await chat.evaluate(
				({ id, ids }) =>
					sessionStorage.setItem(
						'chat-input-' + id,
						JSON.stringify({ prompt: '草稿内容', selectedSkillIds: ids })
					),
				{ id, ids: [removable, disabled, bound, disabled] }
			);
			await chat.goto('/c/' + id);
			await expect(input).toContainText('草稿内容');
			await expect(chat.locator('#messages-container .mention')).toHaveText('$原有标签');
			await open('probe-summary');
			await chat.keyboard.press('Escape');
			await post(api, '/api/v1/skills/id/' + disabled + '/toggle');
			await send('手选已停用');
			await expect(chat.locator('#messages-container .mention')).toHaveText('$原有标签');
			const listing = await chat.request.get(center + '?kind=native');
			const rows = (await listing.json()).items;
			for (const key of [removable, bound])
				expect(rows.find((r: { key: string }) => r.key === key)).toMatchObject({
					enabled: false,
					added: false
				});
			const stored = await api.request.get('/api/v1/models/model?id=' + agent, {
				headers: api.headers
			});
			expect((await stored.json()).meta.skillIds).toEqual([bound, removable]);
			errors(0);
		} finally {
			await session.close();
			for (const id of chats) await removeQuietly(api, '/api/v1/chats/' + id);
		}
	} catch (error) {
		record(error);
	} finally {
		await cleanUp(api, { skills, agents, llms, userId: member.id }).catch(record);
		// If the update receipt is lost, setup restores the provider before it throws.
		if (previous !== undefined) await post(api, '/openai/config/update', previous).catch(record);
	}
	if (failures.length === 1) throw failures[0];
	if (failures.length > 1) throw new AggregateError(failures, 'Manual selection fixture failed');
	check(0);
});
