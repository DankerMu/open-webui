import { afterEach, describe, expect, it, vi } from 'vitest';

import { updateChatById as reExported } from './index';
import { saveChatById, updateChatById } from './update';

// The chat update client (openspec/changes/webui-chat-autosave-gone, task 1.1): the automatic
// saves treat a 404 as "nothing saved"; every other update answers as it always did.
const chat = { title: 'T', history: { messages: {}, currentId: null } };
const url = '/api/v1/chats/c1';
const headers = {
	Accept: 'application/json',
	'Content-Type': 'application/json',
	authorization: 'Bearer tok'
};
const notFound = { detail: 'We could not find what you are looking for :/' };

function answer(response: () => Response) {
	const fetch = vi.fn(async () => response());
	vi.stubGlobal('fetch', fetch);
	vi.spyOn(console, 'error').mockImplementation(() => {});
	return fetch;
}

const json = (status: number, body: unknown) => () =>
	new Response(JSON.stringify(body), { status });

function failedFetch() {
	const failure = new TypeError('Failed to fetch');
	vi.stubGlobal(
		'fetch',
		vi.fn(async () => {
			throw failure;
		})
	);
	vi.spyOn(console, 'error').mockImplementation(() => {});
	return failure;
}

afterEach(() => {
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

describe('updateChatById', () => {
	it('returns the JSON of a 200 and logs nothing', async () => {
		answer(json(200, { id: 'c1' }));
		await expect(updateChatById('tok', 'c1', chat)).resolves.toEqual({ id: 'c1' });
		expect(console.error).not.toHaveBeenCalled();
	});

	it.each([
		[404, notFound],
		[401, notFound],
		[500, { detail: 'boom' }]
	])('a %i logs the body once and throws the detail', async (status, body) => {
		answer(json(status, body));
		await expect(updateChatById('tok', 'c1', chat)).rejects.toBe(body.detail);
		expect(console.error).toHaveBeenCalledTimes(1);
		expect(console.error).toHaveBeenCalledWith(body);
	});

	it('joins a list detail as before', async () => {
		answer(json(422, { detail: [{ msg: 'a' }, { loc: ['b'] }] }));
		await expect(updateChatById('tok', 'c1', chat)).rejects.toBe('a, {"loc":["b"]}');
	});

	it('logs and throws a failed fetch', async () => {
		const failure = failedFetch();
		await expect(updateChatById('tok', 'c1', chat)).rejects.toBe(failure);
		expect(console.error).toHaveBeenCalledTimes(1);
		expect(console.error).toHaveBeenCalledWith(failure);
	});
});

describe('saveChatById', () => {
	it('returns the JSON of a 200', async () => {
		answer(json(200, { id: 'c1' }));
		await expect(saveChatById('tok', 'c1', chat)).resolves.toEqual({ id: 'c1' });
		expect(console.error).not.toHaveBeenCalled();
	});

	it.each([
		['the not-found detail', json(404, notFound)],
		['a body that is not JSON', () => new Response('gone', { status: 404 })]
	])('a 404 with %s returns null without logging', async (_case, response) => {
		answer(response);
		await expect(saveChatById('tok', 'c1', chat)).resolves.toBeNull();
		expect(console.error).not.toHaveBeenCalled();
	});

	it.each([
		[401, notFound],
		[401, { detail: 'Access prohibited' }],
		[500, { detail: 'boom' }]
	])('a %i (%j) logs the body once and throws the detail', async (status, body) => {
		answer(json(status, body));
		await expect(saveChatById('tok', 'c1', chat)).rejects.toBe(body.detail);
		expect(console.error).toHaveBeenCalledTimes(1);
		expect(console.error).toHaveBeenCalledWith(body);
	});

	it('logs and throws a failed fetch', async () => {
		const failure = failedFetch();
		await expect(saveChatById('tok', 'c1', chat)).rejects.toBe(failure);
		expect(console.error).toHaveBeenCalledTimes(1);
		expect(console.error).toHaveBeenCalledWith(failure);
	});
});

describe('the request', () => {
	it.each([
		['updateChatById without variables', () => updateChatById('tok', 'c1', chat), { chat }],
		[
			'updateChatById with variables',
			() => updateChatById('tok', 'c1', chat, { v: 1 }),
			{ chat, variables: { v: 1 } }
		],
		['saveChatById', () => saveChatById('tok', 'c1', chat), { chat }]
	])('%s posts method, URL, auth and body as before', async (_case, call, body) => {
		const fetch = answer(json(200, { id: 'c1' }));
		await call();
		expect(fetch).toHaveBeenCalledTimes(1);
		expect(fetch).toHaveBeenCalledWith(url, {
			method: 'POST',
			headers,
			body: JSON.stringify(body)
		});
	});

	it('sends no authorization header without a token', async () => {
		const fetch = answer(json(200, { id: 'c1' }));
		await updateChatById('', 'c1', chat);
		const anonymous = { Accept: 'application/json', 'Content-Type': 'application/json' };
		expect(fetch).toHaveBeenCalledWith(url, expect.objectContaining({ headers: anonymous }));
	});
});

describe('the re-export', () => {
	it('is the same updateChatById from $lib/apis/chats', () => {
		expect(reExported).toBe(updateChatById);
	});
});
