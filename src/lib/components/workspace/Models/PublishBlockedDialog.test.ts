// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import { fromStore, writable } from 'svelte/store';
import { config, user as viewer, type SessionUser } from '$lib/stores';
import type { MissingEntry } from '$lib/utils/agent-publish';
import { i18n } from '../../../../../test/ocu-workspace-fixtures';
import PublishBlockedDialog from './PublishBlockedDialog.svelte';
import AgentPublishFlow from './AgentPublishFlow.svelte';

vi.mock('focus-trap', () => import('../../../../../test/focus-trap-double'));

const entry = (
	kind: MissingEntry['kind'],
	id: string,
	reason: MissingEntry['reason'],
	name?: string
): MissingEntry => ({ agent_id: 'a1', kind, id, reason, owned: name !== undefined, name });

let component: Record<string, unknown> | undefined;

type Run = {
	user?: SessionUser;
	onPublish?: (entry: MissingEntry) => Promise<void>;
	onRetry?: () => void;
};

function render(missing: MissingEntry[], names?: Record<string, string>, run: Run = {}) {
	const onClose = vi.fn();
	const { onPublish = vi.fn(async () => {}), onRetry = vi.fn() } = run;
	component = mount(PublishBlockedDialog, {
		target: document.body,
		props: {
			missing,
			onClose,
			get user() {
				return run.user;
			},
			onPublish,
			onRetry,
			...(names ? { names } : {})
		},
		context: new Map<unknown, unknown>([['i18n', i18n]])
	});
	flushSync();
	return onClose;
}

const text = (root: Element, name: string) =>
	root.querySelector(`[data-cy="publish-blocked-${name}"]`)?.textContent?.trim();
// The test's i18n returns the key: the labels read as their English keys.
const rows = () =>
	[...document.querySelectorAll('[data-cy="publish-blocked-entry"]')].map((row) => [
		text(row, 'kind'),
		text(row, 'name'),
		text(row, 'reason')
	]);
const dialog = () => document.querySelector('[role="dialog"]');

afterEach(async () => {
	if (component) await unmount(component);
	component = undefined;
	document.body.replaceChildren();
	config.set(undefined);
	viewer.set(undefined);
	localStorage.removeItem('token');
	vi.unstubAllGlobals();
});

describe('publish blocked dialog', () => {
	it('lists every entry in order with its kind and reason, under the title', () => {
		const onClose = render([
			entry('llm', 'gpt', 'unpublished'),
			entry('agent', 'helper', 'self'),
			entry('skill', 's1', 'not_found'),
			entry('uploaded_skill', 'u1', 'unpublished'),
			entry('knowledge', 'k1', 'not_found')
		]);
		expect(document.querySelectorAll('[data-cy="publish-blocked-list"]')).toHaveLength(1);
		expect(rows()).toEqual([
			['LLM', 'gpt', 'Unpublished'],
			['Agent', 'helper', 'Lists itself as a member'],
			['Skill', 's1', 'Not found'],
			['Uploaded Skill', 'u1', 'Unpublished'],
			['Knowledge', 'k1', 'Not found']
		]);
		expect(dialog()?.textContent).toContain(
			'These must be public before this agent can be published'
		);
		expect(onClose).not.toHaveBeenCalled();
	});

	it('names an entry by the refusal name, else by its id', () => {
		render([entry('llm', 'gpt-id', 'unpublished', 'GPT'), entry('knowledge', 'k1', 'not_found')]);
		expect(rows().map((row) => row[1])).toEqual(['GPT', 'k1']);
	});

	it('never labels a refused package with a same-key knowledge base', () => {
		render(
			[entry('uploaded_skill', 'report', 'unpublished'), entry('knowledge', 'report', 'not_found')],
			{ report: 'Handbook' }
		);
		expect(rows().map((row) => row[1])).toEqual(['report', 'Handbook']);
	});

	it('names an entry without a refusal name by names, else by its id', () => {
		render(
			[
				entry('llm', 'gpt-id', 'unpublished', 'GPT'),
				entry('knowledge', 'k1', 'not_found'),
				entry('knowledge', 'k9', 'not_found')
			],
			{ 'gpt-id': 'Other', k1: 'Handbook' }
		);
		expect(rows().map((row) => row[1])).toEqual(['GPT', 'Handbook', 'k9']);
	});

	// An id such as `constructor` is not an own key of a plain object: it is not inherited.
	it('names an entry by its id when names holds it only by inheritance', () => {
		render([entry('llm', 'constructor', 'unpublished')], {});
		expect(rows().map((row) => row[1])).toEqual(['constructor']);
	});

	it.each([
		[
			'the close button',
			() => document.querySelector<HTMLButtonElement>('[data-cy="publish-blocked-close"]')!.click()
		],
		['Escape', () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))],
		[
			'a mousedown on the backdrop',
			() => dialog()!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
		]
	])('%s calls onClose once and closes the dialog', (_case, close) => {
		const onClose = render([entry('llm', 'gpt', 'unpublished')]);
		expect(dialog()).not.toBeNull();
		close();
		flushSync();
		expect(onClose).toHaveBeenCalledTimes(1);
		expect(dialog()).toBeNull();
	});
});

const admin = { role: 'admin', permissions: {} } as SessionUser;
const member = (sharing: Record<string, boolean>, skills = true) =>
	({ role: 'user', permissions: { sharing, workspace: { skills } } }) as SessionUser;
const own = (
	kind: MissingEntry['kind'],
	id: string,
	reason: MissingEntry['reason'] = 'unpublished'
) => entry(kind, id, reason, `${id} name`);
const boxes = () => [...document.querySelectorAll<HTMLButtonElement>('[role="checkbox"]')];
const box = (label: string) =>
	document.querySelector<HTMLButtonElement>(`[role="checkbox"][aria-label="${label}"]`)!;
const together = () =>
	document.querySelector<HTMLButtonElement>('[data-cy="publish-blocked-together"]');
const alert = () => document.querySelector('[data-cy="publish-blocked-error"]');
const tick = (label: string) => {
	box(label).click();
	flushSync();
};
const deferred = () => {
	let resolve = () => {};
	let reject: (error: unknown) => void = () => {};
	const promise = new Promise<void>((yes, no) => {
		resolve = yes;
		reject = no;
	});
	return { promise, resolve, reject };
};
// A macrotask: every microtask of the run has settled.
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('publish blocked dialog: publish together', () => {
	it('offers no checkbox for a member, an LLM or a package before workspace is enabled', () => {
		render([own('llm', 'gpt'), own('agent', 'helper'), own('uploaded_skill', 'u1')], undefined, {
			user: admin
		});
		expect(boxes()).toHaveLength(0);
		expect(together()).toBeNull();
		workspace(true);
		expect(boxes()).toHaveLength(1);
		expect(boxes()[0].getAttribute('aria-label')).toContain('u1 name');
	});

	it.each([
		["another user's Skill", entry('skill', 's1', 'unpublished')],
		['a missing Skill', own('skill', 's1', 'not_found')],
		['a knowledge base not found', own('knowledge', 'k1', 'not_found')]
	])('offers no checkbox for %s', (_case, refused) => {
		render([refused], undefined, { user: admin });
		expect(boxes()).toHaveLength(0);
		expect(together()).toBeNull();
	});

	it.each([
		['management', member({ skills: true, public_skills: true }, false)],
		['sharing', member({ public_skills: true })],
		['public sharing', member({ skills: true })]
	] as const)('keeps an owned Skill visible but not selectable without %s', (_case, user) => {
		render([own('skill', 's1')], undefined, { user });
		expect(rows()).toEqual([['Skill', 's1 name', 'Unpublished']]);
		expect(boxes()).toHaveLength(0);
		expect(together()).toBeNull();
	});

	it('drops a revoked selection even when another dependency can still be published', async () => {
		const missing = [own('skill', 's1'), own('knowledge', 'k1')];
		const onPublish = vi.fn(async () => {});
		const onRetry = vi.fn();
		const store = writable(admin);
		const viewer = fromStore(store);
		render(missing, undefined, {
			get user() {
				return viewer.current;
			},
			onPublish,
			onRetry
		});
		tick('s1 name');
		store.set(member({ knowledge: true, public_knowledge: true }));
		flushSync();
		expect(boxes()).toHaveLength(1);
		expect(together()?.disabled).toBe(true);
		together()!.click();
		await settle();
		expect(onPublish).not.toHaveBeenCalled();
		expect(onRetry).not.toHaveBeenCalled();
		store.set(admin);
		flushSync();
		expect(box('s1 name').getAttribute('aria-checked')).toBe('false');
	});

	it('offers no checkbox for an own knowledge base without sharing.public_knowledge', () => {
		const user = member({ knowledge: true, skills: true, public_skills: true });
		render([own('knowledge', 'k1'), own('skill', 's1')], undefined, { user });
		expect(boxes().map((checkbox) => checkbox.getAttribute('aria-label'))).toEqual(['s1 name']);
	});

	it('keeps the columns aligned with a spacer only beside a selectable entry', async () => {
		const spacers = () => document.querySelectorAll('[data-cy="publish-blocked-spacer"]');
		render([own('knowledge', 'k1'), entry('skill', 's9', 'unpublished')], undefined, {
			user: admin
		});
		const [selectableRow, otherRow] = document.querySelectorAll(
			'[data-cy="publish-blocked-entry"]'
		);
		expect(selectableRow.querySelector('[data-cy="publish-blocked-spacer"]')).toBeNull();
		const spacer = otherRow.querySelector('[data-cy="publish-blocked-spacer"]');
		expect(spacer?.getAttribute('aria-hidden')).toBe('true');
		expect(spacer?.hasAttribute('role')).toBe(false);
		expect(spacers()).toHaveLength(1);
		await unmount(component!);
		render([entry('skill', 's9', 'unpublished')], undefined, { user: admin });
		expect(spacers()).toHaveLength(0);
	});

	it('gives an administrator unselected checkboxes named as shown, the button disabled', () => {
		render([own('knowledge', 'k1'), own('skill', 's1')], undefined, { user: admin });
		expect(boxes().map((checkbox) => checkbox.getAttribute('aria-label'))).toEqual([
			'k1 name',
			's1 name'
		]);
		expect(boxes().map((checkbox) => checkbox.getAttribute('aria-checked'))).toEqual([
			'false',
			'false'
		]);
		expect(together()?.textContent?.trim()).toBe('Publish together');
		expect(together()?.disabled).toBe(true);
		tick('s1 name');
		expect(box('s1 name').getAttribute('aria-checked')).toBe('true');
		expect(together()?.disabled).toBe(false);
		tick('s1 name');
		expect(box('s1 name').getAttribute('aria-checked')).toBe('false');
		expect(together()?.disabled).toBe(true);
	});

	it('publishes the selected entries in list order, then retries', async () => {
		const onPublish = vi.fn(async () => {});
		const onRetry = vi.fn();
		const refused = [own('skill', 's1'), own('skill', 's2'), own('knowledge', 'k1')];
		const onClose = render(refused, undefined, { user: admin, onPublish, onRetry });
		tick('k1 name');
		tick('s1 name');
		together()!.click();
		await vi.waitFor(() => expect(onRetry).toHaveBeenCalledTimes(1));
		expect(onPublish.mock.calls).toEqual([[refused[0]], [refused[2]]]);
		expect(onPublish.mock.invocationCallOrder.at(-1)).toBeLessThan(
			onRetry.mock.invocationCallOrder[0]
		);
		expect(onClose).not.toHaveBeenCalled();
	});

	it('disables the button and the checkboxes while a run is under way', async () => {
		const step = deferred();
		const onRetry = vi.fn();
		render([own('knowledge', 'k1'), own('skill', 's1')], undefined, {
			user: admin,
			onPublish: () => step.promise,
			onRetry
		});
		tick('k1 name');
		together()!.click();
		flushSync();
		expect(together()?.disabled).toBe(true);
		expect(boxes().map((checkbox) => checkbox.disabled)).toEqual([true, true]);
		step.resolve();
		await vi.waitFor(() => expect(onRetry).toHaveBeenCalledTimes(1));
	});

	it('starts one step and one retry for two clicks before the next paint', async () => {
		const step = deferred();
		const onPublish = vi.fn(() => step.promise);
		const onRetry = vi.fn();
		render([own('skill', 's1')], undefined, { user: admin, onPublish, onRetry });
		tick('s1 name');
		together()!.click();
		together()!.click();
		step.resolve();
		await settle();
		expect(onPublish).toHaveBeenCalledOnce();
		expect(onRetry).toHaveBeenCalledOnce();
	});

	it('stops at a step that throws, without onRetry, and names the entry', async () => {
		const onRetry = vi.fn();
		const onPublish = vi.fn(async (refused: MissingEntry) => {
			if (refused.id === 's1') throw 'server text 9c1d';
		});
		const refused = [own('knowledge', 'k1'), own('skill', 's1'), own('skill', 's2')];
		render(refused, undefined, { user: admin, onPublish, onRetry });
		for (const label of ['k1 name', 's1 name', 's2 name']) tick(label);
		expect(alert()).toBeNull();
		together()!.click();
		await vi.waitFor(() => expect(alert()).not.toBeNull());
		await settle();
		expect(onPublish.mock.calls).toEqual([[refused[0]], [refused[1]]]);
		expect(onRetry).not.toHaveBeenCalled();
		expect(alert()?.getAttribute('role')).toBe('alert');
		expect(alert()?.textContent?.trim()).toBe('Could not make s1 name public');
		expect(dialog()?.textContent).not.toContain('server text 9c1d');
		expect(together()?.disabled).toBe(false);
	});

	it('clears the error when a new run starts', async () => {
		const second = deferred();
		const onPublish = vi
			.fn<[MissingEntry], Promise<void>>()
			.mockRejectedValueOnce(new Error('first'))
			.mockReturnValueOnce(second.promise);
		const onRetry = vi.fn();
		render([own('knowledge', 'k1')], undefined, { user: admin, onPublish, onRetry });
		tick('k1 name');
		together()!.click();
		await vi.waitFor(() => expect(alert()).not.toBeNull());
		together()!.click();
		flushSync();
		expect(alert()).toBeNull();
		second.resolve();
		await vi.waitFor(() => expect(onRetry).toHaveBeenCalledTimes(1));
	});

	it('Escape during a step: no further step, no retry, onClose once', async () => {
		const step = deferred();
		const onPublish = vi.fn(() => step.promise);
		const onRetry = vi.fn();
		const refused = [own('knowledge', 'k1'), own('skill', 's1')];
		const onClose = render(refused, undefined, { user: admin, onPublish, onRetry });
		tick('k1 name');
		tick('s1 name');
		together()!.click();
		flushSync();
		expect(onPublish).toHaveBeenCalledTimes(1);
		window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
		flushSync();
		step.resolve();
		await settle();
		expect(onPublish.mock.calls).toEqual([[refused[0]]]);
		expect(onRetry).not.toHaveBeenCalled();
		expect(onClose).toHaveBeenCalledTimes(1);
	});

	it('Escape during the last step: no retry', async () => {
		const step = deferred();
		const onRetry = vi.fn();
		render([own('knowledge', 'k1')], undefined, {
			user: admin,
			onPublish: () => step.promise,
			onRetry
		});
		tick('k1 name');
		together()!.click();
		window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
		flushSync();
		step.resolve();
		await settle();
		expect(onRetry).not.toHaveBeenCalled();
	});
});

function workspace(enabled: boolean) {
	config.set({ features: { enable_ocu_workspace: enabled } } as never);
	flushSync();
}

describe('publishing packages through the refusal dialog', () => {
	const employee = member({ skills: true, public_skills: true });
	const pack = entry('uploaded_skill', 'invoice', 'unpublished', 'Reports');
	const native = entry('skill', 'invoice', 'unpublished', 'Reports');
	const packageLabel = 'Uploaded Skill · Reports · invoice';
	const path = '/api/v1/ocu/skills/invoice/publish';
	const published = { name: 'invoice', published: true };
	const nativePath = '/api/v1/skills/id/invoice/access/update';
	const nativeReceipt = {
		id: 'invoice',
		access_grants: [{ principal_type: 'user', principal_id: '*', permission: 'read' }]
	};

	// Both the editor and the card mount this flow. Only the HTTP boundary
	// and the agent request that was refused are controlled here.
	function refused(entries: MissingEntry[], retryMissing?: MissingEntry[]) {
		const http = vi.fn<[string, RequestInit], Promise<Response>>();
		vi.stubGlobal('fetch', http);
		localStorage.token = 'local-test-session';
		viewer.set(employee);
		workspace(true);
		const flow = mount(AgentPublishFlow, {
			target: document.body,
			props: {},
			context: new Map<unknown, unknown>([['i18n', i18n]])
		});
		component = flow;
		const blocked = (missing: MissingEntry[]) => ({ code: 'agent_publish_blocked', missing });
		const request = vi.fn<[boolean], Promise<unknown>>().mockRejectedValueOnce(blocked(entries));
		if (retryMissing) request.mockRejectedValueOnce({ detail: blocked(retryMissing) });
		else request.mockResolvedValueOnce('saved');
		const result = flow.run(request);
		return { http, request, result };
	}

	function start(...labels: string[]) {
		for (const label of labels) tick(label);
		together()!.click();
	}

	it.each([
		['management', member({ skills: true, public_skills: true }, false)],
		['sharing', member({ public_skills: true })],
		['public sharing', member({ skills: true })],
		['workspace', employee]
	] as const)(
		'requires %s and ownership even when other entries are listed',
		(requirement, user) => {
			workspace(requirement !== 'workspace');
			const store = writable(user);
			const session = fromStore(store);
			render(
				[
					pack,
					entry('uploaded_skill', 'foreign', 'unpublished'),
					own('uploaded_skill', 'gone', 'not_found')
				],
				undefined,
				{
					get user() {
						return session.current;
					}
				}
			);
			expect(rows().map((row) => row[2])).toEqual(['Unpublished', 'Unpublished', 'Not found']);
			expect(boxes()).toHaveLength(0);
			expect(together()).toBeNull();
			store.set(employee);
			workspace(true);
			expect(boxes()).toEqual([box(packageLabel)]);
			store.set(admin);
			flushSync();
			expect(boxes()).toEqual([box(packageLabel)]);
		}
	);

	it('publishes only the selected kind and resets selection when the retry is refused', async () => {
		const { http, request, result } = refused([native, pack], [native]);
		http.mockResolvedValueOnce(Response.json(published));
		await settle();
		expect(boxes().map((item) => item.getAttribute('aria-label'))).toEqual([
			'Reports',
			packageLabel
		]);
		start(packageLabel);
		together()!.click();
		await settle();
		expect(http).toHaveBeenCalledOnce();
		const [url, init] = http.mock.calls[0];
		expect(url).toBe(path);
		expect(init.method).toBe('POST');
		expect(JSON.parse(String(init.body))).toEqual({ published: true });
		expect(request.mock.calls).toEqual([[false], [false]]);
		expect(rows()).toEqual([['Skill', 'Reports', 'Unpublished']]);
		expect(together()?.disabled).toBe(true);
		window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
		await expect(result).resolves.toBeUndefined();
	});

	it('keeps the native choice when workspace is disabled before submission', async () => {
		const { http, request, result } = refused([
			native,
			pack,
			entry('uploaded_skill', 'foreign', 'unpublished'),
			own('uploaded_skill', 'gone', 'not_found')
		]);
		http.mockResolvedValueOnce(Response.json(nativeReceipt));
		await settle();
		expect(boxes()).toHaveLength(2);
		tick('Reports');
		tick(packageLabel);
		workspace(false);
		expect(boxes()).toEqual([box('Reports')]);
		expect(rows()).toHaveLength(4);
		together()!.click();
		await expect(result).resolves.toBe('saved');
		expect(http.mock.calls.map(([url]) => url)).toEqual([nativePath]);
		expect(request.mock.calls).toEqual([[false], [false]]);
	});

	it('publishes both same-key entries in list order and only retries after both receipts', async () => {
		const { http, request, result } = refused([native, pack]);
		const held = Promise.withResolvers<Response>();
		http.mockResolvedValueOnce(Response.json(nativeReceipt)).mockReturnValueOnce(held.promise);
		await settle();
		expect(boxes()).toHaveLength(2);
		start(packageLabel, 'Reports');
		await settle();
		expect(http.mock.calls.map(([url]) => url)).toEqual([nativePath, path]);
		expect(request).toHaveBeenCalledOnce();
		held.resolve(Response.json(published));
		await expect(result).resolves.toBe('saved');
		expect(request.mock.calls).toEqual([[false], [false]]);
		expect(dialog()).toBeNull();
	});

	it.each([
		['request denial', () => Response.json({ detail: 'private detail' }, { status: 403 })],
		[
			'lost reply',
			() => {
				throw new Error('private detail');
			}
		],
		['missing confirmation', () => Response.json(null)],
		['wrong name', () => Response.json({ name: 'other', published: true })],
		['still private', () => Response.json({ name: 'invoice', published: false })],
		['non-boolean', () => Response.json({ name: 'invoice', published: 1 })]
	] as const)('stops on %s after an earlier success, without rollback', async (_case, answer) => {
		const { http, request, result } = refused([native, pack, own('skill', 'later')]);
		http
			.mockResolvedValueOnce(Response.json(nativeReceipt))
			.mockImplementationOnce(async () => answer());
		await settle();
		expect(boxes()).toHaveLength(3);
		start('Reports', packageLabel, 'later name');
		await settle();
		expect(http.mock.calls.map(([url]) => url)).toEqual([nativePath, path]);
		expect(alert()?.textContent?.trim()).toBe(
			'Could not make Uploaded Skill · Reports · invoice public'
		);
		expect(dialog()?.textContent).not.toContain('private detail');
		expect(request).toHaveBeenCalledOnce();
		window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
		await expect(result).resolves.toBeUndefined();
	});

	it.each(['close', 'unmount', 'logout', 'permission', 'workspace', 'last'])(
		'does not advance past an in-flight package on %s',
		async (change) => {
			const { http, request, result } = refused([pack, native]);
			const held = Promise.withResolvers<Response>();
			http.mockReturnValueOnce(held.promise);
			await settle();
			expect(boxes()).toHaveLength(2);
			if (change === 'last') start(packageLabel);
			else start(packageLabel, 'Reports');
			await settle();
			if (change === 'close' || change === 'last')
				window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
			if (change === 'unmount') {
				await unmount(component!);
				component = undefined;
			}
			if (change === 'logout') viewer.set(undefined);
			if (change === 'permission') viewer.set(member({ skills: true }));
			if (change === 'workspace') workspace(false);
			flushSync();
			held.resolve(Response.json(published));
			await settle();
			expect(http.mock.calls.map(([url]) => url)).toEqual([path]);
			expect(request).toHaveBeenCalledOnce();
			if (change === 'permission' || change === 'workspace') {
				expect(alert()).not.toBeNull();
				window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
			}
			await expect(result).resolves.toBeUndefined();
		}
	);

	it('drops a queued package when the workspace is disabled and re-enabled', async () => {
		const { http, request, result } = refused([native, pack]);
		const held = Promise.withResolvers<Response>();
		http.mockReturnValueOnce(held.promise);
		await settle();
		expect(boxes()).toHaveLength(2);
		start('Reports', packageLabel);
		workspace(false);
		expect(boxes()).toHaveLength(1);
		workspace(true);
		expect(box(packageLabel).getAttribute('aria-checked')).toBe('false');
		held.resolve(Response.json(nativeReceipt));
		await settle();
		expect(http.mock.calls.map(([url]) => url)).toEqual([nativePath]);
		expect(request).toHaveBeenCalledOnce();
		expect(alert()?.textContent).toContain(packageLabel);
		window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
		await expect(result).resolves.toBeUndefined();
	});
});
