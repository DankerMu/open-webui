import { expect, type Page } from '@playwright/test';
import { admin, openAuthenticatedPage, post, test, type Admin } from './ocu-auth';
import { evidence } from './ocu-fixtures';
import { STUB_MODEL, collectErrors, enableStubProvider, openInChinese } from './ocu-skill-fixtures';

// Kinds and badge texts: openspec/changes/webui-agent-platform-foundation/specs/webui-selector-kinds/spec.md.
const AGENT = { id: 'e2e-selector-agent', name: 'Selector Kinds Agent' };
const TEAM = { id: 'e2e-selector-team', name: 'Selector Kinds Team' };
const CREATE_PATH = '/api/v1/models/create';
// zh-CN "Selected model: {{modelName}}" (src/lib/i18n/locales/zh-CN/translation.json).
const selectedLabel = (name: string) => `已选择：${name}`;

const option = (page: Page, id: string) => page.locator(`[role="option"][data-value="${id}"]`);
const badge = '[data-cy="model-kind-badge"]';

/** A missing model answers 401 (routers/models.py delete_model_by_id), so a rerun pre-clean passes. */
async function deleteModel(api: Admin, id: string) {
	const response = await api.request.post('/api/v1/models/model/delete', {
		headers: api.headers,
		data: { id }
	});
	expect([200, 401], id).toContain(response.status());
}

test('selector kinds: agents and teams carry a badge, LLMs and the base-model picker none', async ({
	page
}) => {
	// Admin set-up, two page loads and the restore outlast 60 s on slow runners.
	test.setTimeout(120_000);
	const checkErrors = collectErrors(page, CREATE_PATH);
	await openInChinese(page);
	const api = await admin(page);
	const openai = await enableStubProvider(api);
	let restore: PromiseSettledResult<unknown>[] = [];
	try {
		await deleteModel(api, TEAM.id);
		await deleteModel(api, AGENT.id);
		await post(api, CREATE_PATH, {
			id: AGENT.id,
			base_model_id: STUB_MODEL,
			name: AGENT.name,
			meta: {},
			params: {}
		});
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

		await option(page, AGENT.id).click();
		await expect(trigger).toHaveAttribute('aria-label', selectedLabel(AGENT.name));
		await trigger.click();
		await expect(option(page, AGENT.id)).toHaveAttribute('aria-selected', 'true');
		await expect(option(page, STUB_MODEL)).toHaveAttribute('aria-selected', 'false');
		await page.keyboard.press('Escape');

		await page.goto(`/workspace/models/edit?id=${TEAM.id}`);
		const baseTrigger = page.locator('#model-selector-workspace-base-model-button');
		await expect(baseTrigger).toHaveAttribute('aria-label', selectedLabel(AGENT.name));
		await baseTrigger.click();
		await expect(option(page, AGENT.id)).toBeVisible();
		await expect(option(page, STUB_MODEL)).toBeVisible();
		await expect(page.locator(`[role="listbox"] ${badge}`)).toHaveCount(0);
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
			deleteModel(api, AGENT.id),
			post(api, '/openai/config/update', openai)
		]);
	}
	const failed = restore.find((result) => result.status === 'rejected');
	if (failed) throw failed.reason;
	checkErrors(0);
});
