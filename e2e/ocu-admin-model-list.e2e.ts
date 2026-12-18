import { expect, type Page } from '@playwright/test';
import { admin, post, test } from './ocu-auth';
import { evidence } from './ocu-fixtures';
import {
	addMember,
	cleanUp,
	collectErrors,
	createAgent,
	publishLlm,
	runPrefix
} from './agent-fixtures';
import { STUB_MODEL, enableStubProvider, openInChinese } from './ocu-skill-fixtures';

// The administrator's model list (openspec/changes/webui-agent-center, task 36.4): agent rows read
// their stored grants and wear their kind, and offer the editor instead of 设为公开 and 隐藏模型.
const LLM_SETTINGS = '/?settings=admin%3Amodels';
// DEFAULT_ARENA_MODEL in backend/open_webui/config.py; arena models are on by default.
const ARENA = { id: 'arena-model', name: 'Arena Model' };

type Row = { id: string; name: string };

function rowsFor(prefix: string) {
	const row = (tag: string): Row => ({ id: `${prefix}-${tag}`, name: `${prefix} ${tag}` });
	return {
		llm: `${prefix}-llm`,
		published: row('published'),
		shared: row('shared'),
		private: row('private')
	};
}

const item = (page: Page, id: string) => page.locator(`[id="model-item-${id}"]`);
const listed = (page: Page) => page.locator('[id^="model-item-"]');
const search = (page: Page) => page.getByPlaceholder('搜索模型', { exact: true });
const menu = (page: Page) => page.getByRole('menu');
// The view selector's trigger reads the chosen view; its items are buttons without aria-expanded.
const viewTrigger = (page: Page) =>
	page.locator('button[aria-expanded]').filter({ hasText: /^\s*(全部|公共|私有)\s*$/ });

async function chooseView(page: Page, label: string) {
	await viewTrigger(page).click();
	await page
		.getByRole('button', { name: label, exact: true })
		.and(page.locator(':not([aria-expanded])'))
		.click();
	await expect(viewTrigger(page)).toHaveText(label);
}

async function expectListed(page: Page, ids: string[]) {
	await expect(listed(page)).toHaveCount(ids.length);
	for (const id of ids) await expect(item(page, id)).toBeVisible();
}

// The row's 更多 button: the Dropdown's trigger span has `display: contents`, so its button is clicked.
// The button toggles the menu; Escape is not used, since it would also close the settings dialog.
const menuButton = (page: Page, id: string) =>
	item(page, id).locator('[aria-haspopup="true"] button');

async function openMenu(page: Page, id: string) {
	await menuButton(page, id).click();
	await expect(menu(page)).toBeVisible();
	return menu(page);
}

async function closeMenu(page: Page, id: string) {
	await menuButton(page, id).click();
	await expect(menu(page)).toHaveCount(0);
}

async function expectAccess(page: Page, row: Row, label: string) {
	await expect(item(page, row.id).locator('[data-cy="model-kind-badge"]')).toHaveText('智能体');
	await expect(item(page, row.id).getByText(label, { exact: true })).toBeVisible();
}

async function expectPublicItemOffered(page: Page, row: Row) {
	await search(page).fill(row.name);
	await expect(item(page, row.id)).toBeVisible();
	await expect(item(page, row.id).locator('[data-cy="model-kind-badge"]')).toHaveCount(0);
	const opened = await openMenu(page, row.id);
	await expect(opened.getByRole('button', { name: '设为公开', exact: true })).toBeVisible();
	await expect(opened.getByRole('button', { name: '隐藏模型', exact: true })).toBeVisible();
	await expect(opened.getByRole('button', { name: '编辑', exact: true })).toHaveCount(0);
	await closeMenu(page, row.id);
}

test('admin model list: agent rows read their stored access and offer the editor, not 设为公开', async ({
	page
}) => {
	// Four rows, a member, one settings load, an editor load and the cleanup outlast 60 s on slow runners.
	test.setTimeout(150_000);
	const checkErrors = collectErrors(page);
	await openInChinese(page);
	const api = await admin(page);
	const prefix = runPrefix('admin-list');
	const rows = rowsFor(prefix);
	let openai: unknown = null;
	let memberId: string | undefined;
	const failures: string[] = [];
	try {
		openai = await enableStubProvider(api);
		// The published agent's base: a public LLM row the list does not show (no provider serves it).
		await publishLlm(api, rows.llm);
		const member = await addMember(api, prefix);
		memberId = member.id;
		await createAgent(api, { ...rows.published, baseModelId: rows.llm, published: true });
		await createAgent(api, {
			...rows.shared,
			baseModelId: rows.llm,
			grants: [{ principal_type: 'user', principal_id: member.id, permission: 'read' }]
		});
		await createAgent(api, { ...rows.private, baseModelId: rows.llm });

		await page.goto(LLM_SETTINGS);
		await search(page).fill(prefix);
		await expectListed(page, [rows.published.id, rows.shared.id, rows.private.id]);
		await expectAccess(page, rows.published, '公共');
		await expectAccess(page, rows.shared, '已分享');
		await expectAccess(page, rows.private, '私有');
		await page.screenshot({
			path: `${evidence}/ocu-admin-model-list.png`,
			fullPage: true,
			animations: 'disabled'
		});

		await chooseView(page, '公共');
		await expectListed(page, [rows.published.id]);
		await chooseView(page, '私有');
		await expectListed(page, [rows.shared.id, rows.private.id]);
		await chooseView(page, '全部');

		// LLM and arena rows keep the public and hide items; neither is clicked here.
		await expectPublicItemOffered(page, { id: STUB_MODEL, name: STUB_MODEL });
		await expectPublicItemOffered(page, ARENA);

		await search(page).fill(prefix);
		await expectListed(page, [rows.published.id, rows.shared.id, rows.private.id]);
		for (const row of [rows.shared, rows.published]) {
			const opened = await openMenu(page, row.id);
			await expect(opened.getByRole('button', { name: '编辑', exact: true })).toBeVisible();
			for (const name of ['设为公开', '设为私有', '隐藏模型', '显示模型'])
				await expect(opened.getByRole('button', { name, exact: true })).toHaveCount(0);
			if (row === rows.shared) await closeMenu(page, row.id);
		}
		await menu(page).getByRole('button', { name: '编辑', exact: true }).click();
		await page.waitForURL(
			(url) =>
				url.pathname === '/workspace/models/edit' &&
				url.searchParams.get('id') === rows.published.id
		);
		await expect(page.locator('#search-input-settings-modal')).toHaveCount(0);
		await expect(page.getByRole('button', { name: '保存并更新', exact: true })).toBeVisible();
	} finally {
		// The agents, the LLM row and the member, then the provider; each step runs.
		const rowsGone = cleanUp(api, {
			agents: [rows.published.id, rows.shared.id, rows.private.id],
			llms: [rows.llm],
			userId: memberId
		});
		await rowsGone.catch((error: unknown) => failures.push(String(error)));
		if (openai)
			await post(api, '/openai/config/update', openai).catch((error: unknown) =>
				failures.push(String(error))
			);
	}
	expect(failures, 'cleanup').toEqual([]);
	checkErrors(0);
});

// Task 45.1 (#1164): 全部隐藏 and 全部禁用 send no request for an agent or team row, and 全部隐藏
// reports success only when every request succeeded. The stub has no DB row, so its request is a create.
const WRITES = ['/api/v1/models/model/update', '/api/v1/models/create'];
// The last request of the page's init(): the list is rebuilt right after it answers.
const reloaded = (page: Page) =>
	page.waitForResponse((response) => new URL(response.url()).pathname === '/api/models/base');

async function bulk(page: Page, name: string) {
	const done = reloaded(page);
	// The trigger span also reads 操作 as a button; its inner button is clicked, as on a row.
	await page.locator('[aria-haspopup="true"] button', { hasText: /^\s*操作\s*$/ }).click();
	await menu(page).getByRole('button', { name, exact: true }).click();
	await done;
}

test('admin model list: hide all and disable all send no request for agent rows', async ({
	page
}) => {
	// Two rows, three bulk rounds with their reloads and the cleanup outlast 60 s on slow runners.
	test.setTimeout(150_000);
	const checkErrors = collectErrors(page, [
		{ status: 500, path: '/api/v1/models/create', times: 2 }
	]);
	await openInChinese(page);
	const api = await admin(page);
	const prefix = runPrefix('admin-bulk');
	const agentRow = { id: `${prefix}-agent`, name: `${STUB_MODEL} ${prefix} agent` };
	const teamRow = { id: `${prefix}-team`, name: `${STUB_MODEL} ${prefix} team` };
	let openai: unknown = null;
	const failures: string[] = [];
	const record: { path: string; id: unknown }[] = [];
	let status = 500;
	const toast = (text: string) => page.locator('[data-sonner-toast]', { hasText: text });
	try {
		openai = await enableStubProvider(api);
		await createAgent(api, { ...agentRow, baseModelId: STUB_MODEL });
		await createAgent(api, {
			...teamRow,
			baseModelId: agentRow.id,
			meta: { team: { members: [agentRow.id] } }
		});
		const stored = await api.request.get(`/api/v1/models/model?id=${STUB_MODEL}`, {
			headers: api.headers
		});
		expect(stored.status(), 'stub LLM row').toBe(404);

		await page.route(
			(url) => WRITES.includes(url.pathname),
			async (route) => {
				if (route.request().method() !== 'POST') return route.fallback();
				const id = route.request().postDataJSON()?.id;
				record.push({ path: new URL(route.request().url()).pathname, id });
				await (status === 200
					? route.fulfill({ status, json: { id } })
					: route.fulfill({ status, json: { detail: { message: `${prefix} refused` } } }));
			}
		);
		const created = [{ path: '/api/v1/models/create', id: STUB_MODEL }];
		const threeRows = [STUB_MODEL, agentRow.id, teamRow.id];

		await page.goto(LLM_SETTINGS);
		await search(page).fill(STUB_MODEL);
		await expectListed(page, threeRows);

		await bulk(page, '全部隐藏');
		expect(record, 'hide all, refused').toEqual(created);
		await expect(toast('更新状态失败')).toHaveCount(1);
		await expect(toast('已隐藏全部模型')).toHaveCount(0);

		await expectListed(page, threeRows);
		record.length = 0;
		status = 200;
		await bulk(page, '全部隐藏');
		expect(record, 'hide all, accepted').toEqual(created);
		await expect(toast('已隐藏全部模型')).toHaveCount(1);

		await expectListed(page, threeRows);
		record.length = 0;
		status = 500;
		await bulk(page, '全部禁用');
		expect(record, 'disable all').toEqual(created);
	} finally {
		// The team before its base agent, then the provider; each step runs.
		await cleanUp(api, { agents: [teamRow.id, agentRow.id] }).catch((error: unknown) =>
			failures.push(String(error))
		);
		if (openai)
			await post(api, '/openai/config/update', openai).catch((error: unknown) =>
				failures.push(String(error))
			);
	}
	expect(failures, 'cleanup').toEqual([]);
	checkErrors();
});
