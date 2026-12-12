// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import { i18n } from '../../../../../test/ocu-workspace-fixtures';
import AgentPublishFlow from './AgentPublishFlow.svelte';

vi.mock('focus-trap', () => ({
	createFocusTrap: () => {
		const trap = {
			activate: () => trap,
			deactivate: () => trap,
			pause: () => trap,
			unpause: () => trap
		};
		return trap;
	}
}));

type Flow = {
	run: <T>(
		request: () => Promise<T>,
		knowledge?: Array<Record<string, unknown>>
	) => Promise<T | undefined>;
};

let component: Record<string, unknown> | undefined;

function render() {
	component = mount(AgentPublishFlow, {
		target: document.body,
		props: {},
		context: new Map<unknown, unknown>([['i18n', i18n]])
	});
	flushSync();
	return component as unknown as Flow;
}

const list = () => document.querySelector('[data-cy="publish-blocked-list"]');
// A macrotask: every microtask a premature settle would need has run.
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const missing = [
	{ agent_id: 'a1', kind: 'llm', id: 'gpt', reason: 'unpublished', owned: false }
] as const;
// The server's message: the owner decided the dialog does not show it.
const message = 'server message 7f3e';
const close = () =>
	document.querySelector<HTMLButtonElement>('[data-cy="publish-blocked-close"]')!.click();

afterEach(async () => {
	if (component) await unmount(component);
	component = undefined;
	document.body.replaceChildren();
});

describe('agent publish flow', () => {
	it('returns the result of a request that succeeds, without a dialog', async () => {
		const flow = render();
		await expect(flow.run(async () => ({ id: 'a1' }))).resolves.toEqual({ id: 'a1' });
		flushSync();
		expect(list()).toBeNull();
	});

	// Twice: a dialog left mounted after its close would hide the next refusal.
	it('opens the dialog on each refusal and resolves undefined only once it is closed', async () => {
		const flow = render();
		for (const round of [1, 2]) {
			let settled = false;
			const result = flow
				.run(async () => {
					throw { detail: { code: 'agent_publish_blocked', message, missing } };
				})
				.finally(() => (settled = true));
			await vi.waitFor(() => expect(list(), `round ${round}`).not.toBeNull());
			expect(document.querySelectorAll('[data-cy="publish-blocked-entry"]')).toHaveLength(1);
			expect(document.body.textContent).not.toContain(message);
			await settle();
			expect(settled).toBe(false);
			close();
			await expect(result).resolves.toBeUndefined();
			flushSync();
			expect(list()).toBeNull();
		}
	});

	// Collection items with a string id and name, as the server selects knowledge ids.
	it("names a refused knowledge base from the agent's collection items only", async () => {
		const flow = render();
		const knowledge = [
			{ id: 'k1', name: 'Handbook', type: 'collection' },
			{ id: 'k2', name: 7, type: 'collection' },
			{ name: 'Legacy', type: 'collection', collection_names: ['c'] },
			{ id: 'k3', name: 'File', type: 'file' },
			{ id: 'k4', name: '', type: 'collection' }
		];
		const refused = ['k1', 'k2', 'k3', 'k4'].map((id) => ({
			agent_id: 'a1',
			kind: 'knowledge',
			id,
			reason: 'not_found',
			owned: false
		}));
		const result = flow.run(async () => {
			throw { code: 'agent_publish_blocked', message, missing: refused };
		}, knowledge);
		await vi.waitFor(() => expect(list()).not.toBeNull());
		const names = [...document.querySelectorAll('[data-cy="publish-blocked-name"]')];
		expect(names.map((name) => name.textContent?.trim())).toEqual(['Handbook', 'k2', 'k3', 'k4']);
		close();
		await expect(result).resolves.toBeUndefined();
	});

	it('rethrows any other error as the same object, without a dialog', async () => {
		const flow = render();
		const conflict = {
			detail: { code: 'agent_has_dependents', message: 'teams', dependents: [] }
		};
		await expect(
			flow.run(async () => {
				throw conflict;
			})
		).rejects.toBe(conflict);
		flushSync();
		expect(list()).toBeNull();
	});
});
