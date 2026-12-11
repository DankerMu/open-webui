import { expect, type Page } from '@playwright/test';
import * as fs from 'node:fs';
import { admin, openAuthenticatedPage, test } from './ocu-auth';
import {
	cleanUp,
	collectErrors,
	createAgent,
	expectListed,
	publishLlm,
	runPrefix
} from './agent-fixtures';

// Agent center, characterised as it stands (openspec/changes/webui-agent-center, task 14.2).
// The seeded admin finds two fixture agents by the run prefix on /workspace/models, opens each
// for editing through the row menu and deletes one through the confirmation dialog, in zh-CN.
process.env.SEED_EMAIL ??= 'admin@harness.local';
process.env.SEED_PASSWORD ??= 'harness-admin-pw';
const BASE_URL = process.env.BASE_URL ?? 'http://localhost:5173';
const evidence = '.run/ui-evidence';
fs.mkdirSync(evidence, { recursive: true });

const row = (page: Page, id: string) => page.locator(`[id="model-item-${id}"]`);

// The trigger is the row's first button and has no accessible name; the menu renders apart.
async function chooseFromMenu(page: Page, id: string, item: '编辑' | '删除') {
	await row(page, id).locator('button').first().click();
	await page.getByRole('menu').getByRole('button', { name: item, exact: true }).click();
}

test('agent center: two agents found by the run prefix, each opened for editing, one deleted', async ({
	page
}) => {
	// The edit route compiles cold in a CI shard.
	test.setTimeout(120_000);
	const check = collectErrors(page);
	await openAuthenticatedPage(page);
	await page.evaluate(() => localStorage.setItem('locale', 'zh-CN'));
	await page.reload();
	await expect(page.locator('#chat-input')).toBeVisible();
	const api = await admin(page);
	const prefix = runPrefix('agent-center');
	// The baseline stack serves no model: the LLM row exists only to be made public.
	const llm = `${prefix}-llm`;
	const draft = { id: `${prefix}-draft`, name: `${prefix} draft`, baseModelId: llm };
	const published = { id: `${prefix}-public`, name: `${prefix} public`, baseModelId: llm };
	// Only rows that exist are cleaned up: a missing one answers 401, accepted for `deleted` only.
	const rows = { agents: [] as string[], llms: [] as string[], deleted: [draft.id] };
	try {
		await publishLlm(api, llm);
		rows.llms.push(llm);
		await createAgent(api, draft);
		rows.agents.push(draft.id);
		await createAgent(api, { ...published, published: true });
		rows.agents.push(published.id);

		await page.goto('/workspace/models');
		await expectListed(page, prefix, [draft.id, published.id]);
		await page.screenshot({ path: `${evidence}/agent-center.png` });
		// On a fresh database the two agents can be the only rows: the full name shows the search narrows.
		await expectListed(page, published.name, [published.id]);

		for (const agent of [published, draft]) {
			await chooseFromMenu(page, agent.id, '编辑');
			// The edit page sends a missing or unwritable row back to the list: the name proves it opened.
			await expect(page).toHaveURL(
				`${BASE_URL}/workspace/models/edit?id=${encodeURIComponent(agent.id)}`
			);
			await expect(page.getByPlaceholder('模型名称')).toHaveValue(agent.name);
			await page.goto('/workspace/models');
			await expectListed(page, prefix, [draft.id, published.id]);
		}

		await chooseFromMenu(page, draft.id, '删除');
		const dialog = page.getByRole('dialog', { name: '确认要继续吗？' });
		await dialog.getByRole('button', { name: '确认', exact: true }).click();
		await expect(dialog).toBeHidden();
		await expect(row(page, draft.id)).toHaveCount(0);
		const gone = await api.request.get(`/api/v1/models/model?id=${draft.id}`, {
			headers: api.headers
		});
		expect(gone.status(), 'the deleted agent').toBe(404);
		await expect(page.locator('[id^="model-item-"]')).toHaveCount(1);
		await expect(row(page, published.id)).toBeVisible();
	} finally {
		await cleanUp(api, rows);
	}
	check(0);
});
