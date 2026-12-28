import { expect, type Page } from '@playwright/test';
import { admin, post, test, type Admin } from './ocu-auth';
import {
	addGroup,
	addMember,
	addSkill,
	cleanUp,
	collectErrors,
	createAgent,
	expectListed,
	offerLlms,
	openMemberContext,
	publishLlm,
	runPrefix
} from './agent-fixtures';
import {
	adminScreenshot,
	archive,
	byCy,
	centerPath,
	disableWorkspace,
	openInChinese,
	pickPackage,
	SKILLS_PATH,
	skillRequests,
	storedModel,
	uploadRaw
} from './ocu-skill-fixtures';

const paths = {
	create: '/api/v1/models/create',
	edit: '/api/v1/models/model/update',
	card: '/api/v1/models/model/access/update'
};
type Entry = keyof typeof paths;
const entries = {
	create: 'create',
	edit: 'edit',
	card: 'card',
	foreign: 'edit',
	off: 'edit',
	native: 'card'
} as const;
type Scenario = keyof typeof entries;
const wildcard = { principal_type: 'user', principal_id: '*', permission: 'read' };
const groupRead = (id: string) => ({
	principal_type: 'group',
	principal_id: id,
	permission: 'read'
});

function grants(actual: unknown[], expected: object[]) {
	expect(actual).toHaveLength(expected.length);
	expect(actual).toEqual(expect.arrayContaining(expected.map((g) => expect.objectContaining(g))));
}

// Reads go through separate API requests so they never contribute to the browser write log.
async function packageGrants(api: Admin, key: string) {
	const res = await api.request.get(SKILLS_PATH + '/admin', { headers: api.headers });
	expect(res.status()).toBe(200);
	const row = (await res.json()).find((item: { name: string }) => item.name === key);
	expect(row).toBeDefined();
	return row.access_grants;
}

async function agentState(owner: Admin, id: string, exists = true) {
	const response = await storedModel(owner, id);
	expect(response.status()).toBe(exists ? 200 : 404);
	return exists ? response.json() : null;
}

async function newAgent(page: Page, id: string, model: string, key: string) {
	await page.goto('/workspace/models/create');
	await page.getByPlaceholder('智能体名称', { exact: true }).fill(id);
	await page.locator('#model-selector-workspace-base-model-button').click();
	await page.locator('[role="option"][data-value="' + model + '"]').click();
	await pickPackage(page, key, '可用', '发布样例');
	await page.getByRole('button', { name: '访问', exact: true }).click();
	const dialog = page.getByRole('dialog');
	await dialog.getByRole('button', { name: '添加访问' }).click();
	await dialog.getByRole('button', { name: new RegExp(id + '-group') }).click();
	await dialog.getByRole('button', { name: '添加', exact: true }).click();
	await expect(dialog).toHaveCount(1);
	await expect(dialog).toContainText(id + '-group');
	await expect(dialog.getByRole('combobox', { name: '访问级别' })).toHaveValue('read');
	await page.keyboard.press('Escape');
	await expect(dialog).toHaveCount(0);
}

const write = (page: Page, path: string) =>
	page.waitForResponse(
		(r) => r.request().method() === 'POST' && new URL(r.url()).pathname === path
	);

const cardSwitch = (page: Page, id: string) =>
	page.locator('#model-item-' + id).getByRole('switch', { name: '发布', exact: true });

async function publishFrom(page: Page, entry: Entry, id: string) {
	if (entry === 'card') {
		await page.goto('/workspace/models');
		await expectListed(page, id, [id]);
		const response = write(page, paths.card);
		await cardSwitch(page, id).click();
		return response;
	}
	if (entry === 'edit') {
		await page.goto('/workspace/models/edit?id=' + id);
		await expect(page.getByPlaceholder('智能体名称')).toHaveValue(id);
	}
	await page.getByRole('switch', { name: '发布', exact: true }).click();
	const response = write(page, paths[entry]);
	await page
		.getByRole('button', { name: entry === 'create' ? '保存并创建' : '保存并更新', exact: true })
		.click();
	return response;
}

function publication(scenario: Scenario, id: string, group: string) {
	const entry = entries[scenario];
	const key = id + '-skill';
	const native = scenario === 'native';
	const nativePath = '/api/v1/skills/id/' + key;
	const pack = SKILLS_PATH + '/' + key;
	return {
		id,
		key,
		entry,
		scenario,
		native,
		nativePath,
		action: paths[entry],
		model: id + '-base',
		owned: scenario !== 'foreign',
		pack,
		target: native ? nativePath + '/access/update' : pack + '/publish',
		named: groupRead(group),
		binding: native ? { skillIds: [key] } : { ocuSkills: [key] }
	};
}
type Publication = ReturnType<typeof publication>;

async function verifyRefusal(page: Page, owner: Admin, run: Publication) {
	const { entry, key, model, id, native, named, binding, owned } = run;
	const before = await agentState(owner, id, entry !== 'create');
	if (before) grants(before.access_grants, [named]);
	if (entry === 'create') await newAgent(page, id, model, key);
	const first = await publishFrom(page, entry, id);
	expect(first.status()).toBe(400);
	const sent = first.request().postDataJSON();
	expect(sent.id).toBe(id);
	grants(sent.access_grants, [named, wildcard]);
	if (entry !== 'card') expect(sent.meta).toMatchObject(binding);
	expect((await first.json()).detail).toEqual({
		code: 'agent_publish_blocked',
		message: expect.any(String),
		missing: [
			{
				agent_id: id,
				kind: native ? 'skill' : 'uploaded_skill',
				id: key,
				reason: 'unpublished',
				owned,
				...(owned ? { name: '发布样例' } : {})
			}
		]
	});
	expect(await agentState(owner, id, entry !== 'create')).toEqual(before);
	const title = !owned ? key : native ? '发布样例' : '发布样例 · ' + key;
	await expect(byCy(page, 'publish-blocked-name')).toHaveText([title]);
	await expect(byCy(page, 'publish-blocked-kind')).toHaveText([native ? '技能' : '上传的技能']);
	await expect(byCy(page, 'publish-blocked-reason')).toHaveText(['未发布']);
	return { sent, title, before };
}

async function roundTrip(page: Page, api: Admin, owner: Admin, run: Publication, groups: string[]) {
	const { id, key, model, scenario, target, action, native, nativePath, binding, named, owned } =
		run;
	const log: string[] = [];
	page.on('request', (request) => {
		const path = new URL(request.url()).pathname;
		if (request.method() === 'POST' && (Object.values(paths).includes(path) || path === target))
			log.push(path);
	});
	const calls = skillRequests(page, nativePath);

	const { sent, title, before } = await verifyRefusal(page, owner, run);
	const dialog = page.getByRole('dialog');
	const together = byCy(page, 'publish-blocked-together');
	if (!native) grants(await packageGrants(api, key), owned ? [named] : []);
	if (!owned || scenario === 'off') {
		await expect(dialog.getByRole('checkbox')).toHaveCount(0);
		await expect(together).toHaveCount(0);
		await expect(page.getByText('他人的私有标题', { exact: false })).toHaveCount(0);
		await adminScreenshot(page, 'agent-package-' + scenario);
		await byCy(page, 'publish-blocked-close').click();
		await expect(dialog).toHaveCount(0);
		expect(await agentState(owner, id)).toEqual(before);
		expect(log).toEqual([action]);
		if (scenario === 'off') expect(calls).toEqual([]);
		else {
			expect(calls).toContain('GET ' + centerPath);
			expect(calls.every((call) => call === 'GET ' + centerPath)).toBe(true);
		}
		return;
	}

	const box = dialog.getByRole('checkbox', {
		name: native ? title : '上传的技能 · ' + title,
		exact: true
	});
	await box.click();
	await expect(box).toBeChecked();
	await adminScreenshot(page, 'agent-package-' + scenario);
	if (native) {
		// Change the directed grant after the card's refusal. The editor control
		// in agent-publish.e2e.ts changes it even later, inside the outgoing POST.
		const next = await addGroup(api, id + '-next');
		groups.push(next);
		const replacement = groupRead(next);
		const latest = await post(api, target, { access_grants: [replacement] });
		grants(latest.access_grants, [replacement]);
		await retry(page, run, sent);
		const res = await api.request.get(nativePath, { headers: api.headers });
		expect(res.status()).toBe(200);
		grants((await res.json()).access_grants, [replacement, wildcard]);
	} else {
		await retry(page, run, sent);
		grants(await packageGrants(api, key), [named, wildcard]);
	}
	const stored = await agentState(owner, id);
	expect(stored).toMatchObject({ id, base_model_id: model, meta: binding });
	grants(stored.access_grants, [named, wildcard]);
	expect(log).toEqual([action, target, action]);
	expect(calls.filter((call) => call !== 'GET ' + centerPath)).toEqual(['POST ' + target]);
}

async function retry(page: Page, run: Publication, sent: object) {
	const { action, entry, id, key, native, target } = run;
	const receipt = write(page, target);
	const retried = write(page, action);
	await byCy(page, 'publish-blocked-together').click();
	const stored = await receipt;
	expect(stored.status()).toBe(200);
	expect(stored.request().postDataJSON()).toEqual({ published: true });
	if (native) expect((await stored.json()).id).toBe(key);
	else expect(await stored.json()).toEqual({ name: key, published: true });
	const second = await retried;
	expect(second.status()).toBe(200);
	expect(second.request().postDataJSON()).toEqual(sent);
	await expect(byCy(page, 'publish-blocked-list')).toHaveCount(0);
	if (entry !== 'card') await page.waitForURL('**/workspace/models');
	await expect(cardSwitch(page, id)).toBeChecked();
}

for (const scenario of Object.keys(entries) as Scenario[]) {
	test('agent publication and stored access: ' + scenario, async ({ page, browser }) => {
		const check = collectErrors(page);
		await openInChinese(page);
		const api = await admin(page);
		const id = runPrefix('pub');
		const member = await addMember(api, id);
		const llms: string[] = [],
			skills: string[] = [];
		let uploaded: string | undefined;
		let complete = false;
		const groups: string[] = [];
		try {
			const group = await addGroup(api, id);
			groups.push(group);
			const run = publication(scenario, id, group);
			const { key, native, pack, named, model, action, target } = run;
			await publishLlm(api, model);
			llms.push(model);
			await post(api, '/api/v1/groups/id/' + group + '/users/add', { user_ids: [member.id] });
			const session = await openMemberContext(browser, member);
			try {
				const author = await session.newPage();
				author.setDefaultTimeout(15_000);
				const errors = collectErrors(author, [{ status: 400, path: action, times: 1 }]);
				if (scenario === 'off') await disableWorkspace(author);
				await offerLlms(author, [model]);
				await openInChinese(author);
				const owner = await admin(author);

				if (native) {
					await addSkill(owner, { id: key, name: '发布样例' });
					skills.push(key);
					const initial = await post(api, target, {
						access_grants: [named]
					});
					grants(initial.access_grants, [named]);
				} else {
					const foreign = scenario === 'foreign';
					await uploadRaw(foreign ? api : owner, await archive(key, '授权核对'));
					uploaded = pack;
					await post(api, pack + '/display-name', {
						display_name: foreign ? '他人的私有标题' : '发布样例'
					});
					if (!foreign) await post(api, pack + '/access', { access_grants: [named] });
				}
				if (scenario !== 'create') {
					await createAgent(owner, {
						id,
						name: id,
						baseModelId: model,
						grants: [named],
						meta: run.binding
					});
				}
				await roundTrip(author, api, owner, run, groups);
				complete = true;
				errors();
			} finally {
				try {
					await Promise.all(session.pages().map((tab) => tab.unrouteAll({ behavior: 'wait' })));
				} finally {
					await session.close();
				}
			}
		} finally {
			try {
				if (uploaded) {
					const deleted = await api.request.delete(uploaded, { headers: api.headers });
					expect(deleted.status()).toBe(200);
					expect(await deleted.json()).toBe(true);
				}
			} finally {
				await cleanUp(api, {
					agents: [id],
					// Only an interrupted setup or a refused create can leave no agent.
					deleted: complete ? [] : [id],
					llms,
					groups,
					skills,
					userId: member.id
				});
			}
		}
		check(0);
	});
}
