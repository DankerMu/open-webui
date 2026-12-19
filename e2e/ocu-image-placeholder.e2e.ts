import * as fs from 'node:fs';
import { expect, type Page } from '@playwright/test';
import { admin, openAuthenticatedPage, post, test, type Admin } from './ocu-auth';
import { sampleMessages } from './ocu-dom-samples';
import { context, evidence, setScenario } from './ocu-fixtures';
import { leaveChat } from './ocu-skill-fixtures';

// The stub model calls generate_image with aspect_ratio 16:9 when WebUI offers the tool, after a
// reasoning block when the message says "think"; the stub image endpoint waits 8 s before it
// returns a PNG (scripts/ocu_stub_model.py, ocu-stub.py).
const MODEL = 'ocu-stub-model';
const REPLY = 'Stub reply. Saw: no OCU system prompt.';

async function getJson(api: Admin, path: string) {
	const response = await api.request.get(path, { headers: api.headers });
	expect(response.status(), path).toBe(200);
	return response.json();
}

const placeholderOf = (page: Page) => page.locator('[data-cy="image-generation-placeholder"]');

const seconds = async (page: Page) => {
	const text = await page.locator('[data-cy="image-generation-seconds"]').textContent();
	const match = /^(\d+) 秒$/.exec(text?.trim() ?? '');
	if (!match) throw new Error(`unexpected seconds text ${JSON.stringify(text)}`);
	return Number(match[1]);
};

const waveAnimation = (page: Page) =>
	page
		.locator('[data-cy="image-generation-dots"] > div')
		.evaluate((wave) => getComputedStyle(wave).animationName);

/** Point WebUI's provider and image engine at the stub, run the case in Chinese, restore both. */
async function withImageStub(page: Page, run: () => Promise<void>, imageOn = true) {
	// Admin setup, an 8 s image call, the follow-up completion and the restore outlast 60 s on slow runners.
	test.setTimeout(120_000);
	const errors: string[] = [];
	page.on('pageerror', (error) => errors.push(String(error)));
	page.on('console', (message) => {
		if (message.type() === 'error') errors.push(message.text());
	});
	await openAuthenticatedPage(page);
	const api = await admin(page);
	const openai = await getJson(api, '/openai/config');
	const images = await getJson(api, '/api/v1/images/config');
	let restore: PromiseSettledResult<unknown>[] = [];
	try {
		await post(api, '/openai/config/update', {
			ENABLE_OPENAI_API: true,
			OPENAI_API_BASE_URLS: [`${context.stub}/v1`],
			OPENAI_API_KEYS: ['ocu-stub'],
			OPENAI_API_CONFIGS: {}
		});
		await post(api, '/api/v1/images/config/update', {
			...images,
			ENABLE_IMAGE_GENERATION: true,
			IMAGE_GENERATION_ENGINE: 'openai',
			IMAGE_GENERATION_MODEL: 'ocu-stub-image',
			IMAGE_SIZE: '512x512',
			IMAGES_OPENAI_API_BASE_URL: `${context.stub}/v1`,
			IMAGES_OPENAI_API_KEY: 'ocu-stub',
			IMAGES_OPENAI_API_PARAMS: {}
		});
		// A fresh load picks up the provider and image config (it may show the changelog again, in
		// English); then reload in Chinese, the owner's language. The URL turns the image feature on.
		await openAuthenticatedPage(
			page,
			`/?models=${MODEL}${imageOn ? '&image-generation=true' : ''}`
		);
		await page.evaluate(() => localStorage.setItem('locale', 'zh-CN'));
		await page.reload();
		await expect(page.locator('#chat-input')).toBeVisible();
		await run();
	} finally {
		// Restore both even when one fails; a failure of the case itself still wins over these.
		restore = await Promise.allSettled([
			post(api, '/openai/config/update', openai),
			post(api, '/api/v1/images/config/update', images)
		]);
	}
	const failed = restore.find((result) => result.status === 'rejected');
	if (failed) throw failed.reason;
	expect(errors).toEqual([]);
}

async function send(page: Page, text: string) {
	await page.locator('#chat-input').click();
	await page.keyboard.type(text);
	await page.locator('#send-message-button').click();
}

/**
 * Hold the HTTP answer of every chat completion for 1.5 s after it arrives, so the socket events of a
 * new chat's first reply reach the page before the answer that carries the chat's id (#1132).
 */
async function delayCompletionAnswer(page: Page) {
	await page.route('**/api/chat/completions', async (route) => {
		const response = await route.fetch();
		await new Promise((resolve) => setTimeout(resolve, 1_500));
		await route.fulfill({ response });
	});
}

/** The card is up: 16:9, labelled, no percentage, and its seconds keep counting. */
async function expectRunningCard(page: Page) {
	const placeholder = placeholderOf(page);
	await expect(placeholder).toHaveCount(1);
	await expect(placeholder).toBeVisible();
	await expect(placeholder).toContainText('正在创建图像');
	await expect(placeholder).not.toContainText('%');
	const first = await seconds(page);
	await expect.poll(() => seconds(page), { timeout: 3_000 }).toBeGreaterThan(first);
	const box = await placeholder.boundingBox();
	expect(box).not.toBeNull();
	expect(box!.width / box!.height).toBeCloseTo(16 / 9, 1);
	expect(await waveAnimation(page)).not.toBe('none');
}

/**
 * The finished reply shows its one image inside the reply body, after the tool row, not in the files
 * row above the body (#937). Read after the reply text: until the call's output lands the image sits
 * in that row.
 */
async function expectImageAfterToolRow(page: Page) {
	const body = page.locator('#response-content-container');
	await expect(page.locator('#messages-container [data-cy="image"]')).toHaveCount(1);
	await expect(body.locator('[data-cy="image"]')).toHaveCount(1);
	const image = await body.locator('[data-cy="image"]').elementHandle();
	// The first tool row: the call's own row, or the collapsed group that holds it.
	const follows = await body
		.locator('[role="button"]')
		.first()
		.evaluate(
			(row, img) =>
				!!img &&
				!row.contains(img) &&
				!!(row.compareDocumentPosition(img) & Node.DOCUMENT_POSITION_FOLLOWING),
			image
		);
	expect(follows).toBe(true);
}

async function expectImageReplacesCard(page: Page, shot: string) {
	const messages = page.locator('#messages-container');
	await expect(messages.locator('[data-cy="image"]').first()).toBeVisible({ timeout: 30_000 });
	await expect(placeholderOf(page)).toHaveCount(0);
	await expect(messages.getByText(REPLY)).toBeVisible();
	await expectImageAfterToolRow(page);
	await page.screenshot({ path: `${evidence}/${shot}`, fullPage: true });
}

test('a running generate_image call shows a 16:9 placeholder until the image arrives', async ({
	page
}) => {
	await withImageStub(page, async () => {
		await send(page, 'Draw a wide picture');
		await expectRunningCard(page);

		// No animations: 'disabled' here: it would cancel the wave, the one thing this shot shows.
		await page.screenshot({ path: `${evidence}/ocu-image-placeholder-light.png` });
		await page.evaluate(() => document.documentElement.classList.add('dark'));
		await page.screenshot({ path: `${evidence}/ocu-image-placeholder-dark.png` });
		await page.evaluate(() => document.documentElement.classList.remove('dark'));

		await page.emulateMedia({ reducedMotion: 'reduce' });
		expect(await waveAnimation(page)).toBe('none');
		const still = await seconds(page);
		await expect.poll(() => seconds(page), { timeout: 3_000 }).toBeGreaterThan(still);
		await page.emulateMedia({ reducedMotion: null });

		await expectImageReplacesCard(page, 'ocu-image-placeholder-done.png');
	});
});

test('a first send whose answer arrives after its stream still shows the running placeholder', async ({
	page
}) => {
	await withImageStub(page, async () => {
		await delayCompletionAnswer(page);
		await send(page, 'Draw a wide picture');
		await expectRunningCard(page);
		await page.screenshot({ path: `${evidence}/ocu-image-placeholder-late-answer.png` });
		await expectImageReplacesCard(page, 'ocu-image-placeholder-late-answer-done.png');
	});
});

test('a first send whose reply finishes before its answer shows the reply as finished', async ({
	page
}) => {
	await withImageStub(
		page,
		async () => {
			// Image off: the stub answers in plain text at once, so the whole reply streams and ends
			// inside the 1.5 s the answer carrying the chat id is held back.
			await delayCompletionAnswer(page);
			await send(page, 'Say hello');
			await expect(page.locator('#messages-container').getByText(REPLY)).toBeVisible();
			await expect(page.locator('button[aria-label="停止"]')).toHaveCount(0);
			await page.screenshot({
				path: `${evidence}/ocu-first-send-finished-late-answer.png`,
				fullPage: true
			});
		},
		false
	);
});

test('a call after a thinking block shows the placeholder under the collapsed group', async ({
	page
}) => {
	await withImageStub(page, async () => {
		// The #1132 flake (events of a first send dropped before its chat id) is fixed and covered by the
		// late-answer case above. The sampler stays as evidence for any later failure: it keeps the
		// reply's structure over time, sampled from just before the send, to tell an unrendered
		// streaming state from a call outside the group.
		const sampler = sampleMessages(page);
		try {
			await send(page, 'Think, then draw a wide picture');
			// The thinking block and the call share one collapsed row, whose slot (and tool row) is hidden.
			// The group's toggle; opened, the thinking block inside has its own aria-expanded <button>.
			const group = page.locator('#messages-container div[role="button"][aria-expanded]');
			await expect(group).toHaveCount(1);
			await expect(group).toHaveAttribute('aria-expanded', 'false');
			await expectRunningCard(page);
			await page.screenshot({ path: `${evidence}/ocu-image-placeholder-grouped.png` });

			// The group owns the card, so opening and closing it keeps the one card and its count. The
			// counts are read once right after each click, inside the 300 ms slide, not auto-retried.
			const before = await seconds(page);
			await group.click();
			expect(await placeholderOf(page).count()).toBe(1);
			await expect(group).toHaveAttribute('aria-expanded', 'true');
			const opened = await seconds(page);
			expect(opened).toBeGreaterThanOrEqual(before);
			await group.click();
			expect(await placeholderOf(page).count()).toBe(1);
			await expect(group).toHaveAttribute('aria-expanded', 'false');
			expect(await placeholderOf(page).count()).toBe(1);
			expect(await seconds(page)).toBeGreaterThanOrEqual(opened);

			await expectImageReplacesCard(page, 'ocu-image-placeholder-grouped-done.png');
		} catch (error) {
			const samples = await sampler.stop();
			try {
				fs.writeFileSync(
					test.info().outputPath('dom-samples.json'),
					JSON.stringify(samples, null, 2)
				);
			} catch (writeError) {
				// The case's own failure is the result; a lost evidence file only annotates it.
				const note = ` (dom samples not written: ${(writeError as Error).name})`;
				throw new Error((error as Error).message + note, { cause: error });
			}
			throw error;
		} finally {
			// No evaluation may still run once the body returns.
			await sampler.stop();
		}
	});
});

test('stopping the generation mid-call removes the placeholder', async ({ page }) => {
	await withImageStub(page, async () => {
		await send(page, 'Draw a wide picture');
		await expectRunningCard(page);
		// The call never gets an output; the finished message must not leave the card counting.
		await page.locator('button[aria-label="停止"]').click();
		await expect(placeholderOf(page)).toHaveCount(0);
		await page.screenshot({ path: `${evidence}/ocu-image-placeholder-stopped.png` });
	});
});

test('the image switch turned on after the first reply offers generate_image on the next send', async ({
	page
}) => {
	await withImageStub(
		page,
		async () => {
			const messages = page.locator('#messages-container');
			await send(page, 'Say hello');
			await expect(messages.getByText(REPLY)).toBeVisible();
			await expect(page).toHaveURL(/\/c\/[0-9a-f-]{36}$/);
			await page.reload();
			await expect(page.locator('#chat-input')).toBeVisible();

			await page.locator('#integration-menu-button').click();
			const toggle = page.locator('button[aria-pressed]').filter({ hasText: '图像' });
			await expect(toggle).toHaveAttribute('aria-pressed', 'false');
			await toggle.click();
			await expect(toggle).toHaveAttribute('aria-pressed', 'true');
			await page.keyboard.press('Escape');

			await send(page, 'Now draw a wide picture');
			await expect(placeholderOf(page)).toHaveCount(1);
			await expect(messages.locator('[data-cy="image"]').first()).toBeVisible({ timeout: 30_000 });
			await expect(placeholderOf(page)).toHaveCount(0);
			// The first reply and the follow-up after the tool result both carry the stub text.
			await expect(messages.getByText(REPLY)).toHaveCount(2);
			await expectImageAfterToolRow(page);
			await page.screenshot({ path: `${evidence}/ocu-image-switch-late.png`, fullPage: true });
		},
		false
	);
});

// A stored reply whose bash_tool result names a chart the stub serves in the nested scenario
// (reports/chart.png, 320x200, scripts/ocu_stub_nested.py): the image the call wrote shows after
// its row (#938). Covers a reply loaded from the chat, not one streaming in.
test('an image a bash_tool call wrote shows after its tool row', async ({ page }) => {
	const errors: string[] = [];
	page.on('pageerror', (error) => errors.push(String(error)));
	page.on('console', (message) => {
		if (message.type() === 'error') errors.push(message.text());
	});
	await openAuthenticatedPage(page);
	const api = await admin(page);
	const reply = {
		id: 'ocu-chart-reply',
		parentId: null,
		childrenIds: [],
		role: 'assistant',
		content: '图表已生成。',
		timestamp: Math.floor(Date.now() / 1000),
		done: true,
		output: [
			{
				type: 'function_call',
				id: 'fc-chart',
				call_id: 'call-chart',
				name: 'bash_tool',
				arguments: JSON.stringify({ command: 'python plot.py' }),
				status: 'completed'
			},
			{
				type: 'function_call_output',
				call_id: 'call-chart',
				output: [
					{ type: 'input_text', text: 'saved\n\nNew image: /mnt/user-data/files/reports/chart.png' }
				],
				status: 'completed'
			},
			{
				type: 'message',
				role: 'assistant',
				content: [{ type: 'output_text', text: '图表已生成。' }]
			}
		]
	};
	const created = await post(api, '/api/v1/chats/new', {
		chat: { title: 'OCU chart', history: { messages: { [reply.id]: reply }, currentId: reply.id } }
	});
	let left: PromiseSettledResult<void>[] = [];
	try {
		setScenario(created.id, 'nested');
		await page.goto(`/c/${created.id}`);
		const image = page.locator('#response-content-container [data-cy="image"]');
		await expect(image).toHaveAttribute(
			'src',
			new RegExp(`/ocu/files/${created.id}/reports/chart\\.png\\?call=call-chart$`)
		);
		await expect
			.poll(() => image.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth))
			.toBe(320);
		await expectImageAfterToolRow(page);
		await page.screenshot({ path: `${evidence}/ocu-agent-image-inline.png`, fullPage: true });
	} finally {
		left = await Promise.allSettled([leaveChat(page)]);
		await api.request.delete(`/api/v1/chats/${created.id}`, { headers: api.headers });
	}
	const failed = left.find((result) => result.status === 'rejected');
	if (failed) throw failed.reason;
	expect(errors).toEqual([]);
});
