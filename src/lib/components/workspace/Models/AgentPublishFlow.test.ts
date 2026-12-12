// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';
import { getKnowledgeById, updateKnowledgeAccessGrants } from '$lib/apis/knowledge';
import { getSkillById, updateSkillAccessGrants } from '$lib/apis/skills';
import { user, type SessionUser } from '$lib/stores';
import type { MissingEntry } from '$lib/utils/agent-publish';
import { i18n } from '../../../../../test/ocu-workspace-fixtures';
import AgentPublishFlow from './AgentPublishFlow.svelte';

vi.mock('$lib/apis/knowledge', () => ({
	getKnowledgeById: vi.fn(),
	updateKnowledgeAccessGrants: vi.fn()
}));
vi.mock('$lib/apis/skills', () => ({ getSkillById: vi.fn(), updateSkillAccessGrants: vi.fn() }));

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

beforeEach(() => {
	localStorage.token = 'token-1';
	user.set({ role: 'admin', permissions: {} } as SessionUser);
});

afterEach(async () => {
	if (component) await unmount(component);
	component = undefined;
	document.body.replaceChildren();
	vi.resetAllMocks();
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

const group = { principal_type: 'group', principal_id: 'g1', permission: 'read' };
const wildcard = { principal_type: 'user', principal_id: '*', permission: 'read' };
const own = (kind: MissingEntry['kind'], id: string, name: string): MissingEntry => ({
	agent_id: 'a1',
	kind,
	id,
	reason: 'unpublished',
	owned: true,
	name
});
const handbook = own('knowledge', 'k1', 'Handbook');
const writer = own('skill', 's1', 'Writer');
const foreign: MissingEntry = { ...writer, id: 's9', owned: false, name: undefined };
const refusal = (entries: MissingEntry[]) => ({
	detail: { code: 'agent_publish_blocked', message, missing: entries }
});
const clients = {
	knowledge: [getKnowledgeById, updateKnowledgeAccessGrants],
	skill: [getSkillById, updateSkillAccessGrants]
} as const;
const checkboxes = () => [...document.querySelectorAll<HTMLButtonElement>('[role="checkbox"]')];
const alert = () => document.querySelector('[data-cy="publish-blocked-error"]');
const together = () =>
	document.querySelector<HTMLButtonElement>('[data-cy="publish-blocked-together"]');
async function publishTogether() {
	for (const checkbox of checkboxes()) checkbox.click();
	flushSync();
	together()!.click();
}
describe('agent publish flow: publish together', () => {
	it.each([
		['knowledge', handbook],
		['skill', writer]
	] as const)(
		'publishes a %s with the token of the call, then returns the retry',
		async (kind, entry) => {
			const [read, update] = clients[kind];
			vi.mocked(read).mockResolvedValue({ id: entry.id, access_grants: [group] });
			vi.mocked(update).mockResolvedValue({ id: entry.id, access_grants: [group, wildcard] });
			const flow = render();
			localStorage.token = 'token-2';
			const request = vi
				.fn<[], Promise<unknown>>()
				.mockRejectedValueOnce(refusal([entry]))
				.mockResolvedValueOnce({ id: 'a1' });
			const result = flow.run(request);
			await vi.waitFor(() => expect(checkboxes()).toHaveLength(1));
			await publishTogether();
			await expect(result).resolves.toEqual({ id: 'a1' });
			expect(read).toHaveBeenCalledWith('token-2', entry.id);
			expect(update).toHaveBeenCalledWith('token-2', entry.id, [group, wildcard]);
			expect(request).toHaveBeenCalledTimes(2);
			flushSync();
			expect(list()).toBeNull();
		}
	);

	const failures: Array<[string, (kind: 'knowledge' | 'skill') => void]> = [
		['the read throws', (kind) => vi.mocked(clients[kind][0]).mockRejectedValue('Not found')],
		['the read resolves null', (kind) => vi.mocked(clients[kind][0]).mockResolvedValue(null)],
		['the update throws', (kind) => vi.mocked(clients[kind][1]).mockRejectedValue('Denied')],
		['the update resolves null', (kind) => vi.mocked(clients[kind][1]).mockResolvedValue(null)],
		[
			'the answer lacks the wildcard',
			(kind) => vi.mocked(clients[kind][1]).mockResolvedValue({ access_grants: [group] })
		]
	];
	it.each(
		failures.flatMap(([form, arrange]) =>
			(['knowledge', 'skill'] as const).map((kind) => [kind, form, arrange] as const)
		)
	)(
		'a %s step fails when %s: named, no retry, pending until the close',
		async (kind, _form, arrange) => {
			const [read, update] = clients[kind];
			vi.mocked(read).mockResolvedValue({ access_grants: [group] });
			vi.mocked(update).mockResolvedValue({ access_grants: [group, wildcard] });
			arrange(kind);
			const entry = kind === 'knowledge' ? handbook : writer;
			const flow = render();
			const request = vi.fn<[], Promise<unknown>>().mockRejectedValue(refusal([entry]));
			let settled = false;
			const result = flow.run(request).finally(() => (settled = true));
			await vi.waitFor(() => expect(checkboxes()).toHaveLength(1));
			await publishTogether();
			await vi.waitFor(() => expect(alert()).not.toBeNull());
			await settle();
			expect(alert()?.textContent?.trim()).toBe(`Could not make ${entry.name} public`);
			expect(request).toHaveBeenCalledTimes(1);
			expect(settled).toBe(false);
			close();
			await expect(result).resolves.toBeUndefined();
		}
	);

	// The second refusal lists the ticked knowledge base again: a kept selection would show it ticked.
	it('a refused retry opens a new dialog: selection reset, names from the same knowledge', async () => {
		vi.mocked(getKnowledgeById).mockResolvedValue({ access_grants: [] });
		vi.mocked(updateKnowledgeAccessGrants).mockResolvedValue({ access_grants: [wildcard] });
		const unnamed = { ...foreign, kind: 'knowledge' as const, id: 'k9' };
		const knowledge = [{ id: 'k9', name: 'Shared', type: 'collection' }];
		const request = vi
			.fn<[], Promise<unknown>>()
			.mockRejectedValueOnce(refusal([handbook, writer, unnamed]))
			.mockRejectedValueOnce(refusal([handbook, unnamed]));
		vi.mocked(getSkillById).mockResolvedValue(null);
		const flow = render();
		let settled = false;
		const result = flow.run(request, knowledge).finally(() => (settled = true));
		await vi.waitFor(() => expect(checkboxes()).toHaveLength(2));
		checkboxes()[0].click();
		flushSync();
		expect(checkboxes()[0].getAttribute('aria-checked')).toBe('true');
		together()!.click();
		// The retry runs in microtasks: a timer set now fires once the new dialog is up.
		await settle();
		expect(request).toHaveBeenCalledTimes(2);
		expect(document.querySelectorAll('[data-cy="publish-blocked-entry"]')).toHaveLength(2);
		const names = [...document.querySelectorAll('[data-cy="publish-blocked-name"]')];
		expect(names.map((name) => name.textContent?.trim())).toEqual(['Handbook', 'Shared']);
		expect(checkboxes().map((checkbox) => checkbox.getAttribute('aria-checked'))).toEqual([
			'false'
		]);
		expect(together()?.disabled).toBe(true);
		expect(alert()).toBeNull();
		// A close reported late by the destroyed instance must not close the new one.
		await settle();
		await tick();
		expect(list()).not.toBeNull();
		expect(settled).toBe(false);
		close();
		await expect(result).resolves.toBeUndefined();
		expect(getSkillById).not.toHaveBeenCalled();
	});

	it('rethrows another error of the retry as the same object', async () => {
		vi.mocked(getKnowledgeById).mockResolvedValue({ access_grants: [] });
		vi.mocked(updateKnowledgeAccessGrants).mockResolvedValue({ access_grants: [wildcard] });
		const conflict = { detail: { code: 'agent_has_dependents', message: 'teams', dependents: [] } };
		const request = vi
			.fn<[], Promise<unknown>>()
			.mockRejectedValueOnce(refusal([handbook]))
			.mockRejectedValueOnce(conflict);
		const flow = render();
		const result = flow.run(request);
		await vi.waitFor(() => expect(checkboxes()).toHaveLength(1));
		await publishTogether();
		await expect(result).rejects.toBe(conflict);
		flushSync();
		expect(list()).toBeNull();
	});

	// The spec's scenario "A step fails half way"; the knowledge base is listed first, so that its
	// step runs before the Skill's (the server lists Skills first).
	it('a step fails half way: the knowledge base stays public, the request is not repeated', async () => {
		vi.mocked(getKnowledgeById).mockResolvedValue({ access_grants: [group] });
		vi.mocked(updateKnowledgeAccessGrants).mockResolvedValue({ access_grants: [group, wildcard] });
		vi.mocked(getSkillById).mockResolvedValue({ access_grants: [] });
		vi.mocked(updateSkillAccessGrants).mockRejectedValue('server text 41aa');
		const request = vi.fn<[], Promise<unknown>>().mockRejectedValue(refusal([handbook, writer]));
		const flow = render();
		let settled = false;
		const result = flow.run(request).finally(() => (settled = true));
		await vi.waitFor(() => expect(checkboxes()).toHaveLength(2));
		await publishTogether();
		await vi.waitFor(() => expect(alert()).not.toBeNull());
		await settle();
		expect(updateKnowledgeAccessGrants).toHaveBeenCalledTimes(1);
		expect(vi.mocked(updateKnowledgeAccessGrants).mock.calls[0][2]).toContainEqual(wildcard);
		expect(request).toHaveBeenCalledTimes(1);
		expect(alert()?.textContent?.trim()).toBe('Could not make Writer public');
		expect(document.body.textContent).not.toContain('server text 41aa');
		expect(settled).toBe(false);
		close();
		await expect(result).resolves.toBeUndefined();
	});
});
