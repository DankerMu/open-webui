import { afterEach, describe, expect, it, vi } from 'vitest';

import { updateModelById } from './index';

// The agent update client (openspec/changes/webui-agent-center, task 25.1): the confirmation of a
// refused unpublish travels as a query argument; without it the request is what it always was.
const model = {
	id: 'a1',
	base_model_id: 'llm',
	name: 'Agent',
	meta: { description: 'd' },
	params: {},
	access_grants: [],
	is_active: true,
	extra: 'dropped'
};
const body =
	'{"id":"a1","base_model_id":"llm","name":"Agent","meta":{"description":"d"},"params":{},' +
	'"access_grants":[],"is_active":true}';
const headers = {
	Accept: 'application/json',
	'Content-Type': 'application/json',
	authorization: 'Bearer tok'
};

function answer(status: number, json: unknown) {
	const fetch = vi.fn(async () => new Response(JSON.stringify(json), { status }));
	vi.stubGlobal('fetch', fetch);
	vi.spyOn(console, 'error').mockImplementation(() => {});
	return fetch;
}

describe('updateModelById', () => {
	afterEach(() => {
		vi.unstubAllGlobals();
		vi.restoreAllMocks();
	});

	it.each([
		['without the flag', '/api/v1/models/model/update', []],
		['with the flag false', '/api/v1/models/model/update', [false]],
		['with the flag true', '/api/v1/models/model/update?confirm_dependents=true', [true]]
	] as const)('%s posts to %s, method, headers and body unchanged', async (_case, url, flag) => {
		const fetch = answer(200, { id: 'a1' });
		await expect(updateModelById('tok', 'a1', model, ...flag)).resolves.toEqual({ id: 'a1' });
		expect(fetch).toHaveBeenCalledTimes(1);
		expect(fetch).toHaveBeenCalledWith(url, { method: 'POST', headers, body });
	});

	it.each([[[]], [[true]]] as const)(
		'a refused answer throws the parsed body (%j)',
		async (flag) => {
			const refusal = {
				detail: { code: 'agent_has_dependents', message: 'teams', dependents: [] }
			};
			answer(409, refusal);
			await expect(updateModelById('tok', 'a1', model, ...flag)).rejects.toEqual(refusal);
			expect(console.error).toHaveBeenCalledWith(refusal);
		}
	);
});
