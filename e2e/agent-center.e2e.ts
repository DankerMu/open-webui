import { expect, type Page } from '@playwright/test';
import * as fs from 'node:fs';
import { admin, openAuthenticatedPage, test } from './ocu-auth';
import {
	addMember,
	cleanUp,
	collectErrors,
	createAgent,
	expectListed,
	openMemberContext,
	publishLlm,
	runPrefix
} from './agent-fixtures';

// Agent center, characterised as it stands (openspec/changes/webui-agent-center, task 14.2).
// The seeded admin finds two fixture agents by the run prefix on /workspace/models, opens each
// for editing through the row menu and deletes one through the confirmation dialog, in zh-CN.
// The row menu offers no clone, export, share, pin or copy link, and a reader's row has none (17.1).
process.env.SEED_EMAIL ??= 'admin@harness.local';
process.env.SEED_PASSWORD ??= 'harness-admin-pw';
const BASE_URL = process.env.BASE_URL ?? 'http://localhost:5173';
const evidence = '.run/ui-evidence';
fs.mkdirSync(evidence, { recursive: true });

const row = (page: Page, id: string) => page.locator(`[id="model-item-${id}"]`);

// The trigger is the row's first button and has no accessible name; the menu renders apart.
async function openMenu(page: Page, id: string) {
	await row(page, id).locator('button').first().click();
}

const menuItem = (page: Page, name: string) =>
	page.getByRole('menu').getByRole('button', { name, exact: true });

test('agent center: two agents found by the run prefix, each opened for editing, one deleted', async ({
	page,
	browser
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
	// The tag makes the inherited tag filter render: its absence below is then a real check.
	const tags = [{ name: `${prefix}-tag` }];
	const draft = {
		id: `${prefix}-draft`,
		name: `${prefix} draft`,
		baseModelId: llm,
		meta: { tags }
	};
	const published = { id: `${prefix}-public`, name: `${prefix} public`, baseModelId: llm };
	// Only rows that exist are cleaned up: a missing one answers 401, accepted for `deleted` only.
	const rows = {
		agents: [] as string[],
		llms: [] as string[],
		deleted: [draft.id],
		userId: undefined as string | undefined
	};
	try {
		await publishLlm(api, llm);
		rows.llms.push(llm);
		await createAgent(api, draft);
		rows.agents.push(draft.id);
		await createAgent(api, { ...published, published: true });
		rows.agents.push(published.id);

		// The editor requests tags too: the collection is read before any row menu is opened.
		const tagRequests: string[] = [];
		page.on('request', (request) => {
			if (new URL(request.url()).pathname === '/api/v1/models/tags')
				tagRequests.push(request.url());
		});
		await page.goto('/workspace/models');
		const searched = page.waitForRequest(
			(request) =>
				request.url().includes('/api/v1/models/list') &&
				new URL(request.url()).searchParams.get('query') === prefix
		);
		await expectListed(page, prefix, [draft.id, published.id]);
		// The server sorts only when asked: the list keeps sending its default order.
		const order = new URL((await searched).url()).searchParams;
		expect([order.get('order_by'), order.get('direction')]).toEqual(['updated_at', 'desc']);
		// The toolbar functions are gone: import, export, bulk actions, sort headers, community, tags.
		for (const absent of [
			page.getByRole('button', { name: '操作', exact: true }),
			page.getByRole('button', { name: '打开创建菜单' }),
			page.locator('#models-import-input'),
			page.locator('#model-list').getByRole('button', { name: '标题', exact: true }),
			page.locator('#model-list').getByRole('button', { name: '更新于', exact: true }),
			page.locator('a[href="https://openwebui.com/models"]'),
			page.getByRole('button', { name: '标签', exact: true })
		])
			// Absent passes at once; present ones at the default 20 s each would outlast the test.
			await expect.soft(absent).toHaveCount(0, { timeout: 5_000 });
		await expect(page.getByRole('button', { name: '创建', exact: true })).toBeVisible();
		expect.soft(tagRequests, 'tag requests of the list page').toEqual([]);
		await page.screenshot({ path: `${evidence}/agent-center.png` });
		// The Shift-key quick mode is gone: held, each row keeps its menu trigger and shows no quick
		// hide or delete. Nothing is clicked meanwhile: a quick delete would skip the dialog.
		await page.keyboard.down('Shift');
		try {
			for (const id of [draft.id, published.id]) {
				// Present first: an absence check alone could pass before a Shift re-render lands.
				await expect
					.soft(row(page, id).locator('[aria-haspopup="true"] button'))
					.toHaveCount(1, { timeout: 5_000 });
				for (const name of ['隐藏', '删除'])
					await expect
						.soft(row(page, id).locator(`button[aria-label="${name}"]`))
						.toHaveCount(0, { timeout: 5_000 });
			}
		} finally {
			await page.keyboard.up('Shift');
		}
		// On a fresh database the two agents can be the only rows: the full name shows the search narrows.
		await expectListed(page, published.name, [published.id]);

		for (const agent of [published, draft]) {
			await openMenu(page, agent.id);
			if (agent === published) {
				// Checked in this menu: a second click on the trigger would close it. The anchor first, so
				// the absences below cannot pass on a menu that never opened. Exact keeps 复制 and 复制链接 apart.
				await expect(menuItem(page, '编辑')).toHaveCount(1);
				for (const name of ['复制', '导出', '分享', '保留在侧边栏', '复制链接'])
					await expect.soft(menuItem(page, name)).toHaveCount(0, { timeout: 5_000 });
			}
			await menuItem(page, '编辑').click();
			// The edit page sends a missing or unwritable row back to the list: the name proves it opened.
			await expect(page).toHaveURL(
				`${BASE_URL}/workspace/models/edit?id=${encodeURIComponent(agent.id)}`
			);
			await expect(page.getByPlaceholder('模型名称')).toHaveValue(agent.name);
			await page.goto('/workspace/models');
			await expectListed(page, prefix, [draft.id, published.id]);
		}

		await openMenu(page, draft.id);
		await menuItem(page, '删除').click();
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

		// A member may read the published agent but not write it: its row has no menu at all.
		const member = await addMember(api, prefix);
		rows.userId = member.id;
		const context = await openMemberContext(browser, member);
		try {
			// expectListed finds the search box by its zh-CN name; the helper sets only the token.
			await context.addInitScript(() => localStorage.setItem('locale', 'zh-CN'));
			const memberPage = await context.newPage();
			const memberCheck = collectErrors(memberPage);
			await memberPage.goto('/workspace/models');
			await expectListed(memberPage, prefix, [published.id]);
			await expect
				.soft(row(memberPage, published.id).locator('[aria-haspopup="true"] button'))
				.toHaveCount(0, { timeout: 5_000 });
			memberCheck(0);
		} finally {
			await context.close();
		}
	} finally {
		await cleanUp(api, rows);
	}
	check(0);
});
