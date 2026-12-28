// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import { fromStore, writable } from 'svelte/store';
import type { SessionUser } from '$lib/stores';
import type { MissingEntry } from '$lib/utils/agent-publish';
import { i18n } from '../../../../../test/ocu-workspace-fixtures';
import PublishBlockedDialog from './PublishBlockedDialog.svelte';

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
	it('offers no checkbox and no button for a member, an LLM or an uploaded Skill', () => {
		render([own('llm', 'gpt'), own('agent', 'helper'), own('uploaded_skill', 'u1')], undefined, {
			user: admin
		});
		expect(boxes()).toHaveLength(0);
		expect(together()).toBeNull();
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
