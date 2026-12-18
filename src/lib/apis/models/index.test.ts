import { afterEach, describe, expect, it, vi } from 'vitest';

import { createNewModel, deleteModelById, updateModelAccessGrants, updateModelById } from './index';

// The agent update client (openspec/changes/archive/2026-12-18-webui-agent-center, task 25.1): the confirmation of a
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

// The access update client (task 26.1): the same query argument; without it, the same request.
describe('updateModelAccessGrants', () => {
	const grants = [{ principal_type: 'user', principal_id: '*', permission: 'read' }];
	const accessBody =
		'{"id":"a1","name":"Agent","access_grants":[{"principal_type":"user","principal_id":"*",' +
		'"permission":"read"}]}';

	afterEach(() => {
		vi.unstubAllGlobals();
		vi.restoreAllMocks();
	});

	it.each([
		['without the flag', '/api/v1/models/model/access/update', []],
		['with the flag false', '/api/v1/models/model/access/update', [false]],
		['with the flag true', '/api/v1/models/model/access/update?confirm_dependents=true', [true]]
	] as const)('%s posts to %s, method, headers and body unchanged', async (_case, url, flag) => {
		const fetch = answer(200, { id: 'a1', access_grants: grants });
		await expect(updateModelAccessGrants('tok', 'a1', 'Agent', grants, ...flag)).resolves.toEqual({
			id: 'a1',
			access_grants: grants
		});
		expect(fetch).toHaveBeenCalledTimes(1);
		expect(fetch).toHaveBeenCalledWith(url, { method: 'POST', headers, body: accessBody });
	});

	it.each([[[]], [[true]]] as const)(
		'a refused answer throws the parsed body (%j)',
		async (flag) => {
			const refusal = {
				detail: { code: 'agent_has_dependents', message: 'teams', dependents: [] }
			};
			answer(409, refusal);
			await expect(updateModelAccessGrants('tok', 'a1', 'Agent', grants, ...flag)).rejects.toEqual(
				refusal
			);
			expect(console.error).toHaveBeenCalledWith(refusal);
		}
	);
});

// The delete client (task 27.1): the same query argument; it throws the body's `detail`.
describe('deleteModelById', () => {
	afterEach(() => {
		vi.unstubAllGlobals();
		vi.restoreAllMocks();
	});

	it.each([
		['without the flag', '/api/v1/models/model/delete', []],
		['with the flag false', '/api/v1/models/model/delete', [false]],
		['with the flag true', '/api/v1/models/model/delete?confirm_dependents=true', [true]]
	] as const)('%s posts to %s, method, headers and body unchanged', async (_case, url, flag) => {
		const fetch = answer(200, true);
		await expect(deleteModelById('tok', 'a1', ...flag)).resolves.toBe(true);
		expect(fetch).toHaveBeenCalledTimes(1);
		expect(fetch).toHaveBeenCalledWith(url, { method: 'POST', headers, body: '{"id":"a1"}' });
	});

	it.each([[[]], [[true]]] as const)(
		'a refused answer throws its detail and logs the body (%j)',
		async (flag) => {
			const detail = { code: 'agent_has_dependents', message: 'teams', dependents: [] };
			answer(409, { detail });
			await expect(deleteModelById('tok', 'a1', ...flag)).rejects.toEqual(detail);
			expect(console.error).toHaveBeenCalledWith({ detail });
		}
	);
});

// The create client (task 39.1): a failure without a `detail`, a network error, now rejects.
describe('createNewModel', () => {
	afterEach(() => {
		vi.unstubAllGlobals();
		vi.restoreAllMocks();
	});

	it('a network failure rejects with the error itself', async () => {
		const failure = new TypeError('Failed to fetch');
		vi.stubGlobal(
			'fetch',
			vi.fn(async () => {
				throw failure;
			})
		);
		vi.spyOn(console, 'error').mockImplementation(() => {});
		await expect(createNewModel('tok', model)).rejects.toBe(failure);
	});

	it('a refused answer still rejects with its detail', async () => {
		answer(400, { detail: 'x' });
		await expect(createNewModel('tok', model)).rejects.toBe('x');
	});
});
