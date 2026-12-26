import { expect, type Page } from '@playwright/test';
import JSZip from 'jszip';
import { createHash } from 'node:crypto';
import { addMember, cleanUp, collectErrors, openMemberContext, runPrefix } from './agent-fixtures';
import { admin, post, test } from './ocu-auth';
import { evidence } from './ocu-fixtures';
import {
	byCy,
	INVOICE,
	INVOICE_FIXTURE,
	openInChinese,
	removeQuietly,
	SKILLS_PATH,
	UPLOAD_PATH,
	uploadRaw
} from './ocu-skill-fixtures';

const start = (page: Page) => page.getByRole('button', { name: '上传脚本包', exact: true });
const input = (page: Page) => byCy(page, 'ocu-skills-upload');
const center = '/api/v1/skill-center/';
const digest = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');

async function archive(name: string, description: string) {
	return new JSZip()
		.file('SKILL.md', `---\nname: ${name}\ndescription: ${description}\n---\n# Instructions`)
		.generateAsync({ type: 'nodebuffer' });
}

async function send(editor: Page, data: Buffer | string, status: number, expected: string) {
	const response = editor.waitForResponse('**' + UPLOAD_PATH);
	const picker = input(editor);
	if (status === 413) {
		// Build the oversized body in Chromium instead of passing it over Playwright's 50 MiB pipe.
		await picker.evaluate((el: HTMLInputElement) => {
			const files = new DataTransfer();
			files.items.add(new File([new Uint8Array(50 * 1024 * 1024 + 1)], 'large.zip'));
			el.files = files.files;
			el.dispatchEvent(new Event('change'));
		});
	} else {
		await picker.setInputFiles(
			typeof data === 'string'
				? data
				: {
						name: 'plan.zip',
						mimeType: 'application/zip',
						buffer: data
					}
		);
	}
	const reply = await response;
	expect(reply.status()).toBe(status);
	expect(reply.request().headers()['content-type']).toBe('application/zip');
	if (status === 200) {
		// Chromium omits file-backed POST data from the trace. Verify the stored bytes instead.
		const original = await editor.request.get(SKILLS_PATH + '/' + expected + '/download');
		expect(original.status()).toBe(200);
		expect(await original.body()).toEqual(data);
		await expect(picker).toHaveCount(0);
	} else {
		// Chromium can evict a file POST's response from its inspector cache.
		await expect(byCy(editor, 'ocu-skills-upload-error')).toHaveText(expected);
		await expect(picker).toBeEnabled();
	}
}

test('an employee uploads and replaces a private ZIP without losing grants or preferences', async ({
	page,
	browser
}) => {
	test.setTimeout(120_000);
	const check = collectErrors(page);
	await openInChinese(page);
	const api = await admin(page);
	const name = runPrefix('plan');
	const member = await addMember(api, name);
	const path = SKILLS_PATH + '/' + name;
	const managed = async () => {
		const list = await api.request.get(SKILLS_PATH + '/admin', { headers: api.headers });
		expect(list.status()).toBe(200);
		return (await list.json()).find((row: { name: string }) => row.name === name);
	};
	try {
		await uploadRaw(api, INVOICE_FIXTURE);
		const context = await openMemberContext(browser, member);
		try {
			await context.addInitScript(() => localStorage.setItem('locale', 'zh-CN'));
			const editor = await context.newPage();
			const errors = collectErrors(
				editor,
				[400, 409, 413].map((status) => ({
					path: UPLOAD_PATH,
					status,
					times: 1,
					clientLog: false
				}))
			);
			const total = editor.locator('[data-workspace-tab="skills"] span').nth(1);
			const card = editor.locator('#skill-item-uploaded-' + name);
			await editor.goto('/workspace/skills');
			const employee = await admin(editor);
			const before = (await (await editor.request.get(center)).json()).total;
			await expect(total).toHaveText(String(before));
			const origin = await editor.evaluate(() => performance.timeOrigin);
			await expect(start(editor)).toBeEnabled();
			await editor.getByRole('textbox', { name: '搜索技能' }).fill('明年计划');
			await expect(editor.getByText('没有找到技能')).toBeVisible();
			await start(editor).click();
			const dialog = editor.getByRole('dialog');
			for (const text of ['默认私有', '未经审核', '新建沙箱', '重建', '60–420', '同名']) {
				await expect(dialog).toContainText(text);
			}
			await editor.screenshot({ path: evidence + '/skill-upload.png', animations: 'disabled' });
			const first = await archive(name, '第一版计划');
			await send(editor, first, 200, name);
			await expect(card).toContainText('第一版计划');
			await expect(card).toContainText('未发布');
			await expect(total).toHaveText(String(before + 1));
			expect(await managed()).toMatchObject({
				created_by: member.id,
				access_grants: [],
				zip_sha256: digest(first)
			});
			const grant = { principal_type: 'user', principal_id: member.id, permission: 'read' };
			await post(api, path + '/display-name', { display_name: '每周计划' });
			await post(api, path + '/access', { access_grants: [grant] });
			await post(employee, path + '/publish', { published: true });
			await post(employee, path + '/toggle', { enabled: false });
			const saved = await managed();
			expect(saved.access_grants).toContainEqual(grant);
			expect(saved.access_grants).toContainEqual({ ...grant, principal_id: '*' });
			await start(editor).click();
			for (const [file, status, detail] of [
				[INVOICE_FIXTURE, 409, "skill 'invoice-builder' already exists"],
				[
					Buffer.from('not a zip'),
					400,
					"not a readable ZIP archive (BadZipFile: 'File is not a zip file')"
				],
				['large.zip', 413, 'skill ZIP exceeds 50 MB']
			] as const) {
				await send(editor, file, status, detail);
				expect(await managed()).toEqual(saved);
				await expect(total).toHaveText(String(before + 1));
			}
			const second = await archive(name, '第二版计划');
			await send(editor, second, 200, name);
			for (const label of ['每周计划', '第二版计划', '已禁用', '已发布'])
				await expect(card).toContainText(label);
			await expect(total).toHaveText(String(before + 1));
			expect(await managed()).toMatchObject({
				name,
				created_by: member.id,
				display_name: '每周计划',
				access_grants: saved.access_grants,
				zip_sha256: digest(second)
			});
			expect(await editor.evaluate(() => performance.timeOrigin)).toBe(origin);
			await editor.route('**/api/v1/auths/', async (route) => {
				const response = await route.fetch();
				const session = await response.json();
				session.permissions.workspace.skills = false;
				await route.fulfill({ response, json: session });
			});
			await editor.reload();
			await expect(card).toBeVisible();
			await expect(start(editor)).toHaveCount(0);
			await expect(input(editor)).toHaveCount(0);
			errors();
		} finally {
			await context.close();
		}
	} finally {
		try {
			await removeQuietly(api, path);
			await removeQuietly(api, SKILLS_PATH + '/' + INVOICE);
		} finally {
			await cleanUp(api, { userId: member.id });
		}
	}
	check(0);
});
