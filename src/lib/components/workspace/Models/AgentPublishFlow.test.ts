// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';
import { getKnowledgeById, updateKnowledgeAccessGrants } from '$lib/apis/knowledge';
import { user, type SessionUser } from '$lib/stores';
import type { MissingEntry } from '$lib/utils/agent-publish';
import { i18n } from '../../../../../test/ocu-workspace-fixtures';
import AgentPublishFlow from './AgentPublishFlow.svelte';

vi.mock('$lib/apis/knowledge', () => ({
	getKnowledgeById: vi.fn(),
	updateKnowledgeAccessGrants: vi.fn()
}));

vi.mock('focus-trap', () => import('../../../../../test/focus-trap-double'));

type Flow = {
	run: <T>(
		request: (confirm: boolean) => Promise<T>,
		knowledge?: unknown,
		declined?: () => void,
		action?: 'unpublish' | 'delete'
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
	vi.unstubAllGlobals();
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

	// A list row's stored `meta.knowledge`: any items, or null for an agent without knowledge.
	const refusedKnowledge = (id: string) => ({
		code: 'agent_publish_blocked',
		message,
		missing: [{ agent_id: 'a1', kind: 'knowledge', id, reason: 'not_found', owned: false }]
	});
	it('skips knowledge items that are not objects and names the valid collection', async () => {
		const flow = render();
		const knowledge = [null, undefined, 7, 'x', { id: 'k1', name: 'Handbook', type: 'collection' }];
		const result = flow.run(async () => {
			throw refusedKnowledge('k1');
		}, knowledge);
		await vi.waitFor(() => expect(list()).not.toBeNull());
		const names = [...document.querySelectorAll('[data-cy="publish-blocked-name"]')];
		expect(names.map((name) => name.textContent?.trim())).toEqual(['Handbook']);
		close();
		await expect(result).resolves.toBeUndefined();
	});

	it.each([
		['null', null],
		['a string', 'k1'],
		['an object', { id: 'k1', name: 'Handbook', type: 'collection' }]
	])(
		'takes %s as knowledge for an empty list: the id names the entry',
		async (_case, knowledge) => {
			const flow = render();
			const result = flow.run(async () => {
				throw refusedKnowledge('k1');
			}, knowledge);
			await vi.waitFor(() => expect(list()).not.toBeNull());
			const names = [...document.querySelectorAll('[data-cy="publish-blocked-name"]')];
			expect(names.map((name) => name.textContent?.trim())).toEqual(['k1']);
			close();
			await expect(result).resolves.toBeUndefined();
		}
	);

	it('rethrows any other error as the same object, without a dialog', async () => {
		const flow = render();
		const failure = { detail: 'Internal Server Error' };
		await expect(
			flow.run(async () => {
				throw failure;
			})
		).rejects.toBe(failure);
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
const skillPath = '/api/v1/skills/id/s1';
const old = { id: writer.id, access_grants: [group] };
const named = { principal_type: 'user', principal_id: 'new', permission: 'read' };
const receipt = { id: writer.id, access_grants: [named, wildcard] };

function serveSkill(answer: () => Promise<Response>) {
	// A detail read, if attempted, reports the old grant. The author must send only an intent.
	const http = vi.fn(async (_path: string, options: RequestInit) =>
		options.method === 'GET' ? Response.json(old) : answer()
	);
	vi.stubGlobal('fetch', http);
	return http;
}

function expectIntent(http: ReturnType<typeof serveSkill>) {
	expect(http).toHaveBeenCalledOnce();
	const [path, init] = http.mock.calls[0];
	expect(path).toBe(skillPath + '/access/update');
	expect(init.method).toBe('POST');
	expect(JSON.parse(String(init.body))).toEqual({ published: true });
}

const author = (id = 'author', manage = true) =>
	({
		id,
		role: 'user',
		permissions: {
			workspace: { skills: manage },
			sharing: { skills: true, public_skills: true, knowledge: true, public_knowledge: true }
		}
	}) as SessionUser;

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
	it('publishes a knowledge base with the token of the call, then returns the retry', async () => {
		vi.mocked(getKnowledgeById).mockResolvedValue({ id: handbook.id, access_grants: [group] });
		vi.mocked(updateKnowledgeAccessGrants).mockResolvedValue({
			id: handbook.id,
			access_grants: [group, wildcard]
		});
		const flow = render();
		localStorage.token = 'token-2';
		const request = vi
			.fn<[], Promise<unknown>>()
			.mockRejectedValueOnce(refusal([handbook]))
			.mockResolvedValueOnce({ id: 'a1' });
		const result = flow.run(request);
		await vi.waitFor(() => expect(checkboxes()).toHaveLength(1));
		await publishTogether();
		await expect(result).resolves.toEqual({ id: 'a1' });
		expect(getKnowledgeById).toHaveBeenCalledWith('token-2', handbook.id);
		expect(updateKnowledgeAccessGrants).toHaveBeenCalledWith('token-2', handbook.id, [
			group,
			wildcard
		]);
		expect(request).toHaveBeenCalledTimes(2);
		flushSync();
		expect(list()).toBeNull();
	});

	it.each([
		'read throws',
		'read resolves null',
		'update throws',
		'update resolves null',
		'answer lacks the wildcard'
	])('a knowledge step fails when the %s: named, no retry, pending until close', async (form) => {
		const read = vi.mocked(getKnowledgeById);
		const update = vi.mocked(updateKnowledgeAccessGrants);
		read.mockResolvedValue({ access_grants: [group] });
		update.mockResolvedValue({ access_grants: [group, wildcard] });
		if (form === 'read throws') read.mockRejectedValue('Not found');
		if (form === 'read resolves null') read.mockResolvedValue(null);
		if (form === 'update throws') update.mockRejectedValue('Denied');
		if (form === 'update resolves null') update.mockResolvedValue(null);
		if (form === 'answer lacks the wildcard') update.mockResolvedValue({ access_grants: [group] });
		const request = vi.fn<[], Promise<unknown>>().mockRejectedValue(refusal([handbook]));
		let settled = false;
		const result = render()
			.run(request)
			.finally(() => (settled = true));
		await vi.waitFor(() => expect(checkboxes()).toHaveLength(1));
		await publishTogether();
		await vi.waitFor(() => expect(alert()).not.toBeNull());
		await settle();
		expect(alert()?.textContent?.trim()).toBe('Could not make Handbook public');
		expect(request).toHaveBeenCalledTimes(1);
		expect(settled).toBe(false);
		close();
		await expect(result).resolves.toBeUndefined();
	});

	it('only submits the publication intent, preserving concurrent named changes, then retries once', async () => {
		user.set(author());
		const http = serveSkill(async () => Response.json(receipt));
		const flow = render();
		localStorage.token = 'token-2';
		const request = vi
			.fn<[boolean], Promise<unknown>>()
			.mockRejectedValueOnce(refusal([writer, foreign]))
			.mockResolvedValueOnce({ id: 'a1' });
		const result = flow.run(request);
		await vi.waitFor(() => expect(checkboxes()).toHaveLength(1));
		await publishTogether();
		await expect(result).resolves.toEqual({ id: 'a1' });
		expectIntent(http);
		expect(new Headers(http.mock.calls[0][1].headers).get('authorization')).toBe('Bearer token-2');
		expect(request.mock.calls).toEqual([[false], [false]]);
		expect(list()).toBeNull();
	});

	it.each([
		['forbidden', { detail: message }, 403],
		['not found', { detail: message }, 404],
		['null', null, 200],
		['another skill', { ...receipt, id: 'other' }, 200],
		['missing ID', { access_grants: [wildcard] }, 200],
		['malformed grants', { ...receipt, access_grants: [wildcard, {}] }, 200],
		['missing grants', { id: writer.id }, 200],
		['named only', old, 200],
		['write only', { ...receipt, access_grants: [{ ...wildcard, permission: 'write' }] }, 200],
		['anyone only', { ...receipt, access_grants: [{ ...wildcard, principal_type: 'anyone' }] }, 200]
	] as const)(
		'stops on a skill reply (%s), without another step or retry',
		async (_form, body, status) => {
			const http = serveSkill(async () => Response.json(body, { status }));
			const request = vi.fn<[], Promise<unknown>>().mockRejectedValue(refusal([writer, handbook]));
			let settled = false;
			const result = render()
				.run(request)
				.finally(() => (settled = true));
			await vi.waitFor(() => expect(checkboxes()).toHaveLength(2));
			await publishTogether();
			await settle();
			expectIntent(http);
			expect(alert()?.textContent?.trim()).toBe('Could not make Writer public');
			expect(document.body.textContent).not.toContain(message);
			expect(getKnowledgeById).not.toHaveBeenCalled();
			expect(request).toHaveBeenCalledOnce();
			expect(settled).toBe(false);
			close();
			await expect(result).resolves.toBeUndefined();
		}
	);

	it('does not act on a refusal received after the login changed', async () => {
		user.set(author());
		const pending = Promise.withResolvers<void>();
		const result = render().run(() => pending.promise);
		user.set(author('other'));
		pending.reject(refusal([writer]));
		await settle();
		expect(list()).toBeNull();
		await expect(result).resolves.toBeUndefined();
	});

	it('drops the refusal when another tab signs out before any action', async () => {
		user.set(author());
		const http = serveSkill(async () => Response.json(receipt));
		const request = vi.fn<[], Promise<unknown>>().mockRejectedValue(refusal([writer]));
		const result = render().run(request);
		await vi.waitFor(() => expect(checkboxes()).toHaveLength(1));
		localStorage.removeItem('token');
		window.dispatchEvent(new Event('storage'));
		await settle();
		expect(list()).toBeNull();
		expect(http).not.toHaveBeenCalled();
		expect(request).toHaveBeenCalledOnce();
		await expect(result).resolves.toBeUndefined();
	});

	it.each(['account', 'storage', 'unmount', 'permission'])(
		'stops after a pending write when the author loses access via %s',
		async (change) => {
			user.set(author());
			const pending = Promise.withResolvers<Response>();
			const http = serveSkill(() => pending.promise);
			const request = vi.fn<[], Promise<unknown>>().mockRejectedValue(refusal([writer, handbook]));
			const result = render().run(request);
			await vi.waitFor(() => expect(checkboxes()).toHaveLength(2));
			await publishTogether();
			await settle();
			if (change === 'account') user.set(author('other'));
			if (change === 'storage') {
				localStorage.removeItem('token');
				window.dispatchEvent(new Event('storage'));
			}
			if (change === 'permission') user.set(author('author', false));
			if (change === 'unmount') {
				await unmount(component!);
				component = undefined;
			}
			pending.resolve(Response.json(receipt));
			await settle();
			expect(getKnowledgeById).not.toHaveBeenCalled();
			expect(request).toHaveBeenCalledOnce();
			expectIntent(http);
			if (change === 'permission') {
				expect(alert()?.textContent).toContain('Writer');
				close();
			}
			await expect(result).resolves.toBeUndefined();
		}
	);

	it.each([false, true])(
		'losing permission cancels a queued skill even if restored: %s',
		async (restore) => {
			user.set(author());
			const http = serveSkill(async () => Response.json(receipt));
			const held = Promise.withResolvers<{ access_grants: (typeof wildcard)[] }>();
			vi.mocked(getKnowledgeById).mockResolvedValue({ access_grants: [group] });
			vi.mocked(updateKnowledgeAccessGrants).mockReturnValueOnce(held.promise);
			const request = vi.fn<[], Promise<unknown>>().mockRejectedValue(refusal([handbook, writer]));
			const result = render().run(request);
			await vi.waitFor(() => expect(checkboxes()).toHaveLength(2));
			await publishTogether();
			await vi.waitFor(() => expect(updateKnowledgeAccessGrants).toHaveBeenCalledOnce());
			user.set(author('author', false));
			await tick();
			if (restore) user.set(author());
			held.resolve({ access_grants: [group, wildcard] });
			await settle();
			expect(http).not.toHaveBeenCalled();
			expect(request).toHaveBeenCalledOnce();
			expect(alert()?.textContent).toContain('Writer');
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
		const http = serveSkill(async () => Response.json(null));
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
		expect(http).not.toHaveBeenCalled();
	});

	it('rethrows another error of the retry as the same object', async () => {
		vi.mocked(getKnowledgeById).mockResolvedValue({ access_grants: [] });
		vi.mocked(updateKnowledgeAccessGrants).mockResolvedValue({ access_grants: [wildcard] });
		const failure = { detail: 'Internal Server Error' };
		const request = vi
			.fn<[], Promise<unknown>>()
			.mockRejectedValueOnce(refusal([handbook]))
			.mockRejectedValueOnce(failure);
		const flow = render();
		const result = flow.run(request);
		await vi.waitFor(() => expect(checkboxes()).toHaveLength(1));
		await publishTogether();
		await expect(result).rejects.toBe(failure);
		flushSync();
		expect(list()).toBeNull();
	});

	// The spec's scenario "A step fails half way"; the knowledge base is listed first, so that its
	// step runs before the Skill's (the server lists Skills first).
	it('a step fails half way: the knowledge base stays public, the request is not repeated', async () => {
		vi.mocked(getKnowledgeById).mockResolvedValue({ access_grants: [group] });
		vi.mocked(updateKnowledgeAccessGrants).mockResolvedValue({ access_grants: [group, wildcard] });
		const http = serveSkill(async () =>
			Response.json({ detail: 'server text 41aa' }, { status: 403 })
		);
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
		expectIntent(http);
		expect(settled).toBe(false);
		close();
		await expect(result).resolves.toBeUndefined();
	});
});

// The confirmation of a refused unpublish (task 25.2): the real ConfirmDialog.
const conflict = (...names: string[]) => ({
	detail: {
		code: 'agent_has_dependents',
		message,
		dependents: names.map((name, index) => ({ id: `t${index + 1}`, name }))
	}
});
const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]');
const button = (label: string) =>
	[...(dialog()?.querySelectorAll<HTMLButtonElement>('button') ?? [])].find(
		(element) => element.textContent?.trim() === label
	);
const declines = [
	['the button', () => button('Keep published')!.click()],
	['Escape', () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))],
	[
		'the backdrop',
		() => dialog()!.parentElement!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
	]
] as const;
// Errors a Svelte flush or a listener reports to the window rather than to `run`'s caller.
function watchErrors() {
	const errors: unknown[] = [];
	const onError = (event: ErrorEvent) => errors.push(event.error ?? event.message);
	const onRejection = (event: PromiseRejectionEvent) => errors.push(event.reason);
	window.addEventListener('error', onError);
	window.addEventListener('unhandledrejection', onRejection);
	return {
		errors,
		stop: () => {
			window.removeEventListener('error', onError);
			window.removeEventListener('unhandledrejection', onRejection);
		}
	};
}

describe('agent publish flow: dependents confirmation', () => {
	// One mount, three openings: an instance left behind would hide or answer the next one.
	it('mounts the confirmation per refusal and removes it on each way of declining', async () => {
		const flow = render();
		const watch = watchErrors();
		try {
			for (const [way, decline] of declines) {
				const result = flow.run(async () => {
					throw conflict('Team');
				});
				await vi.waitFor(() => expect(dialog(), way).not.toBeNull());
				decline();
				await expect(result, way).resolves.toBeUndefined();
				expect(() => flushSync(), way).not.toThrow();
				await settle();
				expect(dialog(), way).toBeNull();
				expect(watch.errors, way).toEqual([]);
			}
		} finally {
			watch.stop();
		}
	});

	it('calls the request with false first and returns its result', async () => {
		const flow = render();
		const request = vi.fn<[boolean], Promise<unknown>>().mockResolvedValue({ id: 'a1' });
		await expect(flow.run(request)).resolves.toEqual({ id: 'a1' });
		expect(request).toHaveBeenCalledTimes(1);
		expect(request).toHaveBeenNthCalledWith(1, false);
	});

	it("shows the title, the sentence, the two labels and the teams' names as text", async () => {
		const flow = render();
		const name = '*a* _b_ <b>c</b>';
		const declined = vi.fn();
		const result = flow.run(
			async () => {
				throw conflict('Team one', name);
			},
			[],
			declined
		);
		await vi.waitFor(() => expect(dialog()).not.toBeNull());
		expect(dialog()!.getAttribute('aria-label')).toBe('Unpublish this agent?');
		expect(dialog()!.textContent).toContain('Unpublish this agent?');
		expect(dialog()!.textContent).toContain('These published teams list it as a member:');
		// Through `message` marked and DOMPurify would format and strip the name.
		expect(dialog()!.textContent).toContain(name);
		expect(dialog()!.querySelector('em, b, strong')).toBeNull();
		const teams = [...document.querySelectorAll('[data-cy="publish-dependents"] li')];
		expect(teams.map((team) => team.textContent)).toEqual(['Team one', name]);
		expect(document.body.textContent).not.toContain(message);
		const labels = [...dialog()!.querySelectorAll('button')].map((b) => b.textContent?.trim());
		expect(labels).toEqual(['Keep published', 'Unpublish']);
		button('Keep published')!.click();
		await expect(result).resolves.toBeUndefined();
		expect(declined).toHaveBeenCalledTimes(1);
	});

	it('agreeing repeats the request with true and returns its result', async () => {
		const flow = render();
		const declined = vi.fn();
		const request = vi
			.fn<[boolean], Promise<unknown>>()
			.mockRejectedValueOnce(conflict('Team'))
			.mockResolvedValueOnce({ id: 'a1' });
		const result = flow.run(request, [], declined);
		await vi.waitFor(() => expect(dialog()).not.toBeNull());
		button('Unpublish')!.click();
		await expect(result).resolves.toEqual({ id: 'a1' });
		expect(request).toHaveBeenCalledTimes(2);
		expect(request).toHaveBeenNthCalledWith(1, false);
		expect(request).toHaveBeenNthCalledWith(2, true);
		expect(declined).not.toHaveBeenCalled();
		flushSync();
		expect(dialog()).toBeNull();
	});

	it.each(declines)(
		'declining by %s calls declined once and resolves undefined without a repeat',
		async (_way, decline) => {
			const flow = render();
			const declined = vi.fn();
			const request = vi.fn<[boolean], Promise<unknown>>().mockRejectedValue(conflict('Team'));
			let settled = false;
			const result = flow.run(request, [], declined).finally(() => (settled = true));
			await vi.waitFor(() => expect(dialog()).not.toBeNull());
			await settle();
			expect(settled).toBe(false);
			expect(declined).not.toHaveBeenCalled();
			decline();
			await expect(result).resolves.toBeUndefined();
			await settle();
			expect(declined).toHaveBeenCalledTimes(1);
			expect(request).toHaveBeenCalledTimes(1);
			expect(request).toHaveBeenNthCalledWith(1, false);
		}
	);

	it.each([
		['a 409 after agreement', conflict('Team two')],
		['another error after agreement', { detail: 'Internal Server Error' }]
	])('rethrows %s as the same object, without a second confirmation', async (_case, error) => {
		const flow = render();
		const declined = vi.fn();
		const request = vi
			.fn<[boolean], Promise<unknown>>()
			.mockRejectedValueOnce(conflict('Team'))
			.mockRejectedValueOnce(error);
		// Caught at once: the rejection lands before the assertions below look at it.
		let thrown: unknown = 'nothing thrown';
		const result = flow.run(request, [], declined).catch((caught: unknown) => (thrown = caught));
		await vi.waitFor(() => expect(dialog()).not.toBeNull());
		button('Unpublish')!.click();
		await vi.waitFor(() => expect(request).toHaveBeenCalledTimes(2));
		await settle();
		// A second confirmation would be open here, and `run` pending.
		expect(dialog()).toBeNull();
		await result;
		expect(thrown).toBe(error);
		expect(request).toHaveBeenNthCalledWith(2, true);
		expect(declined).not.toHaveBeenCalled();
	});

	// Fail closed. Both dialogs share one settle: a refusal dialog of an earlier run, still open,
	// reports its close to the confirmation of a later run; only agreement may unpublish.
	it('an outcome other than agreement declines the confirmation, without a repeat', async () => {
		const flow = render();
		void flow.run(async () => {
			throw refusal([handbook]);
		});
		await vi.waitFor(() => expect(list()).not.toBeNull());
		const declined = vi.fn();
		const request = vi
			.fn<[boolean], Promise<unknown>>()
			.mockRejectedValueOnce(conflict('Team'))
			.mockResolvedValueOnce({ id: 'a1' });
		const result = flow.run(request, [], declined);
		const confirmation = '[role="dialog"][aria-label="Unpublish this agent?"]';
		await vi.waitFor(() => expect(document.querySelector(confirmation)).not.toBeNull());
		close();
		await expect(result).resolves.toBeUndefined();
		expect(request).toHaveBeenCalledTimes(1);
		expect(declined).toHaveBeenCalledTimes(1);
		flushSync();
		expect(document.querySelector(confirmation)).toBeNull();
	});

	it('closing a refusal dialog does not call declined', async () => {
		const flow = render();
		const declined = vi.fn();
		const result = flow.run(
			async () => {
				throw refusal([handbook]);
			},
			[],
			declined
		);
		await vi.waitFor(() => expect(list()).not.toBeNull());
		close();
		await expect(result).resolves.toBeUndefined();
		await settle();
		expect(declined).not.toHaveBeenCalled();
	});

	it('一并发布 after agreement repeats the request with the flag still true', async () => {
		vi.mocked(getKnowledgeById).mockResolvedValue({ access_grants: [] });
		vi.mocked(updateKnowledgeAccessGrants).mockResolvedValue({ access_grants: [wildcard] });
		const flow = render();
		const request = vi
			.fn<[boolean], Promise<unknown>>()
			.mockRejectedValueOnce(conflict('Team'))
			.mockRejectedValueOnce(refusal([handbook]))
			.mockResolvedValueOnce({ id: 'a1' });
		const result = flow.run(request);
		await vi.waitFor(() => expect(dialog()).not.toBeNull());
		button('Unpublish')!.click();
		await vi.waitFor(() => expect(checkboxes()).toHaveLength(1));
		await publishTogether();
		await expect(result).resolves.toEqual({ id: 'a1' });
		expect(request.mock.calls).toEqual([[false], [true], [true]]);
	});
});

// The confirmation of a refused delete from a card (task 27.1): its own title and buttons, the
// same sentence and names. Asserted before any click: the red is the texts, not a missing button.
const labels = () => [...dialog()!.querySelectorAll('button')].map((b) => b.textContent?.trim());
async function deleteConfirmation() {
	await vi.waitFor(() => expect(dialog()).not.toBeNull());
	expect(dialog()!.getAttribute('aria-label')).toBe('Delete this agent?');
	expect(labels()).toEqual(['Keep', 'Delete']);
}

describe('agent publish flow: delete confirmation', () => {
	it("with 'delete' shows the delete title and buttons, the sentence and the names", async () => {
		const flow = render();
		const result = flow.run(
			async () => {
				throw conflict('Team one', 'Team two');
			},
			[],
			undefined,
			'delete'
		);
		await deleteConfirmation();
		expect(dialog()!.textContent).toContain('Delete this agent?');
		expect(dialog()!.textContent).toContain('These published teams list it as a member:');
		expect(dialog()!.textContent).not.toContain('Unpublish');
		const teams = [...document.querySelectorAll('[data-cy="publish-dependents"] li')];
		expect(teams.map((team) => team.textContent)).toEqual(['Team one', 'Team two']);
		button('Keep')!.click();
		await expect(result).resolves.toBeUndefined();
	});

	it("with 'delete' agreeing repeats the request with true and returns its result", async () => {
		const flow = render();
		const declined = vi.fn();
		const request = vi
			.fn<[boolean], Promise<unknown>>()
			.mockRejectedValueOnce(conflict('Team'))
			.mockResolvedValueOnce(true);
		const result = flow.run(request, [], declined, 'delete');
		await deleteConfirmation();
		button('Delete')!.click();
		await expect(result).resolves.toBe(true);
		expect(request.mock.calls).toEqual([[false], [true]]);
		expect(declined).not.toHaveBeenCalled();
	});

	// The texts belong to the run that opened the confirmation: an unpublish after it has its own.
	it("with 'delete' a decline calls declined and resolves undefined; the next run's texts are its own", async () => {
		const flow = render();
		const declined = vi.fn();
		const request = vi.fn<[boolean], Promise<unknown>>().mockRejectedValue(conflict('Team'));
		const result = flow.run(request, [], declined, 'delete');
		await deleteConfirmation();
		button('Keep')!.click();
		await expect(result).resolves.toBeUndefined();
		expect(declined).toHaveBeenCalledTimes(1);
		expect(request.mock.calls).toEqual([[false]]);
		await settle();
		const next = flow.run(request);
		await vi.waitFor(() => expect(dialog()).not.toBeNull());
		expect(dialog()!.getAttribute('aria-label')).toBe('Unpublish this agent?');
		expect(labels()).toEqual(['Keep published', 'Unpublish']);
		button('Keep published')!.click();
		await expect(next).resolves.toBeUndefined();
	});
});
