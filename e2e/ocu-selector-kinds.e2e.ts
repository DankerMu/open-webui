import { expect, type Page } from '@playwright/test';
import { admin, openAuthenticatedPage, post, test, type Admin } from './ocu-auth';
import { evidence } from './ocu-fixtures';
import { STUB_MODEL, collectErrors, enableStubProvider, openInChinese } from './ocu-skill-fixtures';

// Kinds and badge texts: openspec/changes/webui-agent-platform-foundation/specs/webui-selector-kinds/spec.md.
const AGENT = { id: 'e2e-selector-agent', name: 'Selector Kinds Agent' };
// The search term "Quokka" names the second agent and the team, never the first agent or the LLM.
const HELPER = { id: 'e2e-quokka-agent', name: 'Quokka Agent' };
const TEAM = { id: 'e2e-selector-team', name: 'Quokka Team' };
const SEARCH = 'Quokka';
// DEFAULT_ARENA_MODEL in backend/open_webui/config.py; arena models are on by default.
const ARENA_MODEL = 'arena-model';
const CREATE_PATH = '/api/v1/models/create';
// zh-CN "Selected model: {{modelName}}" (src/lib/i18n/locales/zh-CN/translation.json).
const selectedLabel = (name: string) => `已选择：${name}`;

const option = (page: Page, id: string) => page.locator(`[role="option"][data-value="${id}"]`);
const badge = '[data-cy="model-kind-badge"]';
const listed = (page: Page) => page.locator('[role="listbox"] [role="option"]');
// The filter row sits beside the search input; its menu is portaled to the body.
const filterTrigger = (page: Page) =>
	page.locator('div:has(> #model-search-input) button[aria-expanded]');
const filterMenu = (page: Page) => page.locator('.model-selector-child-menu > button');

async function chooseFilter(page: Page, label: string) {
	await filterTrigger(page).click();
	await filterMenu(page).filter({ hasText: label }).click();
	await expect(filterTrigger(page)).toContainText(label);
}

/**
 * The kind options come from the whole list (spec "Options stay while a kind is active"):
 * an active kind or search term leaves them unchanged. The trigger toggles the menu shut,
 * so the active kind and the listed entries stay as they were.
 */
async function expectKindOptionsKept(page: Page, kind: string, count: number) {
	await filterTrigger(page).click();
	await expect
		.poll(async () =>
			(await filterMenu(page).allTextContents()).map((text) => text.trim()).slice(0, 3)
		)
		.toEqual(['大模型', '智能体', '团队']);
	await filterTrigger(page).click();
	await expect(filterMenu(page)).toHaveCount(0);
	await expect(filterTrigger(page)).toContainText(kind);
	await expect(listed(page)).toHaveCount(count);
}

async function listedValues(page: Page): Promise<string[]> {
	return listed(page).evaluateAll((nodes) =>
		nodes.map((node) => node.getAttribute('data-value') ?? '')
	);
}

/** A missing model answers 401 (routers/models.py delete_model_by_id), so a rerun pre-clean passes. */
async function deleteModel(api: Admin, id: string) {
	const response = await api.request.post('/api/v1/models/model/delete', {
		headers: api.headers,
		data: { id }
	});
	expect([200, 401], id).toContain(response.status());
}

test('selector kinds: badges and the kind filter in the chat selector, neither in the base-model picker', async ({
	page
}) => {
	// Admin set-up, two page loads, the filter walk and the restore outlast 60 s on slow runners.
	test.setTimeout(150_000);
	const checkErrors = collectErrors(page, CREATE_PATH);
	await openInChinese(page);
	const api = await admin(page);
	const openai = await enableStubProvider(api);
	let restore: PromiseSettledResult<unknown>[] = [];
	try {
		await deleteModel(api, TEAM.id);
		await deleteModel(api, HELPER.id);
		await deleteModel(api, AGENT.id);
		for (const agent of [AGENT, HELPER]) {
			await post(api, CREATE_PATH, {
				id: agent.id,
				base_model_id: STUB_MODEL,
				name: agent.name,
				meta: {},
				params: {}
			});
		}
		// The team is based on the agent, so the team's base-model picker lists a preset entry.
		await post(api, CREATE_PATH, {
			id: TEAM.id,
			base_model_id: AGENT.id,
			name: TEAM.name,
			meta: { team: { members: [AGENT.id] } },
			params: {}
		});

		// A fresh load picks up the provider and both models; the locale stays Chinese.
		await openAuthenticatedPage(page, `/?models=${STUB_MODEL}`);
		const trigger = page.locator('#model-selector-model-button');
		await trigger.click();
		await expect(option(page, AGENT.id).locator(badge)).toHaveText('智能体');
		await expect(option(page, TEAM.id).locator(badge)).toHaveText('团队');
		await expect(option(page, STUB_MODEL)).toBeVisible();
		await expect(option(page, STUB_MODEL).locator(badge)).toHaveCount(0);
		await page.screenshot({
			path: `${evidence}/ocu-selector-kinds.png`,
			fullPage: true,
			animations: 'disabled'
		});

		// Kind options lead the filter row; the connection option follows them.
		await filterTrigger(page).click();
		await expect(filterMenu(page).nth(3)).toBeVisible();
		const labels = (await filterMenu(page).allTextContents()).map((text) => text.trim());
		expect(labels.slice(0, 3)).toEqual(['大模型', '智能体', '团队']);
		expect(labels).toContain('外部');
		await page.screenshot({
			path: `${evidence}/ocu-selector-kinds-filter.png`,
			fullPage: true,
			animations: 'disabled'
		});
		// Escape would close the whole selector; the trigger toggles only the filter menu.
		await filterTrigger(page).click();
		await expect(filterMenu(page)).toHaveCount(0);

		// The harness's LLMs are the stub model and the default arena model, an LLM by spec.
		await chooseFilter(page, '大模型');
		await expect(listed(page)).toHaveCount(2);
		expect(await listedValues(page)).toEqual([STUB_MODEL, ARENA_MODEL]);

		await chooseFilter(page, '智能体');
		await expect(listed(page)).toHaveCount(2);
		const agents = await listedValues(page);
		expect([...agents].sort()).toEqual([AGENT.id, HELPER.id].sort());
		await expectKindOptionsKept(page, '智能体', 2);

		// The term also names the team, which the kind filter keeps out.
		await page.locator('#model-search-input').fill(SEARCH);
		await expect(listed(page)).toHaveCount(1);
		expect(await listedValues(page)).toEqual([HELPER.id]);
		await expectKindOptionsKept(page, '智能体', 1);
		await page.locator('#model-search-input').fill('');
		await expect(listed(page)).toHaveCount(2);

		// "All" is the trigger's clear button; it brings back every kind.
		await filterTrigger(page).locator('button').click();
		await expect(filterTrigger(page)).toHaveText('全部');
		for (const id of [STUB_MODEL, ARENA_MODEL, AGENT.id, HELPER.id, TEAM.id]) {
			await expect(option(page, id)).toBeVisible();
		}

		// The chat's model becomes the second agent, so under 智能体 it is not the first entry.
		await chooseFilter(page, '智能体');
		const second = agents[1] as string;
		const secondName = second === AGENT.id ? AGENT.name : HELPER.name;
		await option(page, second).click();
		await expect(trigger).toHaveAttribute('aria-label', selectedLabel(secondName));
		await trigger.click();
		await expect(option(page, second)).toHaveAttribute('aria-selected', 'true');
		await expect(option(page, second)).toHaveAttribute('data-arrow-selected', 'true');

		// 大模型 does not list the chat's model: the highlight moves to the first listed entry.
		await chooseFilter(page, '大模型');
		await expect(option(page, STUB_MODEL)).toHaveAttribute('data-arrow-selected', 'true');
		await expect(option(page, STUB_MODEL)).toHaveAttribute('aria-selected', 'false');
		// 智能体 lists it second: the highlight leaves the first entry for the chat's model.
		await chooseFilter(page, '智能体');
		await expect(option(page, second)).toHaveAttribute('data-arrow-selected', 'true');
		await expect(option(page, agents[0] as string)).toHaveAttribute('data-arrow-selected', 'false');
		await page.keyboard.press('Escape');

		await page.goto(`/workspace/models/edit?id=${TEAM.id}`);
		const baseTrigger = page.locator('#model-selector-workspace-base-model-button');
		await expect(baseTrigger).toHaveAttribute('aria-label', selectedLabel(AGENT.name));
		await baseTrigger.click();
		await expect(option(page, AGENT.id)).toBeVisible();
		await expect(option(page, STUB_MODEL)).toBeVisible();
		await expect(page.locator(`[role="listbox"] ${badge}`)).toHaveCount(0);
		// The picker's filter row keeps its connection option and offers no kind option.
		await filterTrigger(page).click();
		await expect(filterMenu(page).filter({ hasText: '外部' })).toBeVisible();
		for (const label of ['大模型', '智能体', '团队']) {
			await expect(filterMenu(page).filter({ hasText: label })).toHaveCount(0);
		}
		await page.screenshot({
			path: `${evidence}/ocu-selector-kinds-base-model.png`,
			fullPage: true,
			animations: 'disabled'
		});
		await page.keyboard.press('Escape');
	} finally {
		// Restore everything even when one step fails; a failure of the case itself still wins.
		restore = await Promise.allSettled([
			deleteModel(api, TEAM.id),
			deleteModel(api, HELPER.id),
			deleteModel(api, AGENT.id),
			post(api, '/openai/config/update', openai)
		]);
	}
	const failed = restore.find((result) => result.status === 'rejected');
	if (failed) throw failed.reason;
	checkErrors(0);
});
