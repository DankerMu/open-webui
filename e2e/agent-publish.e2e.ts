import { expect, type Page } from '@playwright/test';
import * as fs from 'node:fs';
import { admin, openAuthenticatedPage, test, type Admin } from './ocu-auth';
import {
	addMember,
	cleanUp,
	collectErrors,
	createAgent,
	openMemberContext,
	publishLlm,
	runPrefix,
	searchBox
} from './agent-fixtures';

// The publish switch of the agent editor (openspec/changes/webui-agent-center, task 20.3, 20A).
// A member publishes their own agent on a public LLM row from its editor, in zh-CN.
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

test('agent publish: a member publishes their own agent from the editor', async ({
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
	const agent = { id: `${prefix}-own`, name: `${prefix} own`, baseModelId: llm };
	const rows = {
		agents: [] as string[],
		llms: [] as string[],
		userId: undefined as string | undefined
	};
	try {
		// The baseline stack serves no model: the public row alone satisfies the publish rule.
		await publishLlm(api, llm);
		rows.llms.push(llm);
		const member = await addMember(api, prefix);
		rows.userId = member.id;
		const context = await openMemberContext(browser, member);
		try {
			await context.addInitScript(() => localStorage.setItem('locale', 'zh-CN'));
			const memberPage = await context.newPage();
			const memberCheck = collectErrors(memberPage);
			// admin() reads the token from a page at the app's origin.
			await memberPage.goto('/workspace/models');
			await expect(searchBox(memberPage)).toBeVisible();
			const own = await admin(memberPage);
			await createAgent(own, agent);
			rows.agents.push(agent.id);

			const toggle = memberPage.getByRole('switch', { name: '发布', exact: true });
			await openEditor(memberPage, agent);
			// Hard: the red run stops here, before any click on a switch that may not exist.
			await expect(toggle).toBeVisible();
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
			memberCheck(0);
		} finally {
			await context.close();
		}
	} finally {
		await cleanUp(api, rows);
	}
	check(0);
});
