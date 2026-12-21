import { expect, type Page } from '@playwright/test';

// Send-path helpers shared by the specs that stub the completion boundary against the real backend.

export async function token(page: Page) {
	return page.evaluate(() => localStorage.token as string);
}

// A real saved chat with one finished turn, created through the authenticated backend.
export async function createChat(
	page: Page,
	model: string,
	params: Record<string, unknown>,
	title: string
) {
	const user = {
		id: 'u1',
		parentId: null,
		childrenIds: ['a1'],
		role: 'user',
		content: 'hi',
		timestamp: 1,
		models: [model]
	};
	const reply = {
		id: 'a1',
		parentId: 'u1',
		childrenIds: [],
		role: 'assistant',
		content: 'hello',
		model,
		done: true,
		timestamp: 2
	};
	const response = await page.request.post('/api/v1/chats/new', {
		headers: { Authorization: `Bearer ${await token(page)}` },
		data: {
			chat: {
				title,
				models: [model],
				params,
				history: { messages: { u1: user, a1: reply }, currentId: 'a1' },
				messages: [user, reply]
			}
		}
	});
	expect(response.ok()).toBe(true);
	return (await response.json()).id as string;
}

// Holds every matching request until release(); reached settles on the reachAt-th one.
export async function hold(page: Page, path: string, method: string, reachAt = 1) {
	let seen = 0;
	let release!: () => void;
	const released = new Promise<void>((resolve) => (release = resolve));
	let reach!: () => void;
	const reached = new Promise<void>((resolve) => (reach = resolve));
	await page.route(
		(url) => url.pathname === path,
		async (route) => {
			if (route.request().method() === method) {
				if (++seen === reachAt) reach();
				await released;
			}
			await route.fallback();
		}
	);
	return { reached, release };
}
