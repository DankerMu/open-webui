import { expect, type Page } from '@playwright/test';
import { admin, post, test, type Admin } from './ocu-auth';
import { cleanUp, collectErrors, createAgent, runPrefix } from './agent-fixtures';
import { STUB_MODEL, enableStubProvider, openInChinese } from './ocu-skill-fixtures';

// Characterisation of the bindings block of ModelEditor.svelte (openspec/changes/webui-agent-center,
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
		// A reference in meta, not a stored knowledge base: creating one calls the embedding function,
		// which the harness points at an outside address without a timeout. The editor shows and stores
		// the reference without fetching the row (ModelEditor.svelte toModelKnowledgeReference).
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

const checked = (page: Page, name: string) =>
	page.getByRole('checkbox', { name, exact: true, checked: true });

const answered = (page: Page, path: string) =>
	page.waitForResponse(
		(response) =>
			new URL(response.url()).pathname === path && response.request().method() === 'POST'
	);

async function addSkill(page: Page, skill: Row) {
	await page.getByRole('button', { name: '选择技能', exact: true }).click();
	await page.locator('#model-skills-selector-input').fill(skill.name);
	await page.getByRole('button', { name: skill.name, exact: true }).click();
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
async function llmSettings(page: Page, api: Admin, skill: Row, saved: () => void) {
	await page.goto(LLM_SETTINGS);
	await openStubLlm(page);
	await expect(page.getByRole('button', { name: '访问', exact: true })).toBeVisible();
	await expect(page.getByRole('switch', { name: '发布', exact: true })).toHaveCount(0);
	await addSkill(page, skill);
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
		await llmSettings(page, api, rows.skills[0], () => (saved = true));
	} finally {
		// The LLM row, the agent, the function, the tool, both Skills, then the provider.
		failures = await undoAll(undo);
	}
	expect(failures, 'cleanup').toEqual([]);
	checkErrors(0);
});
