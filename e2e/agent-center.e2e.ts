import { expect, type Locator, type Page } from '@playwright/test';
import * as fs from 'node:fs';
import { admin, openAuthenticatedPage, test, type Admin } from './ocu-auth';
import {
	addKnowledge,
	addMember,
	cleanUp,
	collectErrors,
	createAgent,
	expectListed,
	openMemberContext,
	publishLlm,
	runPrefix,
	searchBox
} from './agent-fixtures';

// Agent center, characterised as it stands (openspec/changes/archive/2026-12-18-webui-agent-center, task 14.2).
// The seeded admin finds two fixture agents by the run prefix on /workspace/models, opens each
// for editing through the row's 编辑 and deletes one through its 删除 and the confirmation dialog,
// in zh-CN. A writer's row has no menu and no hide or show; a reader's row has no 编辑 or 删除 (30.1).
// A member publishes and unpublishes from the cards' 发布 switches, one toggle at a time (26.3).
process.env.SEED_EMAIL ??= 'admin@harness.local';
process.env.SEED_PASSWORD ??= 'harness-admin-pw';
const BASE_URL = process.env.BASE_URL ?? 'http://localhost:5173';
const evidence = '.run/ui-evidence';
fs.mkdirSync(evidence, { recursive: true });

const row = (page: Page, id: string) => page.locator(`[id="model-item-${id}"]`);

const rowButton = (page: Page, id: string, name: string) =>
	row(page, id).getByRole('button', { name, exact: true });

const summonOf = (page: Page, id: string) =>
	row(page, id).getByRole('link', { name: '召唤', exact: true });

// Any navigation within 3 s settles this with the address, a trip to the editor and back too.
const staysOnList = async (page: Page, target: Locator, what: string) => {
	const left = page
		.waitForURL((url) => url.pathname !== '/workspace/models', { timeout: 3_000 })
		.then(
			() => page.url(),
			() => null
		);
	await target.click();
	expect(await left, what).toBeNull();
	await expect(page).toHaveURL(`${BASE_URL}/workspace/models`);
};

// The page's own list requests carry the order; the layout's count request carries none.
const isPageList = (url: string) =>
	url.includes('/api/v1/models/list') && new URL(url).searchParams.get('order_by') === 'updated_at';

const pageListAnswer = (page: Page, query: string) =>
	page.waitForResponse(
		(response) =>
			isPageList(response.url()) && new URL(response.url()).searchParams.get('query') === query
	);

// The page's text, labels and title with 大模型 removed. Without the list, its rows (other specs'
// names) are left out; a list text that is not found stays in, so the scan fails closed.
const pageText = (page: Page, withList: boolean) =>
	page.evaluate((withList) => {
		const root = document.querySelector<HTMLElement>('#workspace-container');
		if (!root?.innerText.trim()) throw new Error('#workspace-container has not rendered');
		const list = withList ? null : root.querySelector<HTMLElement>('#model-list');
		const labels = [...root.querySelectorAll('[placeholder], [aria-label], [title]')]
			.filter((element) => !list?.contains(element))
			.flatMap((element) =>
				['placeholder', 'aria-label', 'title'].map((name) => element.getAttribute(name) ?? '')
			);
		const text = list ? root.innerText.replace(list.innerText, '') : root.innerText;
		return [text, ...labels, document.title].join('\n').replaceAll('大模型', '');
	}, withList);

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

		// The editor requests tags too: the collection is read before any agent is opened.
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
		// A writer's row offers 编辑 and 删除 directly and has no menu. Its four buttons are 编辑, 删除,
		// 发布 and the enable switch, its one link 召唤: a direct hide or show would make five buttons.
		for (const id of [draft.id, published.id]) {
			for (const name of ['编辑', '删除'])
				await expect.soft(rowButton(page, id, name)).toHaveCount(1, { timeout: 5_000 });
			await expect
				.soft(row(page, id).locator('[aria-haspopup="true"] button'))
				.toHaveCount(0, { timeout: 5_000 });
			await expect.soft(row(page, id).locator('button')).toHaveCount(4, { timeout: 5_000 });
			await expect.soft(summonOf(page, id)).toHaveCount(1, { timeout: 5_000 });
		}
		// The Shift-key quick mode is gone: held, each row keeps its 编辑 and shows no quick hide.
		await page.keyboard.down('Shift');
		try {
			for (const id of [draft.id, published.id]) {
				// Present first: an absence check alone could pass before a Shift re-render lands.
				await expect.soft(rowButton(page, id, '编辑')).toHaveCount(1, { timeout: 5_000 });
				await expect
					.soft(row(page, id).locator('button[aria-label="隐藏"]'))
					.toHaveCount(0, { timeout: 5_000 });
			}
		} finally {
			await page.keyboard.up('Shift');
		}
		// On a fresh database the two agents can be the only rows: the full name shows the search narrows.
		await expectListed(page, published.name, [published.id]);

		for (const agent of [published, draft]) {
			// Hard: no action timeout is set, so a click on a missing button would outlast the test.
			await expect(rowButton(page, agent.id, '编辑')).toBeVisible();
			await rowButton(page, agent.id, '编辑').click();
			// The edit page sends a missing or unwritable row back to the list: the name proves it opened.
			await expect(page).toHaveURL(
				`${BASE_URL}/workspace/models/edit?id=${encodeURIComponent(agent.id)}`
			);
			await expect(page.getByPlaceholder('智能体名称')).toHaveValue(agent.name);
			await page.goto('/workspace/models');
			await expectListed(page, prefix, [draft.id, published.id]);
		}

		await rowButton(page, draft.id, '删除').click();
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

		// A member may read the published agent but not write it: no button in its row, but 召唤.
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
			for (const name of ['编辑', '删除'])
				await expect
					.soft(rowButton(memberPage, published.id, name))
					.toHaveCount(0, { timeout: 5_000 });
			const readerRow = row(memberPage, published.id);
			await expect.soft(readerRow.locator('button')).toHaveCount(0, { timeout: 5_000 });
			await expect
				.soft(summonOf(memberPage, published.id))
				.toHaveAttribute('href', `/?models=${encodeURIComponent(published.id)}`, {
					timeout: 5_000
				});
			memberCheck(0);
		} finally {
			await context.close();
		}
	} finally {
		await cleanUp(api, rows);
	}
	check(0);
});

test('agent center: a member sees 全部 and 我的 in agent wording, finds by author, arrives from the tab', async ({
	page,
	browser
}) => {
	test.setTimeout(120_000);
	const check = collectErrors(page);
	await openAuthenticatedPage(page);
	const api = await admin(page);
	const prefix = runPrefix('agent-center-member');
	console.log(`run prefix: ${prefix}`);
	const llm = `${prefix}-llm`;
	// The published agent's id holds a slash and a space: 召唤 sends it encoded (task 22.3).
	const [published, draft, granted, own] = ['team/a b', 'draft', 'granted', 'own'].map((tag) => ({
		id: `${prefix}-${tag}`,
		name: `${prefix} ${tag}`,
		baseModelId: llm
	}));
	const rows = {
		agents: [] as string[],
		llms: [] as string[],
		userId: undefined as string | undefined
	};
	const soft = { timeout: 5_000 };
	try {
		await publishLlm(api, llm);
		rows.llms.push(llm);
		await createAgent(api, { ...published, published: true });
		rows.agents.push(published.id);
		await createAgent(api, draft);
		rows.agents.push(draft.id);
		// No agent name or id contains the member's name, so the author search matches the owner only.
		const member = await addMember(api, prefix, `${prefix}-author`);
		rows.userId = member.id;
		console.log(`member: ${member.id}`);
		const grant = { principal_type: 'user', principal_id: member.id, permission: 'read' };
		await createAgent(api, { ...granted, grants: [grant] });
		rows.agents.push(granted.id);
		const context = await openMemberContext(browser, member);
		try {
			// The old view selector stored its choice under this key, which five other pages share.
			await context.addInitScript(() => {
				localStorage.setItem('locale', 'zh-CN');
				localStorage.setItem('workspaceViewOption', 'created');
			});
			const memberPage = await context.newPage();
			const memberCheck = collectErrors(memberPage);
			const tab = (name: string) => memberPage.getByRole('tab', { name, exact: true });
			// admin() reads the token from a page at the app's origin.
			await memberPage.goto('/workspace/skills');
			await expect(memberPage.locator('a[data-workspace-tab="models"]')).toBeVisible();
			const memberApi = await admin(memberPage);
			await createAgent(memberApi, own);
			rows.agents.push(own.id);
			const listRequests: URL[] = [];
			memberPage.on('request', (request) => {
				if (isPageList(request.url())) listRequests.push(new URL(request.url()));
			});
			const firstList = memberPage.waitForResponse((response) => isPageList(response.url()));
			await memberPage.goto('/workspace/models');

			await expect.soft(memberPage).toHaveTitle(/^智能体中心 \/ /, soft);
			await expect
				.soft(memberPage.getByRole('textbox', { name: '搜索智能体' }))
				.toHaveCount(1, soft);
			await expect.soft(tab('全部')).toHaveAttribute('aria-selected', 'true', soft);
			await expect.soft(tab('我的')).toHaveCount(1, soft);
			await firstList;
			expect.soft(listRequests[0].searchParams.get('view_option'), 'first list request').toBeNull();
			await expect(memberPage.locator('#model-list')).toBeVisible();
			expect.soft(await pageText(memberPage, false), 'text on arrival').not.toContain('模型');

			// A search that matches nothing shows the empty state.
			const none = pageListAnswer(memberPage, `${prefix}-none`);
			await searchBox(memberPage).fill(`${prefix}-none`);
			await none;
			await expect.soft(memberPage.getByText('未找到智能体', { exact: true })).toBeVisible(soft);
			await expect(memberPage.locator('[id^="model-item-"]')).toHaveCount(0);
			expect
				.soft(await pageText(memberPage, true), 'text of the empty state')
				.not.toContain('模型');
			// expectListed waits for #model-list, which the empty state does not render.
			await memberPage.getByRole('button', { name: '清空搜索内容' }).click();
			// The cleared search is the visit's last unfiltered list: the tab keeps its count from here,
			// through the searches and 我的 below, until the goto of /workspace/skills (#1127).
			const agentCount = memberPage.locator('a[data-workspace-tab="models"] span').nth(1);
			await expect(memberPage.locator('#model-list')).toBeVisible();
			const baseline = (await agentCount.innerText()).trim();

			// The list endpoint decides: published, granted and own, not the administrator's draft.
			await expectListed(memberPage, prefix, [published.id, granted.id, own.id]);
			await expect(agentCount, 'the tab count after the prefix search').toHaveText(baseline);
			expect.soft(await pageText(memberPage, true), 'text with the list').not.toContain('模型');
			// Each card's only link is 召唤, to the chat with its id encoded (task 22.1), and the author
			// as capitalizeFirstLetter writes it (task 21.1).
			await expect.soft(memberPage.locator('#model-list a')).toHaveCount(3, soft);
			for (const id of [published.id, granted.id, own.id])
				await expect
					.soft(row(memberPage, id).locator('a'))
					.toHaveAttribute('href', `/?models=${encodeURIComponent(id)}`, soft);
			const self = await api.request.get('/api/v1/auths/', { headers: api.headers });
			expect(self.status(), 'the administrator').toBe(200);
			const name: string = (await self.json()).name;
			await expect
				.soft(row(memberPage, published.id))
				.toContainText(name.charAt(0).toUpperCase() + name.slice(1), soft);
			// The kind badge and the mark 未发布 (task 21.2): the published agent carries no mark.
			const unpublished = (id: string) =>
				row(memberPage, id).locator('[data-cy="agent-card-unpublished"]');
			await expect
				.soft(row(memberPage, published.id).locator('[data-cy="model-kind-badge"]'))
				.toHaveText('智能体', soft);
			await expect.soft(unpublished(published.id)).toHaveCount(0, soft);
			for (const id of [own.id, granted.id])
				await expect.soft(unpublished(id)).toHaveText('未发布', soft);
			await memberPage.screenshot({ path: `${evidence}/agent-center-cards.png` });

			// Still searched by the prefix: 我的 takes the list from three rows to one, 全部 back to three.
			const mine = memberPage.waitForRequest((request) => isPageList(request.url()));
			await tab('我的').click();
			expect(new URL((await mine).url()).searchParams.get('view_option')).toBe('created');
			await expect(tab('我的')).toHaveAttribute('aria-selected', 'true');
			await expect(tab('全部')).toHaveAttribute('aria-selected', 'false');
			await expect(memberPage.locator('[id^="model-item-"]')).toHaveCount(1);
			await expect(row(memberPage, own.id)).toBeVisible();
			await expect(agentCount, 'the tab count in 我的').toHaveText(baseline);
			const all = memberPage.waitForResponse((response) => isPageList(response.url()));
			await tab('全部').click();
			expect(new URL((await all).url()).searchParams.get('view_option')).toBeNull();
			await expect(memberPage.locator('[id^="model-item-"]')).toHaveCount(3);
			await expect(agentCount, 'the tab count back in 全部').toHaveText(baseline);
			await expectListed(memberPage, `${prefix}-author`, [own.id]);
			await expect(agentCount, 'the tab count after the author search').toHaveText(baseline);

			await rowButton(memberPage, own.id, '删除').click();
			const dialog = memberPage.getByRole('dialog');
			await expect(dialog).toBeVisible();
			expect.soft(await dialog.innerText(), 'the delete dialog').not.toContain('模型');
			await dialog.getByRole('button', { name: '取消', exact: true }).click();
			await expect(dialog).toBeHidden();
			await expect(row(memberPage, own.id)).toBeVisible();

			await memberPage.goto('/workspace/skills');
			await memberPage.locator('a[data-workspace-tab="models"]').click();
			await expect(memberPage).toHaveURL(`${BASE_URL}/workspace/models`);
			await expect(tab('全部')).toHaveAttribute('aria-selected', 'true');

			// No click on a card's body navigates (task 22.2), a reader's or a writer's.
			await expectListed(memberPage, prefix, [published.id, granted.id, own.id]);
			const nameOf = (agent: { id: string; name: string }) =>
				row(memberPage, agent.id).getByText(agent.name, { exact: true });
			await expect(nameOf(published)).toBeVisible();
			await staysOnList(memberPage, nameOf(published), "a reader's click on the name");
			await expect(row(memberPage, published.id)).toBeVisible();
			await expect(searchBox(memberPage)).toHaveValue(prefix);
			await expect(nameOf(own)).toBeVisible();
			await staysOnList(memberPage, nameOf(own), "a writer's click on the name");
			const ownRow = row(memberPage, own.id);
			await staysOnList(
				memberPage,
				ownRow.getByText('无描述', { exact: true }),
				"a writer's click on 无描述"
			);

			// Disabling the member's own agent marks it 已禁用 and drops its 召唤 in place.
			await expect.soft(summonOf(memberPage, own.id)).toHaveCount(1, soft);
			await expect(ownRow.getByRole('switch', { name: '已启用', exact: true })).toBeVisible();
			const toggled = memberPage.waitForResponse(
				(response) => new URL(response.url()).pathname === '/api/v1/models/model/toggle'
			);
			await ownRow.getByRole('switch', { name: '已启用', exact: true }).click();
			expect((await toggled).status(), 'the toggle').toBe(200);
			await expect
				.soft(ownRow.locator('[data-cy="agent-card-disabled"]'))
				.toHaveText('已禁用', soft);
			await expect.soft(ownRow.locator('a')).toHaveCount(0, soft);
			const stored = await memberApi.request.get(`/api/v1/models/model?id=${own.id}`, {
				headers: memberApi.headers
			});
			expect(stored.status(), 'the own agent').toBe(200);
			expect.soft((await stored.json()).is_active, 'the stored is_active').toBe(false);
			// The switch's 150 ms transition would still show it on: the screenshot ends transitions.
			await memberPage.screenshot({
				path: `${evidence}/agent-center-actions.png`,
				animations: 'disabled'
			});

			// Last: 召唤 opens the chat, whose start-up runs after the address has changed.
			await expect(summonOf(memberPage, published.id)).toBeVisible();
			await summonOf(memberPage, published.id).click();
			await expect(memberPage).toHaveURL(`${BASE_URL}/?models=${encodeURIComponent(published.id)}`);
			await expect(memberPage.locator('#chat-input')).toBeVisible();
			memberCheck(0);
		} finally {
			await context.close();
		}
	} finally {
		await cleanUp(api, rows);
	}
	check(0);
});

test('agent center: 31 agents under the prefix fill page 1 with 30 and page 2 with one', async ({
	page
}) => {
	test.setTimeout(120_000);
	const check = collectErrors(page);
	await openAuthenticatedPage(page);
	await page.evaluate(() => localStorage.setItem('locale', 'zh-CN'));
	const api = await admin(page);
	const prefix = runPrefix('agent-center-pages');
	console.log(`run prefix: ${prefix}`);
	const ids = Array.from({ length: 31 }, (_, index) => `${prefix}-${index}`);
	const created: string[] = [];
	try {
		const results = await Promise.allSettled(
			ids.map(async (id) => {
				// The first is an unpublished team of seven: its members are not validated (task 21.2).
				const meta = id === ids[0] ? { team: { members: ids.slice(1, 8) } } : undefined;
				await createAgent(api, { id, name: id, baseModelId: `${prefix}-base`, meta });
				created.push(id);
			})
		);
		expect(results.filter((result) => result.status === 'rejected')).toEqual([]);
		await page.goto('/workspace/models');
		await expect(page.locator('#model-list')).toBeVisible();
		const searched = pageListAnswer(page, prefix);
		await searchBox(page).fill(prefix);
		await searched;
		const items = page.locator('[id^="model-item-"]');
		await expect(items).toHaveCount(30);
		// The 30 are of the filtered list: no listed row lies outside the prefix.
		await expect(page.locator(`[id^="model-item-"]:not([id^="model-item-${prefix}"])`)).toHaveCount(
			0
		);
		const first = await items.evaluateAll((elements) => elements.map((element) => element.id));
		const second = page.waitForRequest(
			(request) =>
				isPageList(request.url()) && new URL(request.url()).searchParams.get('page') === '2'
		);
		// The pagination component's own English label.
		await page.getByRole('button', { name: 'Page 2', exact: true }).click();
		await second;
		await expect(items).toHaveCount(1);
		// updated_at has a one-second resolution and no tiebreak: which id lands where is open.
		const last = (await items.getAttribute('id')) ?? '';
		expect(ids.map((id) => `model-item-${id}`)).toContain(last);
		expect(first).not.toContain(last);

		// The team's card: 团队, five member avatars that have loaded, and +2 for the rest.
		await expectListed(page, ids[0], [ids[0]]);
		const team = page.locator(`[id="model-item-${ids[0]}"]`);
		const soft = { timeout: 5_000 };
		await expect.soft(team.locator('[data-cy="model-kind-badge"]')).toHaveText('团队', soft);
		const members = team.locator('[data-cy="agent-card-member"]');
		await expect.soft(members).toHaveCount(5, soft);
		await expect.soft(team.locator('[data-cy="agent-card-members-rest"]')).toHaveText('+2', soft);
		for (let index = 0; index < 5; index++)
			await expect.soft(members.nth(index)).not.toHaveJSProperty('naturalWidth', 0, soft);
		await page.screenshot({ path: `${evidence}/agent-center-team.png` });
	} finally {
		await cleanUp(api, { agents: created });
	}
	check(0);
});

const ACCESS = '/api/v1/models/model/access/update';
const DELETE = '/api/v1/models/model/delete';

// The stored grants as `api` reads them, as sorted triples: rows carry more fields.
async function storedGrants(api: Admin, path: string) {
	const response = await api.request.get(path, { headers: api.headers });
	expect(response.status(), path).toBe(200);
	const grants: Record<string, string>[] = (await response.json()).access_grants ?? [];
	return grants.map((g) => `${g.principal_type}:${g.principal_id}:${g.permission}`).sort();
}

test('agent center: a member publishes from the cards, one toggle at a time', async ({
	page,
	browser
}) => {
	test.setTimeout(120_000);
	const check = collectErrors(page);
	await openAuthenticatedPage(page);
	const api = await admin(page);
	const prefix = runPrefix('agent-center-publish');
	console.log(`run prefix: ${prefix}`);
	const llm = `${prefix}-llm`;
	const [plain, bound, foreign, listed, team, others, doomed] = [
		'plain',
		'bound',
		'foreign',
		'listed',
		'team',
		'others',
		'doomed'
	].map((tag) => ({ id: `${prefix}-${tag}`, name: `${prefix} ${tag}`, baseModelId: llm }));
	const rows = {
		agents: [] as string[],
		llms: [] as string[],
		knowledge: [] as string[],
		// The page deletes it: its cleanup may answer 401.
		deleted: [doomed.id],
		userId: undefined as string | undefined
	};
	try {
		await publishLlm(api, llm);
		rows.llms.push(llm);
		// The administrator's private knowledge base; the member's agent names it otherwise.
		const theirs = await addKnowledge(api, `${prefix} admin kb`);
		rows.knowledge.push(theirs);
		await createAgent(api, { ...others, published: true });
		rows.agents.push(others.id);
		const member = await addMember(api, prefix);
		rows.userId = member.id;
		const context = await openMemberContext(browser, member);
		try {
			await context.addInitScript(() => localStorage.setItem('locale', 'zh-CN'));
			const memberPage = await context.newPage();
			const memberCheck = collectErrors(memberPage, [
				{ status: 400, path: ACCESS, times: 2 },
				{ status: 409, path: ACCESS, times: 2 },
				{ status: 500, path: ACCESS, times: 1 },
				{ status: 409, path: DELETE, times: 2 }
			]);
			// admin() reads the token from a page at the app's origin.
			await memberPage.goto('/workspace/models');
			await expect(searchBox(memberPage)).toBeVisible();
			const own = await admin(memberPage);
			const kb = await addKnowledge(own, `${prefix} kb`);
			rows.knowledge.push(kb);
			const item = (id: string, name: string) => ({
				knowledge: [{ id, name, type: 'collection' }]
			});
			await createAgent(own, plain);
			rows.agents.push(plain.id);
			await createAgent(own, { ...bound, meta: item(kb, `${prefix} kb`) });
			rows.agents.push(bound.id);
			await createAgent(own, { ...foreign, meta: item(theirs, `${prefix} theirs`) });
			rows.agents.push(foreign.id);
			await createAgent(own, { ...listed, published: true });
			rows.agents.push(listed.id);
			await createAgent(own, { ...doomed, published: true });
			rows.agents.push(doomed.id);
			await createAgent(own, {
				...team,
				meta: { team: { members: [listed.id, doomed.id] } },
				published: true
			});
			rows.agents.push(team.id);
			await memberPage.reload();
			const ids = [plain, bound, foreign, listed, team, others, doomed].map((agent) => agent.id);
			await expectListed(memberPage, prefix, ids);

			const toggle = (id: string) =>
				row(memberPage, id).getByRole('switch', { name: '发布', exact: true });
			const mark = (id: string) =>
				row(memberPage, id).locator('[data-cy="agent-card-unpublished"]');
			const grants = (id: string) =>
				storedGrants(own, `/api/v1/models/model?id=${encodeURIComponent(id)}`);
			// The status of the access update `click` sends; bounded, so that the cleanup runs in time.
			const access = async (click: () => Promise<void>) => {
				const answer = memberPage.waitForResponse(
					(response) => new URL(response.url()).pathname === ACCESS,
					{ timeout: 15_000 }
				);
				await click();
				return (await answer).status();
			};
			const flip = (id: string) => access(() => toggle(id).click());

			// Present first: the absence below could pass before the cards render.
			await expect(toggle(plain.id)).toBeVisible();
			await expect(toggle(others.id)).toHaveCount(0);

			await expect(toggle(plain.id)).toHaveAttribute('aria-checked', 'false');
			await expect(mark(plain.id)).toHaveText('未发布');
			expect(await flip(plain.id), 'plain on').toBe(200);
			await expect(mark(plain.id)).toHaveCount(0);
			expect(await grants(plain.id)).toEqual(['user:*:read']);
			expect(await flip(plain.id), 'plain off').toBe(200);
			await expect(mark(plain.id)).toHaveText('未发布');
			expect(await grants(plain.id)).toEqual([]);

			// One at a time: the held update of plain disables every 发布 switch of the page.
			const isAccess = (url: URL) => url.pathname === ACCESS;
			let release!: () => void;
			const released = new Promise<void>((done) => (release = done));
			let held!: () => void;
			const holding = new Promise<void>((done) => (held = done));
			await memberPage.route(isAccess, async (route) => {
				held();
				await released;
				await route.continue();
			});
			const heldAnswer = flip(plain.id);
			await holding;
			for (const id of [plain.id, bound.id]) await expect(toggle(id), id).toBeDisabled();
			release();
			expect(await heldAnswer, 'plain on, held').toBe(200);
			await memberPage.unroute(isAccess);
			for (const id of [plain.id, bound.id]) await expect(toggle(id), id).toBeEnabled();
			expect(await grants(plain.id)).toEqual(['user:*:read']);

			// A failed request: its message shown, the switch back to the stored state.
			await memberPage.route(isAccess, (route) =>
				route.fulfill({ status: 500, json: { detail: { message: `${prefix} failure` } } })
			);
			expect(await flip(plain.id), 'plain off, failing').toBe(500);
			const toast = (text: string) => memberPage.locator('[data-sonner-toast]', { hasText: text });
			await expect(toast(`${prefix} failure`)).toHaveCount(1);
			await expect(toast('[object Object]')).toHaveCount(0);
			await expect(toggle(plain.id)).toHaveAttribute('aria-checked', 'true');
			for (const id of [plain.id, bound.id]) await expect(toggle(id), id).toBeEnabled();
			expect(await grants(plain.id)).toEqual(['user:*:read']);
			await memberPage.unroute(isAccess);

			// The refusal dialog: another's knowledge base by the agent's own name, nothing to select.
			const refusal = memberPage.getByRole('dialog');
			const entry = refusal.locator('[data-cy="publish-blocked-entry"]');
			const field = (key: string) => entry.locator(`[data-cy="publish-blocked-${key}"]`);
			const together = refusal.getByRole('button', { name: '一并发布', exact: true });
			expect(await flip(foreign.id), 'foreign on').toBe(400);
			await expect(entry).toHaveCount(1);
			await expect(field('kind')).toHaveText('知识库');
			await expect(field('name')).toHaveText(`${prefix} theirs`);
			await expect(field('reason')).toHaveText('未发布');
			await expect(refusal.getByRole('checkbox')).toHaveCount(0);
			await expect(together).toHaveCount(0);
			await memberPage.locator('[data-cy="publish-blocked-close"]').click();
			await expect(memberPage.locator('[data-cy="publish-blocked-list"]')).toHaveCount(0);
			await expect(toggle(foreign.id)).toHaveAttribute('aria-checked', 'false');
			await expect(mark(foreign.id)).toHaveText('未发布');
			expect(await grants(foreign.id)).toEqual([]);

			// The member's own knowledge base: 一并发布 publishes it, then the agent.
			expect(await flip(bound.id), 'bound on').toBe(400);
			const box = refusal.getByRole('checkbox', { name: `${prefix} kb`, exact: true });
			await box.click();
			await expect(box).toHaveAttribute('aria-checked', 'true');
			await memberPage.screenshot({
				path: `${evidence}/agent-center-publish.png`,
				animations: 'disabled'
			});
			expect(await access(() => together.click()), 'bound, together').toBe(200);
			await expect(memberPage.locator('[data-cy="publish-blocked-list"]')).toHaveCount(0);
			await expect(mark(bound.id)).toHaveCount(0);
			expect(await grants(bound.id)).toEqual(['user:*:read']);
			expect(await storedGrants(api, `/api/v1/knowledge/${kb}`)).toEqual(['user:*:read']);

			// A member of a published team: 保持发布 keeps it, 取消发布 confirms the unpublish.
			const confirm = memberPage.getByRole('dialog', { name: '取消发布此智能体？', exact: true });
			await expect(toggle(listed.id)).toHaveAttribute('aria-checked', 'true');
			expect(await flip(listed.id), 'listed off').toBe(409);
			await expect(confirm.locator('[data-cy="publish-dependents"] li')).toHaveText([team.name]);
			await confirm.getByRole('button', { name: '保持发布', exact: true }).click();
			await expect(confirm).toHaveCount(0);
			await expect(toggle(listed.id)).toHaveAttribute('aria-checked', 'true');
			expect(await grants(listed.id)).toEqual(['user:*:read']);
			expect(await flip(listed.id), 'listed off again').toBe(409);
			const agree = confirm.getByRole('button', { name: '取消发布', exact: true });
			expect(await access(() => agree.click()), 'listed, agreed').toBe(200);
			await expect(mark(listed.id)).toHaveText('未发布');
			expect(await grants(listed.id)).toEqual([]);

			// Deleting a member of the published team: 保留 keeps it, 删除 confirms the delete (27.2).
			const status = async (id: string) =>
				(
					await own.request.get(`/api/v1/models/model?id=${encodeURIComponent(id)}`, {
						headers: own.headers
					})
				).status();
			// The status of the delete `click` sends; waited for from just before the click.
			const removal = async (click: () => Promise<void>) => {
				const answer = memberPage.waitForResponse(
					(response) => new URL(response.url()).pathname === DELETE,
					{ timeout: 15_000 }
				);
				await click();
				return (await answer).status();
			};
			const proceed = memberPage.getByRole('dialog', { name: '确认要继续吗？' });
			const remove = async () => {
				await row(memberPage, doomed.id).getByRole('button', { name: '删除', exact: true }).click();
				return removal(() => proceed.getByRole('button', { name: '确认', exact: true }).click());
			};
			const ask = memberPage.getByRole('dialog', { name: '删除此智能体？', exact: true });
			const keep = ask.getByRole('button', { name: '保留', exact: true });
			const doDelete = ask.getByRole('button', { name: '删除', exact: true });
			expect(await remove(), 'doomed delete').toBe(409);
			// A confirmation first, then its title: the two fail apart.
			const listing = memberPage.locator('[data-cy="publish-dependents"] li');
			await expect(listing).toHaveText([team.name]);
			await expect(ask).toBeVisible();
			await expect(doDelete).toBeVisible();
			await expect(keep).toBeVisible();
			await memberPage.screenshot({
				path: `${evidence}/agent-center-delete.png`,
				animations: 'disabled'
			});
			await keep.click();
			await expect(ask).toHaveCount(0);
			await expect(row(memberPage, doomed.id)).toBeVisible();
			expect(await status(doomed.id), 'doomed kept').toBe(200);
			// After the read: its round trip gives a wrongly shown toast time to appear. Counted once,
			// since a retried absence would pass when the toast closes itself after 4 s.
			expect(await toast(`已删除 ${doomed.id}`).count(), 'deleted toasts after 保留').toBe(0);
			expect(await remove(), 'doomed delete again').toBe(409);
			expect(await removal(() => doDelete.click()), 'doomed, agreed').toBe(200);
			await expect(toast(`已删除 ${doomed.id}`)).toHaveCount(1);
			await expect(row(memberPage, doomed.id)).toHaveCount(0);
			expect(await status(doomed.id), 'doomed deleted').toBe(404);
			memberCheck();
		} finally {
			await context.close();
		}
	} finally {
		await cleanUp(api, rows);
	}
	check(0);
});
