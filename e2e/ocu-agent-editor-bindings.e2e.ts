import { expect, type Page, type Request } from '@playwright/test';
import { admin, post, test, type Admin } from './ocu-auth';
import {
	addGroup,
	addLlm,
	addSkill as createSkill,
	afterPaint,
	offerLlms,
	publishLlm,
	addMember,
	openMemberContext,
	cleanUp,
	collectErrors,
	createAgent,
	runPrefix
} from './agent-fixtures';
import { hold } from './chat-send-fixtures';
import { evidence } from './ocu-fixtures';
import {
	STUB_MODEL,
	checked,
	type BindingRows,
	centerPath,
	bindingPages,
	disableWorkspace,
	packagePicker,
	pickPackage,
	withLostPackages,
	checkLostPackages,
	checkPackageRefusal,
	SKILLS_PATH,
	archive,
	enableStubProvider,
	openInChinese,
	skillRequests,
	uploadRaw
} from './ocu-skill-fixtures';

// Characterisation of the bindings block of ModelEditor.svelte (openspec/changes/archive/2026-12-18-webui-agent-center,
// task 19.1): what the agent editor and the administrator's LLM settings store for knowledge, tools,
// native Skills and filters. Green on the unchanged editor; it must stay green after the move (19.2).
const SAVE = '保存并更新';
const UPDATE_PATH = '/api/v1/models/model/update';
const CREATE_PATH = '/api/v1/models/create';
const LLM_SETTINGS = '/?settings=admin%3Amodels';
const TOOL_SOURCE = `class Tools:
    def echo(self, text: str) -> str:
        """
        Return the text unchanged.
        :param text: The text to return.
        """
        return text
`;
const FILTER_SOURCE = `class Filter:
    def inlet(self, body: dict) -> dict:
        return body
`;

type Row = { id: string; name: string };
type Rows = ReturnType<typeof rowsFor>;
type Undo = { row: string; run: () => Promise<unknown> };

/** Tool and function ids must be Python identifiers, so they take `_` where the prefix has `-`. */
function rowsFor(prefix: string) {
	const identifier = prefix.replaceAll('-', '_');
	return {
		tool: { id: `${identifier}_tool`, name: `${prefix} tool` },
		skills: [
			{ id: `${prefix}-skill-one`, name: `${prefix} skill one` },
			{ id: `${prefix}-skill-two`, name: `${prefix} skill two` }
		] as [Row, Row],
		filter: { id: `${identifier}_filter`, name: `${prefix} filter` },
		// A reference in meta, not a stored knowledge base: the editor shows and stores the reference
		// without fetching the row (ModelEditor.svelte toModelKnowledgeReference), so no row is needed.
		knowledge: { id: `${prefix}-knowledge`, name: `${prefix} knowledge`, type: 'collection' },
		agent: { id: `${prefix}-agent`, name: `${prefix} agent` }
	};
}

async function remove(api: Admin, path: string) {
	const status = (await api.request.delete(path, { headers: api.headers })).status();
	expect(status, path).toBe(200);
}

/**
 * Tools, Skills and functions have no helper in agent-fixtures.ts, so they are posted directly;
 * each row pushes its own undo step as soon as it exists.
 */
async function createRows(api: Admin, rows: Rows, undo: Undo[]) {
	for (const skill of rows.skills) {
		await post(api, '/api/v1/skills/create', { ...skill, content: `${skill.name} body.` });
		undo.push({ row: skill.id, run: () => remove(api, `/api/v1/skills/id/${skill.id}/delete`) });
	}
	await post(api, '/api/v1/tools/create', { ...rows.tool, content: TOOL_SOURCE, meta: {} });
	undo.push({
		row: rows.tool.id,
		run: () => remove(api, `/api/v1/tools/id/${rows.tool.id}/delete`)
	});
	// Neither toggled active nor global: the editor lists every filter function.
	await post(api, '/api/v1/functions/create', { ...rows.filter, content: FILTER_SOURCE, meta: {} });
	undo.push({
		row: rows.filter.id,
		run: () => remove(api, `/api/v1/functions/id/${rows.filter.id}/delete`)
	});
	await createAgent(api, {
		...rows.agent,
		baseModelId: STUB_MODEL,
		meta: {
			knowledge: [rows.knowledge],
			toolIds: [rows.tool.id],
			skillIds: [rows.skills[0].id],
			filterIds: [rows.filter.id]
		}
	});
	undo.push({ row: rows.agent.id, run: () => cleanUp(api, { agents: [rows.agent.id] }) });
}

/** Undo in reverse order of creation; every step runs, and the failures are returned. */
async function undoAll(undo: Undo[]) {
	const failures: string[] = [];
	for (const step of [...undo].reverse()) {
		await step.run().catch((error: unknown) => failures.push(`${step.row}: ${String(error)}`));
	}
	return failures;
}

async function storedModel(api: Admin, id: string) {
	const path = `/api/v1/models/model?id=${encodeURIComponent(id)}`;
	return api.request.get(path, { headers: api.headers });
}

async function storedMeta(api: Admin, id: string) {
	const response = await storedModel(api, id);
	expect(response.status(), id).toBe(200);
	return (await response.json()).meta;
}

const answered = (page: Page, path: string) =>
	page.waitForResponse(
		(response) =>
			new URL(response.url()).pathname === path && response.request().method() === 'POST'
	);

async function addSkill(page: Page, skill: Row, excluded?: Row) {
	await page.getByRole('button', { name: '选择技能', exact: true }).click();
	const search = page.locator('#model-skills-selector-input');
	if (excluded) {
		await search.fill(excluded.name);
		await expect(page.getByText('没有找到技能', { exact: true })).toBeVisible();
		await expect(page.getByRole('button', { name: excluded.name, exact: true })).toHaveCount(0);
	}
	await search.fill(skill.name);
	const option = page.getByRole('button', { name: skill.name, exact: true });
	await expect(option).toBeVisible();
	await option.click();
	await expect(checked(page, skill.name)).toBeVisible();
}

/** Saves the agent editor and waits for the app's own redirect to the list. */
async function saveAgent(page: Page, api: Admin, id: string) {
	const updated = answered(page, UPDATE_PATH);
	await page.getByRole('button', { name: SAVE, exact: true }).click();
	expect((await updated).status()).toBe(200);
	await page.waitForURL('**/workspace/models');
	return storedMeta(api, id);
}

async function openAgentEditor(page: Page, rows: Rows) {
	await page.goto(`/workspace/models/edit?id=${rows.agent.id}`);
	await expect(page.getByRole('button', { name: SAVE, exact: true })).toBeVisible();
}

async function agentEditor(page: Page, api: Admin, rows: Rows) {
	const [first, second] = rows.skills;
	await openAgentEditor(page, rows);
	await expect(page.getByRole('switch', { name: '发布', exact: true })).toHaveCount(1);
	await expect(checked(page, rows.tool.name)).toBeVisible();
	await expect(checked(page, first.name)).toBeVisible();
	await expect(page.getByRole('checkbox', { name: second.name, exact: true })).toHaveCount(0);
	await expect(checked(page, rows.filter.name)).toBeVisible();
	// By its text only: its button opens a dialog that fetches the stored row, which a reference lacks.
	await expect(page.getByText(rows.knowledge.name, { exact: true })).toBeVisible();

	// Unchanged save. The whole meta is not compared: a save adds capabilities and defaults.
	const kept = await saveAgent(page, api, rows.agent.id);
	expect(kept.knowledge).toEqual([rows.knowledge]);
	expect(kept.toolIds).toEqual([rows.tool.id]);
	expect(kept.skillIds).toEqual([first.id]);
	expect(kept.filterIds).toEqual([rows.filter.id]);
	expect(kept).not.toHaveProperty('defaultFilterIds');
	expect(kept).not.toHaveProperty('actionIds');

	// Changed save: an emptied list is deleted, and the update replaces meta whole.
	await openAgentEditor(page, rows);
	await checked(page, rows.tool.name).click();
	await expect(page.getByRole('checkbox', { name: rows.tool.name, exact: true })).toHaveCount(0);
	await addSkill(page, second);
	const changed = await saveAgent(page, api, rows.agent.id);
	expect(changed).not.toHaveProperty('toolIds');
	expect(changed.skillIds).toEqual([first.id, second.id]);
	expect(changed.knowledge).toEqual([rows.knowledge]);
	expect(changed.filterIds).toEqual([rows.filter.id]);
}

async function openStubLlm(page: Page) {
	const row = page.locator(`#model-item-${STUB_MODEL}`);
	await row.getByRole('button', { name: '编辑', exact: true }).click();
	await expect(page.getByRole('button', { name: SAVE, exact: true })).toBeVisible();
}

/** The stub LLM has no row: its first save creates one. Returns once that create answered 200. */
async function llmSettings(page: Page, api: Admin, [skill, inactive]: Row[], saved: () => void) {
	const reads: string[] = [];
	const packages = skillRequests(page);
	page.on('request', (request) => {
		const { pathname, searchParams } = new URL(request.url());
		if (
			pathname === '/api/v1/skills/' ||
			(pathname === '/api/v1/skill-center/' &&
				searchParams.get('kind') === 'native' &&
				!searchParams.has('usable'))
		)
			reads.push(pathname);
	});
	await page.goto(LLM_SETTINGS);
	await openStubLlm(page);
	await expect(packagePicker(page)).toHaveCount(0);
	await expect(page.getByRole('button', { name: '访问', exact: true })).toBeVisible();
	await expect(page.getByRole('switch', { name: '发布', exact: true })).toHaveCount(0);
	await addSkill(page, skill, inactive);
	const created = answered(page, CREATE_PATH);
	await page.getByRole('button', { name: SAVE, exact: true }).click();
	const response = await created;
	expect(response.status()).toBe(200);
	saved();
	expect(response.request().postDataJSON().base_model_id).toBeNull();

	// Reopened in place once the list is back.
	await expect(page.locator(`#model-item-${STUB_MODEL}`)).toBeVisible();
	await openStubLlm(page);
	await expect(checked(page, skill.name)).toBeVisible();
	const stored = await storedMeta(api, STUB_MODEL);
	expect(stored.skillIds).toEqual([skill.id]);
	// Two opens and the existing remount during the create handler's list refresh.
	expect(reads).toEqual(Array(3).fill('/api/v1/skills/'));
	expect(packages).toEqual([]);
	// The page posts no knowledge key; the read route returns ModelMeta's default null for it.
	// The other keys are not declared in ModelMeta (models/models.py) and stay absent.
	expect(stored).toHaveProperty('knowledge', null);
	for (const key of ['toolIds', 'filterIds', 'defaultFilterIds', 'actionIds']) {
		expect(stored).not.toHaveProperty(key);
	}
}

test('agent editor bindings: the agent editor and the LLM settings store knowledge, tools, Skills and filters', async ({
	page
}) => {
	// Rows, three editor loads, two settings loads and the cleanup outlast 60 s on slow runners.
	test.setTimeout(150_000);
	const checkErrors = collectErrors(page);
	await openInChinese(page);
	const api = await admin(page);
	const rows = rowsFor(runPrefix('bindings'));
	const undo: Undo[] = [];
	let failures: string[] = [];
	try {
		const openai = await enableStubProvider(api);
		undo.push({ row: 'provider', run: () => post(api, '/openai/config/update', openai) });
		await createRows(api, rows, undo);
		await agentEditor(page, api, rows);

		expect((await storedModel(api, STUB_MODEL)).status()).toBe(404);
		// The delete route answers 401 for a missing row: accepted only until the create answered 200.
		let saved = false;
		undo.push({
			row: STUB_MODEL,
			run: () => cleanUp(api, { llms: [STUB_MODEL], deleted: saved ? [] : [STUB_MODEL] })
		});
		expect((await post(api, '/api/v1/skills/id/' + rows.skills[1].id + '/toggle')).is_active).toBe(
			false
		);
		await llmSettings(page, api, rows.skills, () => (saved = true));
	} finally {
		// The LLM row, the agent, the function, the tool, both Skills, then the provider.
		failures = await undoAll(undo);
	}
	expect(failures, 'cleanup').toEqual([]);
	checkErrors(0);
});

test('a private agent keeps unadded, inactive and later native bindings until explicit removal', async ({
	page,
	browser
}) => {
	// Real grants, two pages of native skills and repeated editor loads, plus cleanup.
	test.setTimeout(150_000);
	const check = collectErrors(page);
	await openInChinese(page);
	const api = await admin(page);
	const id = runPrefix('native');
	const member = await addMember(api, id);
	const grants = [{ principal_type: 'user', principal_id: member.id, permission: 'read' }];
	const skills: string[] = [],
		agents: string[] = [],
		llms: string[] = [];
	let provider: Awaited<ReturnType<typeof enableStubProvider>>;
	try {
		provider = await enableStubProvider(api);
		expect((await storedModel(api, STUB_MODEL)).status()).toBe(404);
		await addLlm(api, STUB_MODEL, grants);
		llms.push(STUB_MODEL);
		for (let i = 0; i < 32; i++) {
			const key = id + '-' + i;
			await post(api, '/api/v1/skills/create', {
				id: key,
				name: '核对说明 ' + i,
				content: 'Private instructions',
				access_grants: grants
			});
			skills.push(key);
		}
		await post(api, '/api/v1/skills/id/' + skills[0] + '/toggle');
		const session = await openMemberContext(browser, member);
		try {
			const author = await session.newPage();
			// Leave time for cleanup even if a picker or action never appears.
			author.setDefaultTimeout(15_000);
			const errors = collectErrors(author);
			await openInChinese(author);
			const owner = await admin(author);
			const [first, second] = await bindingPages(author, 'native');
			expect(first).toHaveLength(30);
			expect(second.length).toBeGreaterThan(0);
			const active = first.find((row) => skills.includes(row.key) && row.is_active)!;
			const inactive = [...first, ...second].find((row) => row.key === skills[0])!;
			const later = second.find((row) => skills.includes(row.key) && row.is_active)!;
			expect(inactive.is_active).toBe(false);
			const selected = [active, inactive, later];
			for (const row of selected) expect(row).toMatchObject({ added: false, enabled: false });
			const pages: string[] = [],
				unexpected: string[] = [];
			author.on('request', (r) => {
				const { pathname, searchParams } = new URL(r.url());
				if (
					pathname === centerPath &&
					searchParams.get('kind') === 'native' &&
					!searchParams.has('usable')
				)
					pages.push(searchParams.get('page')!);
				if (
					pathname.startsWith('/api/v1/skills/') ||
					(pathname.startsWith(centerPath) && r.method() !== 'GET')
				)
					unexpected.push(pathname);
			});
			await author.goto('/workspace/models/create');
			await author.getByPlaceholder('智能体名称', { exact: true }).fill(id);
			await author.locator('#model-selector-workspace-base-model-button').click();
			await author.locator('[role="option"][data-value="' + STUB_MODEL + '"]').click();
			const inactiveName = '已停用，无法运行 · ' + inactive.name;
			for (const row of selected)
				await addSkill(author, { id: row.key, name: row.is_active ? row.name : inactiveName });
			expect(pages).toEqual(expect.arrayContaining(['1', '2']));
			const created = answered(author, CREATE_PATH);
			await author.getByRole('button', { name: '保存并创建', exact: true }).click();
			const response = await created;
			expect(response.status()).toBe(200);
			agents.push(id);
			const ids = selected.map((row) => row.key);
			expect(response.request().postDataJSON().meta.skillIds).toEqual(ids);
			await author.waitForURL('**/workspace/models');
			expect((await storedMeta(owner, id)).skillIds).toEqual(ids);
			const edit = () => author.goto('/workspace/models/edit?id=' + id);
			await edit();
			for (const name of [active.name, inactiveName, later.name])
				await expect(checked(author, name)).toBeVisible();
			await checked(author, inactiveName).scrollIntoViewIfNeeded();
			await author.screenshot({
				path: evidence + '/agent-native-skills.png',
				animations: 'disabled'
			});
			// Revoke a direct grant. A saved key is still removable, never a private name.
			await post(api, '/api/v1/skills/id/' + active.key + '/access/update', { access_grants: [] });
			await disableWorkspace(author);
			await edit();
			const unknown = checked(author, '不可用 · ' + active.key);
			await expect(unknown).toBeVisible();
			await expect(checked(author, inactiveName)).toBeVisible();
			await expect(author.getByText(active.name, { exact: true })).toHaveCount(0);
			expect((await saveAgent(author, owner, id)).skillIds).toEqual(ids);
			await edit();
			await unknown.click();
			expect((await saveAgent(author, owner, id)).skillIds).toEqual(ids.slice(1));
			await edit();
			await checked(author, inactiveName).click();
			await checked(author, later.name).click();
			expect(await saveAgent(author, owner, id)).not.toHaveProperty('skillIds');
			const agent = await (await storedModel(owner, id)).json();
			expect(agent.access_grants).toEqual([]);
			expect(agent.base_model_id).toBe(STUB_MODEL);
			expect(unexpected).toEqual([]);
			const rows = (await bindingPages(author, 'native')).flat();
			expect(rows.some((row) => row.key === active.key)).toBe(false);
			for (const row of [inactive, later])
				expect(rows.find((r) => r.key === row.key)).toMatchObject({
					added: false,
					enabled: false,
					is_active: row.is_active
				});
			errors(0);
		} finally {
			await session.close();
		}
	} finally {
		try {
			await cleanUp(api, { agents, llms, skills, userId: member.id });
		} finally {
			if (provider !== undefined) await post(api, '/openai/config/update', provider);
		}
	}
	check(0);
});

// Remove only this test page's local login. A reload starts a new document
// with the member fixture's normal sign-in. No session value leaves the page.
async function retireLogin(page: Page) {
	await page.evaluate(() => {
		localStorage.removeItem('token');
		window.dispatchEvent(new Event('storage'));
	});
}

async function retireDuringSetup(page: Page, skill: Row) {
	await expect(checked(page, skill.name)).toBeVisible();
	const defaults = '/api/v1/configs/models/defaults';
	const pending = await hold(page, defaults, 'GET');
	const response = page.waitForResponse('**' + defaults);
	try {
		await page.reload();
		await pending.reached;
		await retireLogin(page);
	} finally {
		pending.release();
	}
	const answer = await response;
	expect(answer.status()).toBe(200);
	await answer.finished();
	await afterPaint(page);
	await expect(checked(page, skill.name)).toHaveCount(0);
	await expect(page.getByText(skill.id)).toHaveCount(0);
	await expect(page.getByPlaceholder('智能体名称', { exact: true })).toHaveCount(0);
	await expect(page.getByRole('button', { name: SAVE, exact: true })).toHaveCount(0);
}

const modelWrite = (request: Request) =>
	request.method() === 'POST' &&
	[CREATE_PATH, UPDATE_PATH].includes(new URL(request.url()).pathname);

async function retireBeforeSubmit(page: Page, button: string, created: () => void) {
	const writes: { path: string; ids: string[] }[] = [];
	page.on('request', (request) => {
		if (modelWrite(request))
			writes.push({
				path: new URL(request.url()).pathname,
				ids: request.postDataJSON().meta.skillIds
			});
	});
	const location = page.url();
	const submit = page.getByRole('button', { name: button, exact: true });
	await expect(submit).toBeEnabled();
	await retireLogin(page);
	// A reload or the forbidden POST is observable. Do not pass on an empty
	// request array before the submit handler or the confirmation retry ran.
	const next = page.waitForRequest(
		(r) => modelWrite(r) || (r.isNavigationRequest() && r.frame() === page.mainFrame())
	);
	await submit.click();
	const request = await next;
	if (
		modelWrite(request) &&
		new URL(request.url()).pathname === CREATE_PATH &&
		(await request.response())?.ok()
	)
		created();
	expect(writes).toEqual([]);
	expect(request.isNavigationRequest()).toBe(true);
	expect(request.url()).toBe(location);
	await expect(
		page.getByRole('button', { name: button === '保存并创建' ? button : SAVE, exact: true })
	).toBeVisible();
	expect(writes).toEqual([]);
}

for (const stage of ['initialize', 'create', 'edit', 'retry']) {
	test('retired agent editor rejects a stale ' + stage, async ({ page, browser }) => {
		const check = collectErrors(page);
		await openInChinese(page);
		const api = await admin(page);
		const id = runPrefix('retire');
		const model = id + '-base';
		const skill = { id: id + '-skill', name: '会话内绑定' };
		const member = await addMember(api, id);
		const agents: string[] = [],
			skills: string[] = [],
			llms: string[] = [];
		try {
			await publishLlm(api, model);
			llms.push(model);
			const session = await openMemberContext(browser, member);
			try {
				const author = await session.newPage();
				author.setDefaultTimeout(15_000);
				const errors = collectErrors(
					author,
					stage === 'retry' ? [{ status: 409, path: UPDATE_PATH, times: 1 }] : []
				);
				await offerLlms(author, [model]);
				await openInChinese(author);
				const owner = await admin(author);
				await createSkill(owner, skill);
				skills.push(skill.id);
				if (stage === 'create') {
					expect((await storedModel(owner, id)).status()).toBe(404);
					await author.goto('/workspace/models/create');
					await author.getByPlaceholder('智能体名称', { exact: true }).fill(id);
					await author.locator('#model-selector-workspace-base-model-button').click();
					await author.locator('[role="option"][data-value="' + model + '"]').click();
				} else {
					await createAgent(owner, {
						id,
						name: id,
						baseModelId: model,
						published: stage === 'retry',
						meta: stage === 'initialize' ? { skillIds: [skill.id] } : {}
					});
					agents.push(id);
					if (stage === 'retry') {
						const team = id + '-team';
						await createAgent(owner, {
							id: team,
							name: team,
							baseModelId: model,
							published: true,
							meta: { team: { members: [id] } }
						});
						agents.unshift(team);
					}
					await author.goto('/workspace/models/edit?id=' + id);
				}
				const original = stage === 'create' ? null : await storedModel(owner, id);
				if (stage === 'initialize') await retireDuringSetup(author, skill);
				else {
					await addSkill(author, skill);
					let action = stage === 'create' ? '保存并创建' : SAVE;
					if (stage === 'retry') {
						await author.getByRole('switch', { name: '发布', exact: true }).click();
						const first = answered(author, UPDATE_PATH);
						await author.getByRole('button', { name: SAVE, exact: true }).click();
						const refusal = await first;
						expect(refusal.status()).toBe(409);
						expect(refusal.request().postDataJSON().meta.skillIds).toEqual([skill.id]);
						action = '取消发布';
					}
					await retireBeforeSubmit(author, action, () => agents.push(id));
				}
				const stored = await storedModel(owner, id);
				if (stage === 'create') expect(stored.status()).toBe(404);
				else {
					expect(stored.status()).toBe(200);
					expect(original!.status()).toBe(200);
					expect(await stored.json()).toEqual(await original!.json());
				}
				errors();
			} finally {
				await session.close();
			}
		} finally {
			await cleanUp(api, { agents, skills, llms, userId: member.id });
		}
		check(0);
	});
}

test('package bindings survive a rename, partial listing and workspace off independently of native IDs', async ({
	page,
	browser
}) => {
	// Two real pages of ZIPs, repeated editor loads, and cleanup of every package.
	test.setTimeout(180_000);
	const check = collectErrors(page);
	await openInChinese(page);
	const api = await admin(page);
	const id = runPrefix('pack');
	const model = id + '-base';
	const member = await addMember(api, id);
	const shared = id + '-shared';
	const disabled = id + '-disabled';
	const skill = { id: shared, name: '同名说明' };
	const undo: Undo[] = [{ row: member.id, run: () => cleanUp(api, { userId: member.id }) }];
	const path = (key: string) => SKILLS_PATH + '/' + key;
	async function upload(owner: Admin, key: string) {
		await uploadRaw(owner, await archive(key, '测试绑定'));
		undo.push({ row: key, run: () => remove(api, path(key)) });
	}
	try {
		await publishLlm(api, model);
		undo.push({ row: model, run: () => cleanUp(api, { llms: [model] }) });
		const group = await addGroup(api, id);
		undo.push({ row: group, run: () => cleanUp(api, { groups: [group] }) });
		const grant = { principal_type: 'group', principal_id: group, permission: 'read' };
		await upload(api, shared);
		await post(api, path(shared) + '/display-name', { display_name: '月报脚本' });
		await post(api, path(shared) + '/access', {
			access_grants: [{ principal_type: 'user', principal_id: member.id, permission: 'read' }]
		});
		const context = await openMemberContext(browser, member);
		try {
			const author = await context.newPage();
			author.setDefaultTimeout(15_000);
			const errors = collectErrors(author);
			await offerLlms(author, [model]);
			await openInChinese(author);
			const owner = await admin(author);
			await createSkill(owner, skill);
			undo.push({ row: shared, run: () => cleanUp(api, { skills: [shared] }) });
			await upload(owner, disabled);
			await post(owner, path(disabled) + '/toggle', { enabled: false });
			for (let i = 0; i < 31; i++) await upload(owner, id + '-' + i);
			const [first, second] = await bindingPages(author, 'uploaded');
			expect(first).toHaveLength(30);
			const later = second.find((row) => row.owned && row.key !== disabled)!;
			expect(later).toMatchObject({ owned: true, enabled: true });
			const before = [...first, ...second];
			expect(before.find((row) => row.key === shared)).toMatchObject({
				owned: false,
				added: false,
				enabled: false
			});
			expect(before.find((row) => row.key === disabled)).toMatchObject({
				owned: true,
				disabled: true,
				enabled: false
			});
			const calls = skillRequests(author);
			const pages: string[] = [];
			author.on('request', (r) => {
				const url = new URL(r.url());
				if (url.pathname.startsWith(centerPath) && r.method() !== 'GET') calls.push(url.pathname);
				if (url.pathname === centerPath && url.searchParams.get('kind') === 'uploaded')
					pages.push(url.searchParams.get('page')!);
			});
			await author.goto('/workspace/models/create');
			await author.getByPlaceholder('智能体名称', { exact: true }).fill(id);
			await author.locator('#model-selector-workspace-base-model-button').click();
			await author.locator('[role="option"][data-value="' + model + '"]').click();
			await addSkill(author, skill);
			await pickPackage(author, shared, '未添加', '月报脚本');
			await pickPackage(author, later.key, '可用');
			expect(pages).toEqual(expect.arrayContaining(['1', '2']));
			const create = answered(author, CREATE_PATH);
			await author.getByRole('button', { name: '保存并创建', exact: true }).click();
			const response = await create;
			expect(response.status()).toBe(200);
			undo.push({ row: id, run: () => cleanUp(api, { agents: [id] }) });
			const initial = [shared, later.key];
			expect(response.request().postDataJSON().meta).toMatchObject({
				skillIds: [shared],
				ocuSkills: initial
			});
			await author.waitForURL('**/workspace/models');
			expect((await storedMeta(owner, id)).ocuSkills).toEqual(initial);
			const edit = () => author.goto('/workspace/models/edit?id=' + id);
			await post(api, path(shared) + '/display-name', { display_name: '季度脚本' });
			await edit();
			const renamed = checked(author, '未添加 · 季度脚本 · ' + shared);
			await expect(renamed).toBeVisible();
			await expect(checked(author, '可用 · ' + later.key)).toBeVisible();
			await expect(checked(author, skill.name)).toBeVisible();
			await pickPackage(author, disabled, '个人已关闭');
			await renamed.scrollIntoViewIfNeeded();
			await author.screenshot({
				path: evidence + '/agent-package-bindings.png',
				animations: 'disabled'
			});
			const expected = { skillIds: [shared], ocuSkills: [...initial, disabled] };
			expect(await saveAgent(author, owner, id)).toMatchObject(expected);
			const stored = await (await storedModel(owner, id)).json();
			await post(owner, UPDATE_PATH, {
				...stored,
				access_grants: [grant],
				meta: {
					...stored.meta,
					ocuSkills: [shared, null, later.key, disabled, shared, '', 3],
					note: 'preserved'
				}
			});
			await author.route(
				(url) =>
					url.pathname === centerPath &&
					url.searchParams.get('kind') === 'uploaded' &&
					url.searchParams.get('page') === '2',
				(route) => route.fulfill({ json: { items: [], total: before.length } }),
				{ times: 1 }
			);
			await edit();
			await expect(author.getByRole('alert').filter({ hasText: '无法加载脚本包' })).toBeVisible();
			await expect(checked(author, shared)).toBeVisible();
			expect(await saveAgent(author, owner, id)).toMatchObject({ ...expected, note: 'preserved' });
			await edit();
			await renamed.click();
			await checked(author, '个人已关闭 · ' + disabled).click();
			await checked(author, '可用 · ' + later.key).click();
			const cleared = await saveAgent(author, owner, id);
			expect(cleared).not.toHaveProperty('ocuSkills');
			expect(cleared.skillIds).toEqual([shared]);
			await edit();
			await pickPackage(author, shared, '未添加', '季度脚本');
			expect((await saveAgent(author, owner, id)).ocuSkills).toEqual([shared]);
			expect(calls.length).toBeGreaterThan(0);
			expect(calls.every((call) => call === 'GET ' + centerPath)).toBe(true);
			calls.length = 0;
			await disableWorkspace(author);
			await edit();
			await expect(checked(author, skill.name)).toBeVisible();
			await expect(packagePicker(author)).toHaveCount(0);
			await expect(author.getByText('脚本包', { exact: true })).toHaveCount(0);
			await author.getByPlaceholder('智能体名称', { exact: true }).fill(id + ' updated');
			expect(await saveAgent(author, owner, id)).toMatchObject({
				skillIds: [shared],
				ocuSkills: [shared]
			});
			expect(calls).toEqual([]);
			const agent = await (await storedModel(owner, id)).json();
			expect(agent).toMatchObject({
				access_grants: [grant],
				meta: { note: 'preserved' },
				base_model_id: model,
				name: id + ' updated'
			});
			const choices = (rows: BindingRows['uploaded'][]) =>
				Object.fromEntries(
					rows.map(({ key, enabled, added, disabled }) => [key, { enabled, added, disabled }])
				);
			expect(choices((await bindingPages(author, 'uploaded')).flat())).toEqual(choices(before));
			errors(0);
		} finally {
			await context.close();
		}
	} finally {
		expect(await undoAll(undo), 'cleanup').toEqual([]);
	}
	check(0);
});

test('unavailable package keys survive a private save and block publication until removed', async ({
	page,
	browser
}) => {
	// The real writes, refusal, editor reloads and cleanup can outlast the per-case limit.
	test.setTimeout(120_000);
	await withLostPackages(page, browser, async (author, owner, id, keys) => {
		const [removed, revoked, available] = keys;
		const calls = skillRequests(author);
		const edit = () => author.goto('/workspace/models/edit?id=' + id);
		const absent = (key: string) => checked(author, '不可用 · ' + key);
		await edit();
		await checkLostPackages(author, keys);
		await author.getByPlaceholder('智能体名称', { exact: true }).fill(id + ' changed');
		expect(await saveAgent(author, owner, id)).toMatchObject({ ocuSkills: keys, note: 'retained' });
		await edit();
		await expect(absent(revoked)).toBeVisible();
		const before = await (await storedModel(owner, id)).json();
		await author.getByRole('switch', { name: '发布', exact: true }).click();
		const blocked = answered(author, UPDATE_PATH);
		await author.getByRole('button', { name: SAVE, exact: true }).click();
		await checkPackageRefusal(author, await blocked, id, keys);
		expect(await (await storedModel(owner, id)).json()).toEqual(before);
		await author.locator('[data-cy=publish-blocked-close]').click();
		await author.getByRole('switch', { name: '发布', exact: true }).click();
		await absent(removed).click();
		expect((await saveAgent(author, owner, id)).ocuSkills).toEqual([revoked, available]);
		await edit();
		await absent(revoked).click();
		expect((await saveAgent(author, owner, id)).ocuSkills).toEqual([available]);
		// Strings and objects in old metadata are not lists of package names.
		for (const ocuSkills of [available, { [available]: true }]) {
			await post(owner, UPDATE_PATH, { ...before, meta: { ...before.meta, ocuSkills } });
			await edit();
			await expect(packagePicker(author)).toBeVisible();
			await expect(checked(author, '可用 · ' + available)).toHaveCount(0);
			expect(await saveAgent(author, owner, id)).not.toHaveProperty('ocuSkills');
		}
		expect(calls.length).toBeGreaterThan(0);
		expect(calls.every((call) => call === 'GET ' + centerPath)).toBe(true);
	});
});
