import { expect, type Page } from '@playwright/test';
import * as fs from 'node:fs';
import { admin, openAuthenticatedPage, test, type Admin } from './ocu-auth';
import {
	addGroup,
	addLlm,
	addMember,
	cleanUp,
	collectErrors,
	createAgent,
	MODEL_CLIENT_LOG,
	offerLlms,
	openMemberContext,
	publishLlm,
	runPrefix,
	searchBox
} from './agent-fixtures';

// The publish switch of the agent editor (openspec/changes/webui-agent-center, task 20.3).
// A member publishes their own agent on a public LLM row from its editor, in zh-CN; on a second
// agent shared with a group, the switch and the 访问 dialog write the same grants (20B). A
// published create on a private LLM row is refused and stores nothing (23.1); so is a published save
// on the edit page, whose dialog names a knowledge base by the agent's own data (23.3).
process.env.SEED_EMAIL ??= 'admin@harness.local';
process.env.SEED_PASSWORD ??= 'harness-admin-pw';
const BASE_URL = process.env.BASE_URL ?? 'http://localhost:5173';
const evidence = '.run/ui-evidence';
fs.mkdirSync(evidence, { recursive: true });

type Grant = { principal_type: string; principal_id: string; permission: string };

// Rows carry more fields than these three: compare sorted triples.
async function storedGrants(api: Admin, id: string) {
	const response = await api.request.get(`/api/v1/models/model?id=${encodeURIComponent(id)}`, {
		headers: api.headers
	});
	expect(response.status(), id).toBe(200);
	const grants: Grant[] = (await response.json()).access_grants ?? [];
	return grants.map((g) => `${g.principal_type}:${g.principal_id}:${g.permission}`).sort();
}

async function openEditor(page: Page, agent: { id: string; name: string }) {
	await page.goto(`/workspace/models/edit?id=${encodeURIComponent(agent.id)}`);
	// The edit page sends a missing or unwritable row back to the list: the name proves it opened.
	await expect(page.getByPlaceholder('模型名称')).toHaveValue(agent.name);
}

// The refusal dialog's entries in order, each as its kind, name and reason.
async function expectRefusal(page: Page, entries: [string, string, string][]) {
	const entry = page.locator('[data-cy="publish-blocked-entry"]');
	await expect(entry).toHaveCount(entries.length);
	for (const [index, [kind, name, reason]] of entries.entries()) {
		const field = (key: string) => entry.nth(index).locator(`[data-cy="publish-blocked-${key}"]`);
		await expect(field('kind')).toHaveText(kind);
		await expect(field('name')).toHaveText(name);
		await expect(field('reason')).toHaveText(reason);
	}
}

// The editor refuses with a toast, and sends nothing, when it has lost the base model.
async function save(page: Page) {
	const updated = page.waitForResponse(
		(response) => new URL(response.url()).pathname === '/api/v1/models/model/update'
	);
	const dropped = page
		.getByText('基础模型为必填项。', { exact: true })
		.waitFor()
		.then(() => {
			throw new Error('the editor dropped the base model');
		});
	await page.getByRole('button', { name: '保存并更新', exact: true }).click();
	expect((await Promise.race([updated, dropped])).status()).toBe(200);
	await expect(page).toHaveURL(`${BASE_URL}/workspace/models`);
}

test('agent publish: a member publishes from the editor, beside the access dialog', async ({
	page,
	browser
}) => {
	// The edit route compiles cold in a CI shard.
	test.setTimeout(120_000);
	const check = collectErrors(page);
	await openAuthenticatedPage(page);
	const api = await admin(page);
	const prefix = runPrefix('agent-publish');
	console.log(`run prefix: ${prefix}`);
	const llm = `${prefix}-llm`;
	const privateLlm = `${prefix}-private`;
	const agent = { id: `${prefix}-own`, name: `${prefix} own`, baseModelId: llm };
	const rows = {
		agents: [] as string[],
		llms: [] as string[],
		groups: [] as string[],
		userId: undefined as string | undefined,
		deleted: [] as string[]
	};
	try {
		// The baseline stack serves no model: the public row alone satisfies the publish rule.
		await publishLlm(api, llm);
		rows.llms.push(llm);
		await addLlm(api, privateLlm, []);
		rows.llms.push(privateLlm);
		const groupId = await addGroup(api, prefix);
		rows.groups.push(groupId);
		const groupRead = `group:${groupId}:read`;
		// The member need not belong to the group: the grant filter checks only allow_groups.
		const grouped = {
			id: `${prefix}-grouped`,
			name: `${prefix} grouped`,
			baseModelId: llm,
			grants: [{ principal_type: 'group', principal_id: groupId, permission: 'read' }]
		};
		const member = await addMember(api, prefix);
		rows.userId = member.id;
		const context = await openMemberContext(browser, member);
		try {
			await context.addInitScript(() => localStorage.setItem('locale', 'zh-CN'));
			const memberPage = await context.newPage();
			const memberCheck = collectErrors(memberPage, [
				{ status: 400, path: '/api/v1/models/create', times: 1 },
				{ status: 400, path: '/api/v1/models/model/update', times: 1 }
			]);
			await offerLlms(memberPage, [privateLlm]);
			// admin() reads the token from a page at the app's origin.
			await memberPage.goto('/workspace/models');
			await expect(searchBox(memberPage)).toBeVisible();
			const own = await admin(memberPage);
			await createAgent(own, agent);
			rows.agents.push(agent.id);
			await createAgent(own, grouped);
			rows.agents.push(grouped.id);

			const toggle = memberPage.getByRole('switch', { name: '发布', exact: true });
			const access = memberPage.getByRole('button', { name: '访问', exact: true });
			await openEditor(memberPage, agent);
			// Hard: the red run stops here, before any click on a switch that may not exist.
			await expect(toggle).toBeVisible();
			await expect(access).toBeVisible();
			await expect(toggle).toHaveAttribute('aria-checked', 'false');
			await toggle.click();
			await expect(toggle).toHaveAttribute('aria-checked', 'true');
			// Transitions finish first: the picture shows the switch on.
			await memberPage.screenshot({
				path: `${evidence}/agent-publish.png`,
				animations: 'disabled'
			});
			await save(memberPage);
			expect(await storedGrants(own, agent.id)).toEqual(['user:*:read']);

			await openEditor(memberPage, agent);
			await expect(toggle).toHaveAttribute('aria-checked', 'true');
			await toggle.click();
			await expect(toggle).toHaveAttribute('aria-checked', 'false');
			await save(memberPage);
			expect(await storedGrants(own, agent.id)).toEqual([]);

			// (1) The group grant alone: not published.
			await openEditor(memberPage, grouped);
			await expect(access).toBeVisible();
			await expect(toggle).toHaveAttribute('aria-checked', 'false');
			// (2) 公共 in the dialog; a missing option fails here rather than waiting out the test.
			// The dialog has no save button: a choice is written to the editor's grants at once.
			const dialog = memberPage.getByRole('dialog');
			const visibility = dialog.locator('select#models');
			await access.click();
			await expect(visibility.locator('option[value="public"]')).toHaveCount(1);
			await visibility.selectOption('public');
			await expect(visibility).toHaveValue('public');
			await memberPage.screenshot({
				path: `${evidence}/agent-publish-dialog.png`,
				animations: 'disabled'
			});
			// (3) Closed: the switch follows the grants the dialog wrote.
			await memberPage.keyboard.press('Escape');
			await expect(dialog).toBeHidden();
			await expect(toggle).toHaveAttribute('aria-checked', 'true');
			// (4) The dialog renders only while open: reopened, it shows what the switch wrote.
			await toggle.click();
			await expect(toggle).toHaveAttribute('aria-checked', 'false');
			await access.click();
			await expect(visibility).toHaveValue('private');
			await memberPage.keyboard.press('Escape');
			await expect(dialog).toBeHidden();
			// (5) On and saved: the group grant is kept beside the wildcard.
			await toggle.click();
			await expect(toggle).toHaveAttribute('aria-checked', 'true');
			await save(memberPage);
			expect(await storedGrants(own, grouped.id)).toEqual([groupRead, 'user:*:read'].sort());
			// (6) Off and saved: the group grant alone is left.
			await openEditor(memberPage, grouped);
			await expect(toggle).toHaveAttribute('aria-checked', 'true');
			await toggle.click();
			await expect(toggle).toHaveAttribute('aria-checked', 'false');
			await save(memberPage);
			expect(await storedGrants(own, grouped.id)).toEqual([groupRead]);

			// (7) A published create on the private row: refused, nothing stored; the dialog lists the
			// row by its id (the member does not own it), and no raw [object Object] toast shows.
			const refusedId = `${prefix}-new`;
			rows.agents.push(refusedId);
			rows.deleted.push(refusedId);
			await memberPage.goto('/workspace/models/create');
			await memberPage.getByPlaceholder('模型名称').fill(`${prefix} new`);
			await memberPage.locator('#model-selector-workspace-base-model-button').click();
			// Without the stub the option is absent: fail here, so that the cleanup still runs in time.
			const option = memberPage.locator(`[role="option"][data-value="${privateLlm}"]`);
			await expect(option).toBeVisible();
			await option.click();
			await toggle.click();
			await expect(toggle).toHaveAttribute('aria-checked', 'true');
			const created = memberPage.waitForResponse(
				(response) => new URL(response.url()).pathname === '/api/v1/models/create'
			);
			// The client logs the body after reading it, later than the answer's headers.
			const logged = memberPage.waitForEvent(
				'console',
				(message) => message.type() === 'error' && message.text() === MODEL_CLIENT_LOG
			);
			await memberPage.getByRole('button', { name: '保存并创建', exact: true }).click();
			const response = await created;
			expect(response.status()).toBe(400);
			const { message } = (await response.json()).detail;
			await logged;
			await expectRefusal(memberPage, [['大模型', privateLlm, '未发布']]);
			await expect(memberPage.getByText('以下内容公开后，才能发布此智能体')).toBeVisible();
			// The owner decided the dialog lists the entries and not the server's message.
			expect(message).toMatch(/\S/);
			await expect(dialog).not.toContainText(message);
			// svelte-sonner renders each toast as [data-sonner-toast]; the create page's catch ran.
			const rawToast = memberPage.locator('[data-sonner-toast]', { hasText: '[object Object]' });
			await expect(rawToast).toHaveCount(0);
			await memberPage.screenshot({ path: `${evidence}/agent-publish-refused.png` });
			const close = memberPage.locator('[data-cy="publish-blocked-close"]');
			await expect(close).toBeVisible();
			await close.click();
			await expect(memberPage.locator('[data-cy="publish-blocked-list"]')).toHaveCount(0);
			await expect(memberPage).toHaveURL(`${BASE_URL}/workspace/models/create`);
			await expect(memberPage.getByPlaceholder('模型名称')).toHaveValue(`${prefix} new`);
			await expect(
				memberPage.getByRole('button', { name: '保存并创建', exact: true })
			).toBeEnabled();
			const stored = await api.request.get(
				`/api/v1/models/model?id=${encodeURIComponent(refusedId)}`,
				{ headers: api.headers }
			);
			expect(stored.status(), refusedId).toBe(404);

			// (8) A published save of an existing agent on the private row: refused, grants kept; the
			// dialog names the missing knowledge base by the agent's own data (the refusal has no name).
			// The knowledge item is a reference without a row: an unpublished create runs no rule.
			const edited = {
				id: `${prefix}-edited`,
				name: `${prefix} edited`,
				baseModelId: privateLlm,
				meta: {
					knowledge: [{ id: `${prefix}-kb`, name: `${prefix} handbook`, type: 'collection' }]
				}
			};
			await createAgent(own, edited);
			rows.agents.push(edited.id);
			await openEditor(memberPage, edited);
			await expect(toggle).toHaveAttribute('aria-checked', 'false');
			await toggle.click();
			await expect(toggle).toHaveAttribute('aria-checked', 'true');
			const updated = memberPage.waitForResponse(
				(response) => new URL(response.url()).pathname === '/api/v1/models/model/update'
			);
			const update = memberPage.getByRole('button', { name: '保存并更新', exact: true });
			await update.click();
			expect((await updated).status()).toBe(400);
			await expectRefusal(memberPage, [
				['大模型', privateLlm, '未发布'],
				['知识库', `${prefix} handbook`, '不存在']
			]);
			await memberPage.keyboard.press('Escape');
			await expect(memberPage.locator('[data-cy="publish-blocked-list"]')).toHaveCount(0);
			await expect(memberPage).toHaveURL(
				`${BASE_URL}/workspace/models/edit?id=${encodeURIComponent(edited.id)}`
			);
			expect(await storedGrants(own, edited.id)).toEqual([]);
			// Hard: a click on a disabled button waits out the test's timeout and the cleanup with it.
			await expect(update).toBeEnabled();
			await toggle.click();
			await expect(toggle).toHaveAttribute('aria-checked', 'false');
			await save(memberPage);
			// The list page's /api/models handler finishes before the close disposes its response.
			await memberPage.unrouteAll({ behavior: 'wait' });
			memberCheck();
		} finally {
			await context.close();
		}
	} finally {
		await cleanUp(api, rows);
	}
	check(0);
});
