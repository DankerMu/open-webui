import { expect, type Locator, type Page } from '@playwright/test';
import { admin, post, test, type Admin } from './ocu-auth';
import { cleanUp, collectErrors, runPrefix } from './agent-fixtures';
import { evidence } from './ocu-fixtures';
import { STUB_MODEL, enableStubProvider, openInChinese } from './ocu-skill-fixtures';

// The agent editor speaks of 智能体 and 大模型; the LLM settings editor keeps 模型
// (openspec/changes/archive/2026-12-18-webui-agent-center, task 28.1).
const CREATE = '保存并创建';
const UPDATE = '保存并更新';
const CREATE_PATH = '/api/v1/models/create';
const LLM_SETTINGS = '/?settings=admin%3Amodels';
const AGENT_HINT = '要在此处选择默认过滤器，请先为此智能体启用可切换的过滤器。';
const LLM_HINT = '要在此处选择默认过滤器，请先为此模型启用可切换的过滤器。';
// The backend marks a filter toggleable when its Filter instance has a truthy `toggle`.
const FILTER_SOURCE = `class Filter:
    toggle = True

    def inlet(self, body: dict) -> dict:
        return body
`;

/** Lines holding 模型 once 大模型 is removed. */
const stray = (lines: string[]) =>
	lines.filter((line) => line.replaceAll('大模型', '').includes('模型'));

const toast = (page: Page, text: string) => page.locator('[data-sonner-toast]', { hasText: text });

/** The editor's form on the create and the edit page: the one holding the submit button. */
const editorForm = (page: Page, submit: string) =>
	page.locator('form').filter({ has: page.getByRole('button', { name: submit, exact: true }) });

/** A global toggleable filter, not activated: it shows the default-filter hint and runs nowhere. */
async function addToggleableFilter(api: Admin, filter: { id: string; name: string }) {
	await post(api, '/api/v1/functions/create', { ...filter, content: FILTER_SOURCE, meta: {} });
	expect((await post(api, `/api/v1/functions/id/${filter.id}/toggle/global`)).is_global).toBe(true);
	const stored = await api.request.get(`/api/v1/functions/id/${filter.id}`, {
		headers: api.headers
	});
	expect(stored.status(), filter.id).toBe(200);
	const row = await stored.json();
	expect(row.meta.toggle, 'toggle').toBe(true);
	expect(row.is_active, 'active').toBe(false);
}

async function pickStubLlm(page: Page) {
	await page.locator('#model-selector-workspace-base-model-button').click();
	// The search field is portalled outside the form.
	await expect(page.getByPlaceholder('搜索大模型', { exact: true })).toBeVisible();
	await page.locator(`[role="option"][data-value="${STUB_MODEL}"]`).click();
}

/** Texts and placeholders of the create page, the selector closed, then the no-LLM toast. */
async function createPageTexts(page: Page, name: string) {
	await page.goto('/workspace/models/create');
	const form = editorForm(page, CREATE);
	await expect(form.getByPlaceholder('智能体名称', { exact: true })).toBeVisible();
	await expect(form.getByPlaceholder('智能体 ID', { exact: true })).toBeVisible();
	await expect(form.getByText('大模型', { exact: true })).toBeVisible();
	await expect(form.getByText('选择一个大模型', { exact: true })).toBeVisible();
	await expect(form.getByText(AGENT_HINT, { exact: true })).toBeVisible();

	const placeholders = await form
		.locator('[placeholder]')
		.evaluateAll((nodes) => nodes.map((node) => node.getAttribute('placeholder') ?? ''));
	expect(stray([...(await form.innerText()).split('\n'), ...placeholders]), 'scan').toEqual([]);
	expect(placeholders).toContain('添加一段简短描述，说明此智能体能做什么');
	expect(placeholders.some((text) => text.startsWith('请在此填写智能体的系统提示词'))).toBe(true);
	// The editor scrolls inside its own container, so a full-page shot would stop above the hint.
	await form.getByText(AGENT_HINT, { exact: true }).scrollIntoViewIfNeeded();
	await page.screenshot({ path: `${evidence}/agent-editor-wording.png` });

	await form.getByPlaceholder('智能体名称', { exact: true }).fill(name);
	await page.getByRole('button', { name: CREATE, exact: true }).click();
	await expectToast(toast(page, '大模型为必填项。'));
}

async function expectToast(shown: Locator) {
	await expect(shown).toBeVisible();
	expect(stray([await shown.innerText()]), 'toast').toEqual([]);
}

/** Saves the create form with the stub LLM; returns once the create answered 200. */
async function createAgent(page: Page, created: () => void) {
	await pickStubLlm(page);
	const answered = page.waitForResponse(
		(response) => new URL(response.url()).pathname === CREATE_PATH
	);
	await page.getByRole('button', { name: CREATE, exact: true }).click();
	expect((await answered).status()).toBe(200);
	created();
	await expectToast(toast(page, '智能体创建成功！'));
	await page.waitForURL('**/workspace/models');
}

/** The same derived id again: the page refuses before any call. */
async function duplicateId(page: Page, name: string, id: string) {
	const calls: string[] = [];
	page.on('request', (request) => {
		if (new URL(request.url()).pathname === CREATE_PATH) calls.push(request.url());
	});
	await page.goto('/workspace/models/create');
	await editorForm(page, CREATE).getByPlaceholder('智能体名称', { exact: true }).fill(name);
	await pickStubLlm(page);
	await page.getByRole('button', { name: CREATE, exact: true }).click();
	await expectToast(toast(page, `错误：ID 为“${id}”的智能体已存在。请选择其他 ID。`));
	expect(calls, 'create calls').toEqual([]);
}

async function editSave(page: Page, name: string, id: string) {
	await page.goto(`/workspace/models/edit?id=${encodeURIComponent(id)}`);
	await expect(page.getByPlaceholder('智能体名称', { exact: true })).toHaveValue(name);
	await page.getByRole('button', { name: UPDATE, exact: true }).click();
	await expectToast(toast(page, '智能体更新成功'));
	await page.waitForURL('**/workspace/models');
}

/** Opened, never saved: the stub LLM's row must not exist afterwards. */
async function llmSettings(page: Page, api: Admin) {
	await page.goto(LLM_SETTINGS);
	await page
		.locator(`#model-item-${STUB_MODEL}`)
		.getByRole('button', { name: '编辑', exact: true })
		.click();
	await expect(page.getByRole('button', { name: UPDATE, exact: true })).toBeVisible();
	await expect(page.getByPlaceholder('模型名称', { exact: true })).toBeVisible();
	await expect(page.getByPlaceholder('模型 ID', { exact: true })).toBeVisible();
	await expect(page.getByRole('button', { name: '访问', exact: true })).toBeVisible();
	await expect(page.getByRole('switch', { name: '发布', exact: true })).toHaveCount(0);
	await expect(page.getByText(LLM_HINT, { exact: true })).toBeVisible();
	const row = await api.request.get(`/api/v1/models/model?id=${STUB_MODEL}`, {
		headers: api.headers
	});
	expect(row.status(), 'stub LLM row').toBe(404);
}

test('agent editor wording: 智能体 and 大模型 in the agent editor, 模型 on the LLM settings page', async ({
	page
}) => {
	// Two create loads, an edit, the settings page and the cleanup outlast 60 s on slow runners.
	test.setTimeout(150_000);
	const checkErrors = collectErrors(page);
	await openInChinese(page);
	const api = await admin(page);
	const prefix = runPrefix('wording');
	const filter = { id: `${prefix.replaceAll('-', '_')}_filter`, name: `${prefix} filter` };
	// The name is ASCII already, so the editor derives the same id from it.
	const agent = { id: prefix, name: prefix };
	const undo: { row: string; run: () => Promise<unknown> }[] = [];
	const failures: string[] = [];
	try {
		const openai = await enableStubProvider(api);
		undo.push({ row: 'provider', run: () => post(api, '/openai/config/update', openai) });
		undo.push({
			row: filter.id,
			run: async () => {
				const path = `/api/v1/functions/id/${filter.id}/delete`;
				const response = await api.request.delete(path, { headers: api.headers });
				expect(response.status(), path).toBe(200);
			}
		});
		await addToggleableFilter(api, filter);

		await createPageTexts(page, agent.name);
		// The delete answers 401 for a missing row: accepted only until the create answered 200.
		let created = false;
		undo.push({
			row: agent.id,
			run: () => cleanUp(api, { agents: [agent.id], deleted: created ? [] : [agent.id] })
		});
		await createAgent(page, () => (created = true));
		await duplicateId(page, agent.name, agent.id);
		await editSave(page, agent.name, agent.id);
		await llmSettings(page, api);
	} finally {
		// The agent, the filter, then the provider; every step runs.
		for (const step of [...undo].reverse()) {
			await step.run().catch((error: unknown) => failures.push(`${step.row}: ${String(error)}`));
		}
	}
	expect(failures, 'cleanup').toEqual([]);
	checkErrors(0);
});
