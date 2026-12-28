import { statSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { expect, type Browser, type Page } from '@playwright/test';
import {
	addMember,
	cleanUp,
	collectErrors,
	createAgent,
	openMemberContext,
	runPrefix
} from './agent-fixtures';
import { createChat } from './chat-send-fixtures';
import { admin, post, test, type Admin } from './ocu-auth';
import { context, evidence, setScenario } from './ocu-fixtures';
import {
	SKILLS_PATH,
	STUB_MODEL,
	answered,
	archive,
	byCy,
	centerPath,
	checked,
	filterRows,
	openInChinese,
	pickNative,
	pickPackage,
	readProviderConfig,
	removeFixture,
	saveAgent,
	storedMeta,
	storedModel,
	systemPromptRows,
	uploadRaw,
	withPinnedFilters
} from './ocu-skill-fixtures';

const invoice = 'probe-invoice';
const report = 'probe-report';
const summary = 'probe-summary';
const packages = [invoice, report];
const both = 'marked:probe-invoice,probe-report';
const manualInvoice = 'package-manual:probe-invoice=1';
const native = 'native-list:probe-summary=1';
const linked = 'package-binding:probe-invoice=1, package-binding:probe-report=1';
const reportOnly = 'package-binding:probe-report=1';
const read = (id: string) => ({ principal_type: 'user', principal_id: id, permission: 'read' });
type Reader = { page: Page; email: string; id: string; chats: string[] };
const scenario = (id: string, email: string) => JSON.stringify(['system-prompt', id, email]);

async function send(
	reader: Reader,
	model: string,
	manifest: string,
	counts: string,
	manual: string[] = []
) {
	const { page, email, chats } = reader;
	// A distinct, already saved chat avoids a prompt cached by an earlier turn.
	const id = await createChat(page, model, {}, '核对技能来源');
	chats.push(id);
	setScenario(scenario(id, email), manifest);
	await page.goto('/c/' + id);
	const input = page.locator('#chat-input');
	await input.click();
	const markers: string[] = [];
	for (const key of manual) {
		if (markers.length) await page.keyboard.type(' ');
		await page.keyboard.type('/' + key);
		const isNative = key === summary;
		const option = isNative
			? page.locator('#suggestions-container').getByText(summary, { exact: true })
			: byCy(page, 'ocu-skills-slash-' + key);
		await expect(option).toBeVisible();
		await page.keyboard.press('Enter');
		await expect(input).toBeFocused();
		const target = (isNative ? model + '-native' : 'ocu--' + key) + '|' + key;
		await expect(input.locator('[data-type=mention]').nth(markers.length)).toHaveAttribute(
			'data-id',
			target
		);
		markers.push('<$' + target + '>');
	}
	await page.keyboard.type(' check');
	await expect(input).toContainText('check');
	const offset = statSync(context.record).size;
	const completion = answered(page, '/api/chat/completions');
	await page.locator('#send-message-button').click();
	const response = await completion;
	expect(response.status()).toBe(200);
	const body = response.request().postDataJSON();
	expect(body.chat_id).toBe(id);
	expect(body.model).toBe(model);
	expect(body.skill_ids).toEqual(manual.includes(summary) ? [model + '-native'] : undefined);
	expect(body.user_message.content.trim().replace(/\s+/g, ' ')).toBe(
		[...markers, 'check'].join(' ')
	);
	const message = body.message_ids[0].message_id;
	const expected =
		'Stub reply. Saw: OCU stub system prompt (features: none).' +
		(counts ? ' Skill counts: ' + counts + '.' : '');
	const reply = page.locator('#message-' + message).getByText(expected, { exact: true });
	// A streaming reply may start with the zero-count prefix. Wait for the
	// specific final assistant row before comparing it and the visible reply.
	await expect
		.poll(
			async () => {
				const stored = await page.request.get('/api/v1/chats/' + id);
				expect(stored.status()).toBe(200);
				const { history } = (await stored.json()).chat;
				const row = history.messages[message];
				return (
					history.currentId === message &&
					row?.role === 'assistant' &&
					row.done === true &&
					row.content === expected
				);
			},
			{ message: 'Completed assistant reply must match ' + expected }
		)
		.toBe(true);
	await expect(reply).toBeVisible();
	// The private journal contains query identities. Only compare booleans here.
	const prompts = systemPromptRows(offset);
	expect(prompts.length).toBe(1);
	const query = new URL(prompts[0].target, context.stub).searchParams;
	expect(query.getAll('chat_id')).toEqual([id]);
	expect(
		query.getAll('user_email').length === 1 &&
			query.get('user_email') === email &&
			prompts[0].token_ok === true
	).toBe(true);
}

async function install(page: Page, key: string, kind = 'uploaded') {
	const response = await page.request.put(centerPath + kind + '/' + key + '/install', {
		data: { added: true }
	});
	expect(response.status()).toBe(200);
	expect(await response.json()).toMatchObject({ key, added: true, enabled: true });
}

// Check the actual personal state independently from the injected fixture.
async function choices(page: Page, agent: string) {
	const response = await page.request.get(centerPath);
	expect(response.status()).toBe(200);
	const { items } = await response.json();
	const result: Record<string, unknown> = {};
	for (const { kind, key, added, enabled, disabled, is_active } of items) {
		if (kind === 'uploaded' && packages.includes(key)) result[key] = { added, disabled, enabled };
		if (kind === 'native' && key === agent + '-native')
			result.native = { added, enabled, is_active };
	}
	return result;
}

async function exercise(author: Page, api: Admin, agent: string, a: Reader, b: Reader) {
	const unadded = { added: false, disabled: false, enabled: false };
	const active = { added: true, disabled: false, enabled: true };
	const off = { added: true, disabled: true, enabled: false };
	const readable = { added: false, enabled: false, is_active: true };
	const initial = { [invoice]: unadded, [report]: unadded, native: readable };
	expect(await choices(a.page, agent)).toEqual(initial);
	await send(a, agent, 'empty', native);
	expect(await choices(a.page, agent)).toEqual(initial);

	await install(a.page, invoice);
	await install(a.page, report);
	const added = { [invoice]: active, [report]: active, native: readable };
	expect(await choices(a.page, agent)).toEqual(added);
	await send(a, agent, both, native + ', ' + linked);

	// Same caller, personal choices, base model metadata and manifest. Only
	// the agent's saved bindings can explain a missing report instruction.
	await author.goto('/workspace/models/edit?id=' + agent);
	await checked(author, '可用 · ' + report).click();
	const skillIds = [agent + '-native'];
	expect(await saveAgent(author, api, agent)).toMatchObject({ skillIds, ocuSkills: [invoice] });
	expect((await storedMeta(api, STUB_MODEL)).ocuSkills).toEqual(packages);
	expect(await choices(a.page, agent)).toEqual(added);
	await send(a, agent, both, native + ', package-binding:probe-invoice=1');
	await a.page.mouse.move(0, 0);
	await a.page.screenshot({ path: evidence + '/agent-skill-unbound.png', animations: 'disabled' });
	expect(await choices(a.page, agent)).toEqual(added);
	await author.goto('/workspace/models/edit?id=' + agent);
	await pickPackage(author, report, '可用');
	expect(await saveAgent(author, api, agent)).toMatchObject({ skillIds, ocuSkills: packages });

	// B has no native grant and a different package list. A's other binding must not follow B.
	await install(b.page, report);
	const colleague = { [invoice]: unadded, [report]: active };
	expect(await choices(b.page, agent)).toEqual(colleague);
	await send(b, agent, 'marked:probe-report', reportOnly);
	await send(a, agent, both, native + ', ' + manualInvoice + ', ' + reportOnly, [invoice, invoice]);
	await a.page.mouse.move(0, 0);
	await a.page.screenshot({ path: evidence + '/agent-skill-sources.png', animations: 'disabled' });
	expect(await choices(a.page, agent)).toEqual(added);

	// The same binding metadata and prompt on a plain LLM imply no instruction.
	await send(a, STUB_MODEL, both, '');
	await send(a, STUB_MODEL, both, manualInvoice, [invoice]);

	await post(await admin(a.page), SKILLS_PATH + '/' + invoice + '/toggle', { enabled: false });
	expect(await choices(a.page, agent)).toEqual({ ...added, [invoice]: off });
	await send(a, agent, 'marked:probe-report', native + ', ' + reportOnly);
	await post(api, SKILLS_PATH + '/' + report + '/access', { access_grants: [read(b.id)] });
	expect(await choices(a.page, agent)).toEqual({ [invoice]: off, native: readable });
	await send(a, agent, 'empty', native);

	// Explicit native selection sends its body, not the binding-list entry.
	const key = agent + '-native';
	await install(a.page, key, 'native');
	await send(a, agent, 'empty', 'native-body:probe-summary=1', [summary]);
	await post(api, '/api/v1/skills/id/' + key + '/toggle');
	const last = { [invoice]: off, native: { added: true, enabled: false, is_active: false } };
	expect(await choices(a.page, agent)).toEqual(last);
	await send(a, agent, 'empty', '');
	expect(await choices(a.page, agent)).toEqual(last);
	await send(b, agent, 'marked:probe-report', reportOnly);
	expect(await choices(b.page, agent)).toEqual(colleague);
}

async function withReaders(
	browser: Browser,
	author: Page,
	id: string,
	members: Awaited<ReturnType<typeof addMember>>[]
) {
	const api = await admin(author);
	const readers: Reader[] = [];
	const sessions: Awaited<ReturnType<typeof openMemberContext>>[] = [];
	try {
		for (const member of members) {
			const session = await openMemberContext(browser, member);
			sessions.push(session);
			const page = await session.newPage();
			page.setDefaultTimeout(15000);
			readers.push({ page, email: member.email, id: member.id, chats: [] });
		}
		const checks = readers.map(({ page }) => collectErrors(page));
		for (const { page } of readers) await openInChinese(page);
		await exercise(author, api, id, readers[0], readers[1]);
		for (const check of checks) check(0);
	} finally {
		const closed = await Promise.allSettled(sessions.map((session) => session.close()));
		const removed = await Promise.allSettled(
			readers.flatMap(({ chats, email }) =>
				chats.map(async (chat) => {
					try {
						setScenario(scenario(chat, email), null);
					} finally {
						await removeFixture(api, '/api/v1/chats/' + chat);
					}
				})
			)
		);
		expect([...closed, ...removed].filter((r) => r.status === 'rejected')).toEqual([]);
	}
}

async function filterIds(api: Admin) {
	return (await filterRows(api)).map((row) => row.id).sort();
}

// Route API requests through the actual isolated backend. Drop the client
// acknowledgement only after independently seeing the committed state.
function override<T extends object>(target: T, methods: Partial<T>): T {
	return new Proxy(target, {
		get(original, field) {
			if (Object.hasOwn(methods, field)) return Reflect.get(methods, field);
			const value = Reflect.get(original, field);
			return typeof value === 'function' ? value.bind(original) : value;
		}
	});
}

for (const stage of ['provider', 'computer_use_filter', 'video_production_filter']) {
	test('restores the pinned stack after losing the receipt for ' + stage, async ({ page }) => {
		const check = collectErrors(page);
		await openInChinese(page);
		const api = await admin(page);
		const before = await readProviderConfig(api);
		const ids = await filterIds(api);
		const lost = new Error('Lost setup receipt');
		let injected = false;
		const request = override(api.request, {
			post: async (path, options) => {
				const response = await api.request.post(path, options);
				if (
					!injected &&
					(stage === 'provider'
						? path === '/openai/config/update'
						: path === '/api/v1/functions/create' && (await response.json()).id === stage)
				) {
					expect(response.status()).toBe(200);
					if (stage === 'provider')
						expect(isDeepStrictEqual(await readProviderConfig(api), before)).toBe(false);
					else expect(await filterIds(api)).toContain(stage);
					injected = true;
					throw lost;
				}
				return response;
			}
		});
		await expect(
			withPinnedFilters({ ...api, request }, async () => {
				throw new Error('Unexpected run');
			})
		).rejects.toBe(lost);
		expect(injected).toBe(true);
		expect(isDeepStrictEqual(await readProviderConfig(api), before), 'provider restored').toBe(
			true
		);
		expect(await filterIds(api)).toEqual(ids);
		check(0);
	});
}

test('the pinned stack refuses an occupied filter ID before any write', async ({ page }) => {
	const check = collectErrors(page);
	await openInChinese(page);
	const api = await admin(page);
	await withPinnedFilters(api, async () => {
		const ids = await filterIds(api);
		const writes: string[] = [];
		const request = override(api.request, {
			post: async (path, options) => {
				writes.push(path);
				return api.request.post(path, options);
			}
		});
		await expect(
			withPinnedFilters({ ...api, request }, async () => {
				throw new Error('Unexpected run');
			})
		).rejects.toThrow('occupied');
		expect(writes).toEqual([]);
		expect(await filterIds(api)).toEqual(ids);
	});
	check(0);
});

test('a failed delete receipt is reported after both filters and the provider are restored', async ({
	page
}) => {
	const check = collectErrors(page);
	await openInChinese(page);
	const api = await admin(page);
	const before = await readProviderConfig(api);
	const ids = await filterIds(api);
	const deletions: string[] = [];
	const request = override(api.request, {
		delete: async (path, options) => {
			const result = await api.request.delete(path, options);
			deletions.push(path);
			if (deletions.length === 1) return override(result, { json: async () => false });
			return result;
		}
	});
	await expect(
		withPinnedFilters({ ...api, request }, async () => {
			expect((await filterIds(api)).length).toBe(ids.length + 2);
		})
	).rejects.toThrow('Filter cleanup failed');
	expect(deletions).toHaveLength(2);
	expect(isDeepStrictEqual(await readProviderConfig(api), before), 'provider restored').toBe(true);
	expect(await filterIds(api)).toEqual(ids);
	check(0);
});

test('saved agent bindings and manual choices reach only the intended caller and model', async ({
	page,
	browser
}) => {
	// Real editor, separate browser logins, multiple saved chats and teardown.
	test.setTimeout(180_000);
	const check = collectErrors(page);
	await openInChinese(page);
	const api = await admin(page);
	const id = runPrefix('observe');
	const skills: string[] = [],
		agents: string[] = [],
		llms: string[] = [],
		uploaded: string[] = [];
	const members: Awaited<ReturnType<typeof addMember>>[] = [];
	await withPinnedFilters(api, async () => {
		try {
			for (const suffix of ['a', 'b'])
				members.push(await addMember(api, id + '-' + suffix, '测试员工 ' + suffix));
			const grants = members.map((m) => read(m.id));
			expect((await storedModel(api, STUB_MODEL)).status()).toBe(404);
			await post(api, '/api/v1/models/create', {
				id: STUB_MODEL,
				name: STUB_MODEL,
				base_model_id: null,
				params: {},
				meta: { ocuSkills: packages },
				access_grants: grants
			});
			llms.push(STUB_MODEL);
			const base = await (await storedModel(api, STUB_MODEL)).json();
			expect(base.base_model_id).toBeNull();
			expect(base.meta.ocuSkills).toEqual(packages);
			const skill = { id: id + '-native', name: summary };
			await post(api, '/api/v1/skills/create', {
				...skill,
				content: 'sample',
				access_grants: [grants[0]]
			});
			skills.push(skill.id);
			for (const key of packages) {
				await uploadRaw(api, await archive(key, '可读脚本包'));
				uploaded.push(key);
				await post(api, SKILLS_PATH + '/' + key + '/access', { access_grants: grants });
			}
			await createAgent(api, { id, name: '样例智能体', baseModelId: STUB_MODEL, grants });
			agents.push(id);
			await page.goto('/workspace/models/edit?id=' + id);
			await pickNative(page, skill);
			for (const key of packages) await pickPackage(page, key, '可用');
			const bindings = { skillIds: [skill.id], ocuSkills: packages };
			expect(await saveAgent(page, api, id)).toMatchObject(bindings);
			await withReaders(browser, page, id, members);
			expect(await storedMeta(api, id)).toMatchObject(bindings);
		} finally {
			const removed = await Promise.allSettled(
				uploaded.map((key) => removeFixture(api, SKILLS_PATH + '/' + key))
			);
			try {
				await cleanUp(api, { agents, llms, skills });
			} finally {
				const users = await Promise.allSettled(members.map((m) => cleanUp(api, { userId: m.id })));
				expect([...removed, ...users].filter((r) => r.status === 'rejected')).toEqual([]);
			}
		}
	});
	check(0);
});
