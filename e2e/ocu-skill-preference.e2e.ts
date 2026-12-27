import { expect, type Page } from '@playwright/test';
import { addMember, cleanUp, collectErrors, openMemberContext, runPrefix } from './agent-fixtures';
import { admin, post, test } from './ocu-auth';
import { evidence } from './ocu-fixtures';
import { hold } from './chat-send-fixtures';
import {
	INVOICE,
	INVOICE_FIXTURE,
	SKILLS_PATH,
	byCy,
	openInChinese,
	openReader,
	removeQuietly,
	uploadRaw
} from './ocu-skill-fixtures';

const path = SKILLS_PATH + '/' + INVOICE;
const toggle = path + '/toggle';
const center = '/api/v1/skill-center/';
const card = (page: Page) => page.locator('#skill-item-uploaded-' + INVOICE);
const preference = (page: Page) => card(page).getByRole('switch', { name: INVOICE, exact: true });

async function stored(page: Page) {
	const response = await page.request.get(center);
	expect(response.status()).toBe(200);
	return (await response.json()).items.find((item: { key: string }) => item.key === INVOICE);
}

async function beforeAdding(page: Page) {
	const check = collectErrors(page, [{ path: toggle, status: 404, times: 1, clientLog: false }]);
	await page.goto('/workspace/skills');
	const row = card(page);
	const control = preference(page);
	const requests: string[] = [];
	page.on('request', (request) => {
		if (
			request.method() === 'PUT' ||
			(request.method() === 'POST' && new URL(request.url()).pathname === toggle)
		)
			requests.push(request.postData()!);
	});
	await expect(control).toBeChecked();
	await expect(row.getByText('不可用', { exact: true })).toBeVisible();
	await expect(row.getByText('未添加', { exact: true })).toBeVisible();
	await expect(row.getByText('只读', { exact: true })).toBeVisible();
	await page.route(
		'**' + toggle,
		(route) => route.fulfill({ status: 404, json: { detail: '本次切换被拒绝' } }),
		{ times: 1 }
	);
	await control.click();
	await expect(page.getByText('本次切换被拒绝')).toBeVisible();
	await expect(control).toBeChecked();
	await expect(control).toBeEnabled();
	expect(await stored(page)).toMatchObject({ added: false, disabled: false, enabled: false });
	await expect(page.getByText('本次切换被拒绝')).toBeHidden();
	const pause = await hold(page, toggle, 'POST');
	try {
		await control.dblclick();
		await pause.reached;
		await expect(control).toBeDisabled();
		await control.dispatchEvent('keydown', { key: ' ' });
	} finally {
		pause.release();
	}
	await expect(row.getByText('已禁用', { exact: true })).toBeVisible();
	await expect(row.getByText('未添加', { exact: true })).toBeVisible();
	await expect(control).not.toBeChecked();
	await page.screenshot({ path: evidence + '/skill-personal-switch.png', animations: 'disabled' });
	const answer = page.waitForResponse('**' + toggle);
	await control.click();
	expect(await (await answer).json()).toMatchObject({ name: INVOICE, enabled: false });
	await expect(row.getByText('已禁用', { exact: true })).toHaveCount(0);
	await expect(control).toBeChecked();
	await expect(row.getByText('不可用', { exact: true })).toBeVisible();
	expect(await stored(page)).toMatchObject({ added: false, disabled: false, enabled: false });
	expect(requests.map((body) => JSON.parse(body))).toEqual([
		{ enabled: false },
		{ enabled: false },
		{ enabled: true }
	]);
	await row.getByRole('button', { name: '添加', exact: true }).click();
	await expect(row.getByText('可用', { exact: true })).toBeVisible();
	await control.click();
	await expect(row.getByText('已禁用', { exact: true })).toBeVisible();
	expect(await stored(page)).toMatchObject({ added: true, disabled: true, enabled: false });
	check();
}

async function afterLogin(page: Page) {
	const check = collectErrors(page);
	await page.goto('/workspace/skills');
	const control = preference(page);
	await expect(control).not.toBeChecked();
	await expect(card(page).getByText('已禁用', { exact: true })).toBeVisible();
	const origin = await page.evaluate(() => performance.timeOrigin);
	for (const enabled of [false, true]) {
		if (enabled) {
			await control.click();
			await expect(card(page).getByText('可用', { exact: true })).toBeVisible();
		}
		await page.locator('a[href="/"][aria-label="新对话"]:visible').first().click();
		await page.locator('#chat-input').click();
		const list = page.waitForResponse('**' + SKILLS_PATH + '/');
		await page.keyboard.type('/');
		expect(await (await list).json()).toContainEqual(
			expect.objectContaining({ name: INVOICE, enabled })
		);
		await expect(byCy(page, 'ocu-skills-slash-' + INVOICE)).toHaveCount(enabled ? 1 : 0);
		await page.keyboard.press('Escape');
		await page.locator('a[href="/workspace"]:visible').first().click();
		await expect(control).toBeChecked({ checked: enabled });
	}
	expect(await page.evaluate(() => performance.timeOrigin)).toBe(origin);
	check(0);
}

test('a reader sets the personal switch independently of adding, then signs in again', async ({
	page,
	browser
}) => {
	test.setTimeout(120_000);
	const check = collectErrors(page);
	await openInChinese(page);
	const api = await admin(page);
	const member = await addMember(api, runPrefix('switch'), '技能读者');
	try {
		await uploadRaw(api, INVOICE_FIXTURE);
		await post(api, path + '/display-name', { display_name: '发票助手' });
		await post(api, path + '/access', {
			access_grants: [{ principal_type: 'user', principal_id: member.id, permission: 'read' }]
		});
		for (const exercise of [beforeAdding, afterLogin]) {
			const session = await openMemberContext(browser, member);
			try {
				await exercise(await openReader(session));
				expect(await stored(page)).toMatchObject({ added: false, disabled: false, enabled: true });
			} finally {
				await session.close();
			}
		}
	} finally {
		try {
			await removeQuietly(api, path);
		} finally {
			await cleanUp(api, { userId: member.id });
		}
	}
	check(0);
});
