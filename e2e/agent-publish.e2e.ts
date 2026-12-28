import { expect, type Page } from '@playwright/test';
import * as fs from 'node:fs';
import { admin, openAuthenticatedPage, post, test, type Admin } from './ocu-auth';
import {
	addGroup,
	addKnowledge,
	addLlm,
	addMember,
	addSkill,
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

// The publish switch of the agent editor (openspec/changes/archive/2026-12-18-webui-agent-center, task 20.3).
// A member publishes their own agent on a public LLM row from its editor, in zh-CN; on a second
// agent shared with a group, the switch and the 访问 dialog write the same grants (20B). A
// published create on a private LLM row is refused and stores nothing (23.1); so is a published save
// on the edit page, whose dialog names a knowledge base by the agent's own data (23.3), and one
// on the member's own and another's private Skill and the member's knowledge base (24.1), where
// 一并发布 publishes the member's own and the repeated save lists the other's alone; on the
// member's own alone, 一并发布 publishes both and then the agent (24.2). Unpublishing an agent a
// published team lists asks first (25.3).
process.env.SEED_EMAIL ??= 'admin@harness.local';
process.env.SEED_PASSWORD ??= 'harness-admin-pw';
const BASE_URL = process.env.BASE_URL ?? 'http://localhost:5173';
const evidence = '.run/ui-evidence';
fs.mkdirSync(evidence, { recursive: true });

type Grant = { principal_type: string; principal_id: string; permission: string };

const modelPath = (id: string) => `/api/v1/models/model?id=${encodeURIComponent(id)}`;

// A row as `api` reads it.
async function stored(api: Admin, path: string) {
	const response = await api.request.get(path, { headers: api.headers });
	expect(response.status(), path).toBe(200);
	return response.json();
}

// Rows carry more fields than these three: compare sorted triples.
const grantTriples = (grants: Grant[] | undefined) =>
	(grants ?? []).map((g) => `${g.principal_type}:${g.principal_id}:${g.permission}`).sort();

async function openEditor(page: Page, agent: { id: string; name: string }) {
	await page.goto(`/workspace/models/edit?id=${encodeURIComponent(agent.id)}`);
	// The edit page sends a missing or unwritable row back to the list: the name proves it opened.
	await expect(page.getByPlaceholder('智能体名称')).toHaveValue(agent.name);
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

// The status of the agent update a click sends.
async function updateStatus(page: Page, click: () => Promise<void>) {
	const updated = page.waitForResponse(
		(response) => new URL(response.url()).pathname === '/api/v1/models/model/update'
	);
	await click();
	return (await updated).status();
}

// The editor refuses with a toast, and sends nothing, when it has lost the base model.
async function save(page: Page) {
	const updated = page.waitForResponse(
		(response) => new URL(response.url()).pathname === '/api/v1/models/model/update'
	);
	const dropped = page
		.getByText('大模型为必填项。', { exact: true })
		.waitFor()
		.then(() => {
			throw new Error('the editor dropped the base model');
		});
	await page.getByRole('button', { name: '保存并更新', exact: true }).click();
	expect((await Promise.race([updated, dropped])).status()).toBe(200);
	await expect(page).toHaveURL(`${BASE_URL}/workspace/models`);
}

type Run = {
	api: Admin;
	own: Admin;
	memberPage: Page;
	prefix: string;
	llm: string;
	groupId: string;
	rows: { agents: string[]; knowledge: string[]; skills: string[] };
};

/**
 * (9) A published save on the member's own Skill, the administrator's private Skill and the
 * member's knowledge base: refused in the stored order; an owned entry by the server's name, the
 * other by its id. 一并发布 makes the member's own two public, the group grant kept; the repeated
 * save is refused on the other's Skill alone. Saved unpublished, the editor keeps the Skill it
 * cannot list.
 */
async function refusedOnDependencies(run: Run) {
	const { api, own, memberPage, prefix, rows } = run;
	const groupRead = { principal_type: 'group', principal_id: run.groupId, permission: 'read' };
	const knowledgeId = await addKnowledge(own, `${prefix} kb`, [groupRead]);
	rows.knowledge.push(knowledgeId);
	const skill = { id: `${prefix}-skill`, name: `${prefix} skill` };
	await addSkill(own, skill);
	rows.skills.push(skill.id);
	const foreign = { id: `${prefix}-foreign`, name: `${prefix} foreign` };
	await addSkill(api, foreign);
	rows.skills.push(foreign.id);
	const detail = '/api/v1/skills/id/' + skill.id;
	const access = detail + '/access/update';
	const initial = await post(api, access, { access_grants: [groupRead] });
	expect(grantTriples(initial.access_grants)).toEqual([`group:${run.groupId}:read`]);
	const bound = { id: knowledgeId, name: `${prefix} kb bound`, type: 'collection' };
	const together = {
		id: `${prefix}-together`,
		name: `${prefix} together`,
		baseModelId: run.llm,
		meta: { skillIds: [skill.id, foreign.id], knowledge: [bound] }
	};
	await createAgent(own, together);
	rows.agents.push(together.id);

	const toggle = memberPage.getByRole('switch', { name: '发布', exact: true });
	await openEditor(memberPage, together);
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
		['技能', skill.name, '未发布'],
		['技能', foreign.id, '未发布'],
		['知识库', `${prefix} kb`, '未发布']
	]);
	// Scoped: the editor behind the dialog renders the bound Skill as a checkbox of the same name.
	const refusal = memberPage.getByRole('dialog');
	await expect(refusal.locator('[data-cy="publish-blocked-list"]')).toBeVisible();
	const boxes = [skill.name, `${prefix} kb`].map((name) =>
		refusal.getByRole('checkbox', { name, exact: true })
	);
	for (const box of boxes) await expect(box).toBeVisible();
	await expect(refusal.getByRole('checkbox', { name: foreign.id, exact: true })).toHaveCount(0);
	for (const box of boxes) {
		await box.click();
		await expect(box).toHaveAttribute('aria-checked', 'true');
	}
	await memberPage.screenshot({
		path: `${evidence}/agent-publish-together.png`,
		animations: 'disabled'
	});
	// Replace the group after the author has confirmed the selection but before
	// their POST reaches the server. Replaying a grant snapshot would undo this.
	const recipient = (await stored(api, '/api/v1/skills/id/' + foreign.id)).user_id;
	const named = { principal_type: 'user', principal_id: recipient, permission: 'read' };
	const requests: string[] = [];
	memberPage.on('request', (request) => {
		const path = new URL(request.url()).pathname;
		if (path === detail || path === access) requests.push(request.method() + ' ' + path);
	});
	await memberPage.route(
		'**' + access,
		async (route) => {
			try {
				const latest = await post(api, access, { access_grants: [named] });
				expect(grantTriples(latest.access_grants)).toEqual([`user:${recipient}:read`]);
			} finally {
				await route.continue();
			}
		},
		{ times: 1 }
	);
	const published = memberPage.waitForResponse('**' + access);
	const publish = refusal.getByRole('button', { name: '一并发布', exact: true });
	expect(await updateStatus(memberPage, () => publish.click())).toBe(400);
	expect((await published).request().postDataJSON()).toEqual({ published: true });
	expect(requests).toEqual(['POST ' + access]);
	await expectRefusal(memberPage, [['技能', foreign.id, '未发布']]);
	await expect(refusal.getByRole('checkbox')).toHaveCount(0);
	await expect(publish).toHaveCount(0);
	await memberPage.locator('[data-cy="publish-blocked-close"]').click();
	await expect(memberPage.locator('[data-cy="publish-blocked-list"]')).toHaveCount(0);
	expect(grantTriples((await stored(own, modelPath(together.id))).access_grants)).toEqual([]);
	const knowledge = await stored(api, `/api/v1/knowledge/${knowledgeId}`);
	expect(grantTriples(knowledge.access_grants)).toEqual([
		`group:${run.groupId}:read`,
		'user:*:read'
	]);
	const skillGrants = async (id: string) =>
		grantTriples((await stored(api, `/api/v1/skills/id/${id}`)).access_grants);
	expect(await skillGrants(skill.id)).toEqual(['user:*:read', `user:${recipient}:read`].sort());
	expect(await skillGrants(foreign.id)).toEqual([]);
	// Hard: a click on a disabled button waits out the test's timeout and the cleanup with it.
	await expect(update).toBeEnabled();
	await toggle.click();
	await expect(toggle).toHaveAttribute('aria-checked', 'false');
	await save(memberPage);
	const { meta } = await stored(own, modelPath(together.id));
	expect(meta.skillIds).toEqual([skill.id, foreign.id]);
	expect(meta.knowledge).toEqual([bound]);
}

/**
 * (10) A published save on the member's own private knowledge base and Skill alone: 一并发布 makes
 * both public, the repeated save publishes the agent and the edit page returns to the list.
 */
async function publishedTogether(run: Run) {
	const { api, own, memberPage, prefix, rows } = run;
	const knowledgeId = await addKnowledge(own, `${prefix} kb two`);
	rows.knowledge.push(knowledgeId);
	const skill = { id: `${prefix}-skill-two`, name: `${prefix} skill two` };
	await addSkill(own, skill);
	rows.skills.push(skill.id);
	const agent = {
		id: `${prefix}-published`,
		name: `${prefix} published`,
		baseModelId: run.llm,
		meta: {
			skillIds: [skill.id],
			knowledge: [{ id: knowledgeId, name: `${prefix} kb two`, type: 'collection' }]
		}
	};
	await createAgent(own, agent);
	rows.agents.push(agent.id);

	const toggle = memberPage.getByRole('switch', { name: '发布', exact: true });
	await openEditor(memberPage, agent);
	await expect(toggle).toHaveAttribute('aria-checked', 'false');
	await toggle.click();
	await expect(toggle).toHaveAttribute('aria-checked', 'true');
	const update = memberPage.getByRole('button', { name: '保存并更新', exact: true });
	expect(await updateStatus(memberPage, () => update.click())).toBe(400);
	await expectRefusal(memberPage, [
		['技能', skill.name, '未发布'],
		['知识库', `${prefix} kb two`, '未发布']
	]);
	const refusal = memberPage.getByRole('dialog');
	for (const name of [skill.name, `${prefix} kb two`]) {
		const box = refusal.getByRole('checkbox', { name, exact: true });
		await box.click();
		await expect(box).toHaveAttribute('aria-checked', 'true');
	}
	const publish = refusal.getByRole('button', { name: '一并发布', exact: true });
	expect(await updateStatus(memberPage, () => publish.click())).toBe(200);
	await expect(memberPage.locator('[data-cy="publish-blocked-list"]')).toHaveCount(0);
	await expect(memberPage).toHaveURL(`${BASE_URL}/workspace/models`);
	for (const [as, path] of [
		[own, modelPath(agent.id)],
		[api, `/api/v1/knowledge/${knowledgeId}`],
		[api, `/api/v1/skills/id/${skill.id}`]
	] as const)
		expect(grantTriples((await stored(as, path)).access_grants), path).toEqual(['user:*:read']);
}

/**
 * (11) Unpublishing an agent that a published team of the member lists: the save answers 409 and
 * the confirmation names the team as text. 保持发布 leaves the row published and the switch on;
 * 取消发布 repeats the save with the confirmation, which unpublishes the agent alone.
 */
async function confirmedUnpublish(run: Run) {
	const { own, memberPage, prefix, rows } = run;
	const listed = { id: `${prefix}-listed`, name: `${prefix} listed`, baseModelId: run.llm };
	await createAgent(own, { ...listed, published: true });
	rows.agents.push(listed.id);
	const team = { id: `${prefix}-team`, name: `${prefix} *team*` };
	const members = { team: { members: [listed.id] } };
	await createAgent(own, { ...team, baseModelId: run.llm, meta: members, published: true });
	rows.agents.push(team.id);

	const toggle = memberPage.getByRole('switch', { name: '发布', exact: true });
	const update = memberPage.getByRole('button', { name: '保存并更新', exact: true });
	const confirm = memberPage.getByRole('dialog', { name: '取消发布此智能体？', exact: true });
	const unpublish = async () => {
		await expect(toggle).toHaveAttribute('aria-checked', 'true');
		await toggle.click();
		await expect(toggle).toHaveAttribute('aria-checked', 'false');
		expect(await updateStatus(memberPage, () => update.click())).toBe(409);
		await expect(confirm).toBeVisible();
	};
	await openEditor(memberPage, listed);
	await unpublish();
	await expect(confirm.getByText('以下已发布的团队把它列为成员：', { exact: true })).toBeVisible();
	// Literal: through the markdown message the asterisks would become emphasis.
	expect(await confirm.textContent()).toContain(team.name);
	await expect(confirm.locator('[data-cy="publish-dependents"] li')).toHaveText([team.name]);
	const keep = confirm.getByRole('button', { name: '保持发布', exact: true });
	const agree = confirm.getByRole('button', { name: '取消发布', exact: true });
	await expect(keep).toBeVisible();
	await expect(agree).toBeVisible();
	await memberPage.screenshot({
		path: `${evidence}/agent-publish-dependents.png`,
		animations: 'disabled'
	});
	await keep.click();
	await expect(confirm).toHaveCount(0);
	await expect(toggle).toHaveAttribute('aria-checked', 'true');
	const grants = async (id: string) =>
		grantTriples((await stored(own, modelPath(id))).access_grants);
	expect(await grants(listed.id)).toEqual(['user:*:read']);
	// Hard: a click on a disabled button waits out the test's timeout and the cleanup with it.
	await expect(update).toBeEnabled();
	await unpublish();
	expect(await updateStatus(memberPage, () => agree.click())).toBe(200);
	await expect(memberPage).toHaveURL(`${BASE_URL}/workspace/models`);
	expect(await grants(listed.id)).toEqual([]);
	// Advisory: the server leaves the team published with a member no longer public.
	expect(await grants(team.id)).toEqual(['user:*:read']);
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
		knowledge: [] as string[],
		skills: [] as string[],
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
				{ status: 400, path: '/api/v1/models/model/update', times: 4 },
				{ status: 409, path: '/api/v1/models/model/update', times: 2 }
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
			expect(grantTriples((await stored(own, modelPath(agent.id))).access_grants)).toEqual([
				'user:*:read'
			]);

			await openEditor(memberPage, agent);
			await expect(toggle).toHaveAttribute('aria-checked', 'true');
			await toggle.click();
			await expect(toggle).toHaveAttribute('aria-checked', 'false');
			await save(memberPage);
			expect(grantTriples((await stored(own, modelPath(agent.id))).access_grants)).toEqual([]);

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
			expect(grantTriples((await stored(own, modelPath(grouped.id))).access_grants)).toEqual(
				[groupRead, 'user:*:read'].sort()
			);
			// (6) Off and saved: the group grant alone is left.
			await openEditor(memberPage, grouped);
			await expect(toggle).toHaveAttribute('aria-checked', 'true');
			await toggle.click();
			await expect(toggle).toHaveAttribute('aria-checked', 'false');
			await save(memberPage);
			expect(grantTriples((await stored(own, modelPath(grouped.id))).access_grants)).toEqual([
				groupRead
			]);

			// (7) A published create on the private row: refused, nothing stored; the dialog lists the
			// row by its id (the member does not own it), and no raw [object Object] toast shows.
			const refusedId = `${prefix}-new`;
			rows.agents.push(refusedId);
			rows.deleted.push(refusedId);
			await memberPage.goto('/workspace/models/create');
			await memberPage.getByPlaceholder('智能体名称').fill(`${prefix} new`);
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
			await expect(memberPage.getByPlaceholder('智能体名称')).toHaveValue(`${prefix} new`);
			await expect(
				memberPage.getByRole('button', { name: '保存并创建', exact: true })
			).toBeEnabled();
			const absent = await api.request.get(modelPath(refusedId), { headers: api.headers });
			expect(absent.status(), refusedId).toBe(404);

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
			expect(grantTriples((await stored(own, modelPath(edited.id))).access_grants)).toEqual([]);
			// Hard: a click on a disabled button waits out the test's timeout and the cleanup with it.
			await expect(update).toBeEnabled();
			await toggle.click();
			await expect(toggle).toHaveAttribute('aria-checked', 'false');
			await save(memberPage);
			await refusedOnDependencies({ api, own, memberPage, prefix, llm, groupId, rows });
			await publishedTogether({ api, own, memberPage, prefix, llm, groupId, rows });
			await confirmedUnpublish({ api, own, memberPage, prefix, llm, groupId, rows });
			// The list page's /api/models handler finishes before the close disposes its response.
			await memberPage.unrouteAll({ behavior: 'wait' });
			memberCheck();
		} finally {
			// A failure in mid-test skips the wait above. `ignoreErrors` makes a handler's error after the
			// unroute silent, and `allSettled` swallows the rejection of a page already closed, which,
			// thrown from a `finally`, would replace the test's own failure.
			await Promise.allSettled(
				context.pages().map((page) => page.unrouteAll({ behavior: 'ignoreErrors' }))
			);
			await context.close();
		}
	} finally {
		await cleanUp(api, rows);
	}
	check(0);
});
