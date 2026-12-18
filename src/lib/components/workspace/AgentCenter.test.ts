// @vitest-environment jsdom
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount, type ComponentProps } from 'svelte';
import { get } from 'svelte/store';
import { toast } from 'svelte-sonner';
import { goto } from '$app/navigation';
import { getModels } from '$lib/apis';
import {
	deleteModelById,
	getModelItems,
	toggleModelById,
	updateModelAccessGrants
} from '$lib/apis/models';
import { user, workspaceCounts, type SessionUser } from '$lib/stores';
import { i18n } from '../../../../test/ocu-workspace-fixtures';
import type AgentCard from './Models/AgentCard.svelte';
import AgentCenter from './AgentCenter.svelte';

vi.mock('$lib/apis/models', () => ({
	deleteModelById: vi.fn(),
	getModelItems: vi.fn(),
	toggleModelById: vi.fn(),
	updateModelAccessGrants: vi.fn()
}));
vi.mock('$lib/apis', () => ({ getModels: vi.fn() }));
vi.mock('$app/navigation', () => ({ goto: vi.fn() }));
vi.mock('focus-trap', () => import('../../../../test/focus-trap-double'));

type Agent = ComponentProps<typeof AgentCard>['model'];

const TOKEN = 'agent-center-session';
// A loaded machine may take seconds to mount the page: each wait allows 5 s, not the default 1 s,
// and a case allows several waits, so a wait that runs out fails at its own assertion.
const WAIT = { timeout: 5000 };
const CASE = { timeout: 30_000 };

const agent = (id: string): Agent => ({
	id,
	name: `Agent ${id}`,
	is_active: true,
	write_access: true,
	updated_at: 1,
	base_model_id: 'base',
	user: null,
	access_grants: [],
	meta: {}
});
const answer = (items: Agent[], total = items.length) =>
	vi.mocked(getModelItems).mockResolvedValue({ items, total });

// The arguments of one list request, in the order the page passes them.
const request = (query: string, viewOption: string, page: number) => [
	TOKEN,
	query,
	viewOption,
	null,
	'updated_at',
	'desc',
	page
];

let component: ReturnType<typeof mount> | undefined;

// Mounts the page and waits for the mount's one request; each case asserts what renders.
async function render() {
	component = mount(AgentCenter, {
		target: document.body,
		context: new Map<unknown, unknown>([['i18n', i18n]])
	});
	await vi.waitFor(() => expect(getModelItems).toHaveBeenCalledTimes(1), WAIT);
}

const rowIds = () =>
	[...document.body.querySelectorAll('[id^="model-item-"]')].map((row) => row.id);
const tab = (label: string) =>
	[...document.body.querySelectorAll<HTMLButtonElement>('[role="tab"]')].find(
		(button) => button.textContent?.trim() === label
	)!;
const element = <T extends Element>(selector: string) => {
	const found = document.body.querySelector<T>(selector);
	expect(found).not.toBeNull();
	return found!;
};
// Types into the search box; the page sends the query after its 300 ms debounce.
const typeQuery = (value: string) => {
	const input = element<HTMLInputElement>('input[aria-label="Search Agents"]');
	input.value = value;
	input.dispatchEvent(new Event('input', { bubbles: true }));
};
const selected = () =>
	[...document.body.querySelectorAll('[role="tab"][aria-selected="true"]')].map((button) =>
		button.textContent?.trim()
	);

// A reset, not a clear: a red case may leave a `mockResolvedValueOnce` answer queued.
beforeEach(() => {
	vi.resetAllMocks();
	localStorage.token = TOKEN;
	vi.mocked(getModels).mockResolvedValue([]);
	answer([agent('a')]);
	// A module store: the mock reset does not reach it.
	workspaceCounts.set({ models: null, knowledge: null, prompts: null, skills: null, tools: null });
});

afterEach(() => {
	if (component) unmount(component);
	component = undefined;
	document.body.innerHTML = '';
	user.set(undefined);
});

describe('agent center list', CASE, () => {
	it('renders one card per returned agent', async () => {
		answer([agent('a'), agent('b'), agent('c')]);
		await render();

		expect(getModelItems).toHaveBeenLastCalledWith(...request('', '', 1));
		await vi.waitFor(() => expect(rowIds()).toHaveLength(3), WAIT);
		expect(rowIds()).toEqual(['model-item-a', 'model-item-b', 'model-item-c']);
	});

	it('requests 全部 without view_option and 我的 with created', async () => {
		await render();
		expect(getModelItems).toHaveBeenNthCalledWith(1, ...request('', '', 1));
		await vi.waitFor(() => expect(selected()).toEqual(['All']), WAIT);

		tab('Mine').click();
		await vi.waitFor(() => expect(getModelItems).toHaveBeenCalledTimes(2), WAIT);
		expect(getModelItems).toHaveBeenNthCalledWith(2, ...request('', 'created', 1));
		await vi.waitFor(() => expect(selected()).toEqual(['Mine']), WAIT);

		tab('All').click();
		await vi.waitFor(() => expect(getModelItems).toHaveBeenCalledTimes(3), WAIT);
		expect(getModelItems).toHaveBeenNthCalledWith(3, ...request('', '', 1));
		await vi.waitFor(() => expect(selected()).toEqual(['All']), WAIT);

		// The tab already selected changes nothing and requests nothing.
		tab('All').click();
		flushSync();
		await tick();
		expect(getModelItems).toHaveBeenCalledTimes(3);
		expect(selected()).toEqual(['All']);
	});

	it('requests the typed query after the debounce', async () => {
		await render();
		const input = await vi.waitFor(() => {
			const field = document.body.querySelector<HTMLInputElement>(
				'input[aria-label="Search Agents"]'
			);
			expect(field).not.toBeNull();
			return field!;
		}, WAIT);

		// Real timers: vitest 1.6 leaves a timed-out `vi.waitFor` polling, and that poll advances a
		// fake clock, so a red case before this one would fire the debounce early.
		input.value = 'helper';
		input.dispatchEvent(new Event('input', { bubbles: true }));
		flushSync();
		// The debounce holds the request back: the keystroke itself sends nothing.
		expect(vi.mocked(getModelItems).mock.calls).toEqual([request('', '', 1)]);

		await vi.waitFor(() => expect(getModelItems).toHaveBeenCalledTimes(2), WAIT);
		expect(getModelItems).toHaveBeenLastCalledWith(...request('helper', '', 1));
		expect(document.body.querySelector('button[aria-label="Clear search"]')).not.toBeNull();
	});

	it('requests the next page from the pagination control', async () => {
		answer([agent('a')], 31);
		await render();
		const next = await vi.waitFor(() => {
			const button = document.body.querySelector<HTMLButtonElement>('[data-pagination-next]');
			expect(button).not.toBeNull();
			expect(button!.disabled).toBe(false);
			return button!;
		}, WAIT);

		next.click();
		flushSync();
		await vi.waitFor(() => expect(getModelItems).toHaveBeenCalledTimes(2), WAIT);
		expect(getModelItems).toHaveBeenLastCalledWith(...request('', '', 2));
		await vi.waitFor(() => {
			const current = document.body.querySelector('[data-pagination-page][data-selected]');
			expect(current?.textContent?.trim()).toBe('2');
		}, WAIT);
	});

	it('shows the empty text for an empty result', async () => {
		answer([]);
		await render();

		await vi.waitFor(() => expect(document.body.textContent).toContain('No agents found'), WAIT);
		expect(document.body.textContent).toContain(
			'Try adjusting your search or filter to find what you are looking for.'
		);
		expect(rowIds()).toEqual([]);
	});

	it('scrolls the tab bar sideways on a vertical wheel', async () => {
		await render();
		const tablist = await vi.waitFor(() => element<HTMLElement>('[role="tablist"]'), WAIT);
		const bar = tablist.parentElement!;
		expect(bar.scrollLeft).toBe(0);

		const wheel = new WheelEvent('wheel', { deltaY: 40, bubbles: true, cancelable: true });
		bar.dispatchEvent(wheel);
		expect(bar.scrollLeft).toBe(40);
		expect(wheel.defaultPrevented).toBe(true);
	});

	it('clears the search and requests page 1 without a query', async () => {
		answer([agent('a')], 31);
		await render();
		const input = await vi.waitFor(
			() => element<HTMLInputElement>('input[aria-label="Search Agents"]'),
			WAIT
		);
		input.value = 'helper';
		input.dispatchEvent(new Event('input', { bubbles: true }));
		// The debounced request has gone out: no timer of the page outlives the case.
		await vi.waitFor(
			() => expect(getModelItems).toHaveBeenLastCalledWith(...request('helper', '', 1)),
			WAIT
		);
		const next = await vi.waitFor(() => {
			const button = element<HTMLButtonElement>('[data-pagination-next]');
			expect(button.disabled).toBe(false);
			return button;
		}, WAIT);
		next.click();
		await vi.waitFor(
			() => expect(getModelItems).toHaveBeenLastCalledWith(...request('helper', '', 2)),
			WAIT
		);

		element<HTMLButtonElement>('button[aria-label="Clear search"]').click();
		// Page 2 to 1 sends two requests, the reactive one and the handler's: the last one counts.
		await vi.waitFor(
			() => expect(getModelItems).toHaveBeenLastCalledWith(...request('', '', 1)),
			WAIT
		);
		expect(input.value).toBe('');
	});

	it('keeps the search rows when the earlier unfiltered answer lands later', async () => {
		let release!: (value: { items: Agent[]; total: number }) => void;
		vi.mocked(getModelItems)
			.mockReturnValueOnce(new Promise((resolve) => (release = resolve)))
			.mockResolvedValueOnce({ items: [agent('match')], total: 1 });
		await render();
		typeQuery('match');
		await vi.waitFor(() => expect(rowIds()).toEqual(['model-item-match']), WAIT);

		release({ items: [agent('a'), agent('b')], total: 2 });
		// A wait cannot show that nothing happens: let the held answer settle, then read once.
		await new Promise((resolve) => setTimeout(resolve));
		flushSync();
		expect(rowIds()).toEqual(['model-item-match']);
		// Neither the filtered answer nor the stale unfiltered one writes the tab count.
		expect(get(workspaceCounts).models).toBeNull();
	});

	it('writes the tab count only for the unfiltered list', async () => {
		const count = () => get(workspaceCounts).models;
		const step = async (id: string, total: number, act: () => void) => {
			answer([agent(id)], total);
			act();
			await vi.waitFor(() => expect(rowIds()).toEqual([`model-item-${id}`]), WAIT);
		};
		workspaceCounts.update((counts) => ({ ...counts, models: 99 }));

		answer([agent('t0')], 10);
		await render();
		await vi.waitFor(() => expect(rowIds()).toEqual(['model-item-t0']), WAIT);
		expect(count()).toBe(10);
		await step('t1', 11, () => tab('Mine').click());
		expect(count()).toBe(10);
		await step('t2', 12, () => tab('All').click());
		expect(count()).toBe(12);
		await step('t3', 13, () => typeQuery('helper'));
		expect(count()).toBe(12);
		await step('t4', 14, () =>
			element<HTMLButtonElement>('button[aria-label="Clear search"]').click()
		);
		expect(count()).toBe(14);
		expect(vi.mocked(getModelItems).mock.calls).toEqual([
			request('', '', 1),
			request('', 'created', 1),
			request('', '', 1),
			request('helper', '', 1),
			request('', '', 1)
		]);
	});

	it('sends no search request once the page is destroyed', async () => {
		await render();
		typeQuery('late');
		unmount(component!);
		// afterEach unmounts only a mounted page.
		component = undefined;

		await new Promise((resolve) => setTimeout(resolve, 400));
		expect(vi.mocked(getModelItems).mock.calls).toEqual([request('', '', 1)]);
	});
});

const WILDCARD = { principal_type: 'user', principal_id: '*', permission: 'read' };
// An id with a slash, a space and an ampersand: each needs encoding in a URL.
const ODD_ID = 'team/a b&c';

const admin = () =>
	user.set({
		id: 'admin-1',
		email: 'admin@example.com',
		name: 'Admin',
		role: 'admin',
		profile_image_url: '',
		permissions: {}
	} as SessionUser);
const row = (id: string) => {
	const found = document.getElementById(`model-item-${id}`);
	expect(found).not.toBeNull();
	return found!;
};
const dialog = (title: string) =>
	document.body.querySelector<HTMLElement>(`[role="dialog"][aria-label="${title}"]`);
const dialogButton = (title: string, label: string) =>
	[...(dialog(title)?.querySelectorAll<HTMLButtonElement>('button') ?? [])].find(
		(button) => button.textContent?.trim() === label
	);
const deleteButton = (id: string) =>
	row(id).querySelector<HTMLButtonElement>('button[aria-label="Delete"]')!;
const enableSwitch = (id: string) =>
	row(id).querySelector<HTMLButtonElement>('[role="switch"][aria-label="Enabled"]')!;
const disabledMark = (id: string) => row(id).querySelector('[data-cy="agent-card-disabled"]');
const summon = (id: string) =>
	[...row(id).querySelectorAll('a')].find((anchor) => anchor.textContent?.trim() === 'Summon');
const settle = () => new Promise((resolve) => setTimeout(resolve));
// An answer the case settles itself.
const held = <T>() => {
	let resolve!: (value: T) => void;
	let reject!: (reason: unknown) => void;
	const promise = new Promise<T>((res, rej) => ([resolve, reject] = [res, rej]));
	return { promise, resolve, reject };
};

describe('agent center actions', CASE, () => {
	// jsdom has no Web Animations API, which the page's delete dialog calls in its intro.
	// The dialog only animates in, so an animation that never finishes changes nothing we read.
	beforeAll(() => {
		Element.prototype.animate = () =>
			({ cancel() {}, onfinish: null, effect: null }) as unknown as Animation;
	});
	afterAll(() => {
		delete (Element.prototype as Partial<Element>).animate;
	});

	it('deletes after the confirmation and drops the card', async () => {
		vi.mocked(getModelItems)
			.mockResolvedValueOnce({ items: [agent('a'), agent('b')], total: 2 })
			.mockResolvedValueOnce({ items: [agent('b')], total: 1 });
		vi.mocked(deleteModelById).mockResolvedValue(true);
		await render();
		await vi.waitFor(() => expect(rowIds()).toEqual(['model-item-a', 'model-item-b']), WAIT);

		deleteButton('a').click();
		await vi.waitFor(() => expect(dialog('Confirm your action')).not.toBeNull(), WAIT);
		expect(deleteModelById).not.toHaveBeenCalled();

		dialogButton('Confirm your action', 'Confirm')!.click();
		await vi.waitFor(() => expect(deleteModelById).toHaveBeenCalledTimes(1), WAIT);
		expect(deleteModelById).toHaveBeenCalledWith(TOKEN, 'a', false);
		await vi.waitFor(() => expect(rowIds()).toEqual(['model-item-b']), WAIT);
		expect(getModelItems).toHaveBeenLastCalledWith(...request('', '', 1));
	});

	it('asks again for a refused delete with dependents and repeats it confirmed', async () => {
		// The client throws the 409's `detail` itself.
		vi.mocked(deleteModelById)
			.mockRejectedValueOnce({
				code: 'agent_has_dependents',
				message: 'server message 7f3e',
				dependents: [{ id: 't1', name: 'Research team' }]
			})
			.mockResolvedValueOnce(true);
		await render();
		await vi.waitFor(() => expect(rowIds()).toEqual(['model-item-a']), WAIT);

		deleteButton('a').click();
		await vi.waitFor(() => expect(dialog('Confirm your action')).not.toBeNull(), WAIT);
		dialogButton('Confirm your action', 'Confirm')!.click();

		await vi.waitFor(() => expect(dialog('Delete this agent?')).not.toBeNull(), WAIT);
		expect(dialog('Delete this agent?')!.textContent).toContain('Research team');
		expect(vi.mocked(deleteModelById).mock.calls).toEqual([[TOKEN, 'a', false]]);

		dialogButton('Delete this agent?', 'Delete')!.click();
		await vi.waitFor(() => expect(deleteModelById).toHaveBeenCalledTimes(2), WAIT);
		expect(deleteModelById).toHaveBeenLastCalledWith(TOKEN, 'a', true);
	});

	it('toggles the agent off through the enable switch', async () => {
		await render();
		await vi.waitFor(() => expect(rowIds()).toEqual(['model-item-a']), WAIT);
		expect(row('a').querySelector('[data-cy="agent-card-disabled"]')).toBeNull();

		enableSwitch('a').click();
		await vi.waitFor(() => expect(toggleModelById).toHaveBeenCalledTimes(1), WAIT);
		expect(toggleModelById).toHaveBeenCalledWith(TOKEN, 'a');
		await vi.waitFor(
			() => expect(row('a').querySelector('[data-cy="agent-card-disabled"]')).not.toBeNull(),
			WAIT
		);
		await vi.waitFor(() => expect(getModels).toHaveBeenCalledTimes(1), WAIT);
	});

	it('waits for the toggle answer before reading the models again', async () => {
		const reply = held<unknown>();
		vi.mocked(toggleModelById).mockReturnValueOnce(reply.promise);
		await render();
		await vi.waitFor(() => expect(rowIds()).toEqual(['model-item-a']), WAIT);

		enableSwitch('a').click();
		await vi.waitFor(() => expect(disabledMark('a')).not.toBeNull(), WAIT);
		await settle();
		expect(getModels).not.toHaveBeenCalled();

		reply.resolve(null);
		await vi.waitFor(() => expect(getModels).toHaveBeenCalledTimes(1), WAIT);
	});

	it('shows a failed toggle and sets the card back', async () => {
		const errors = vi.spyOn(toast, 'error');
		try {
			const reply = held<unknown>();
			vi.mocked(toggleModelById).mockReturnValueOnce(reply.promise);
			await render();
			await vi.waitFor(() => expect(rowIds()).toEqual(['model-item-a']), WAIT);

			enableSwitch('a').click();
			await vi.waitFor(() => expect(disabledMark('a')).not.toBeNull(), WAIT);
			expect(enableSwitch('a').getAttribute('aria-checked')).toBe('false');
			expect(summon('a')).toBeUndefined();

			reply.reject({ detail: 'server message 9d1c' });
			await vi.waitFor(() => expect(errors).toHaveBeenCalledWith('server message 9d1c'), WAIT);
			await vi.waitFor(() => expect(getModels).toHaveBeenCalledTimes(1), WAIT);
			expect(errors.mock.invocationCallOrder[0]).toBeLessThan(
				vi.mocked(getModels).mock.invocationCallOrder[0]
			);
			await vi.waitFor(() => expect(disabledMark('a')).toBeNull(), WAIT);
			expect(enableSwitch('a').getAttribute('aria-checked')).toBe('true');
			expect(summon('a')).toBeDefined();
			expect(toggleModelById).toHaveBeenCalledTimes(1);
		} finally {
			errors.mockRestore();
		}
	});

	// Off, then on, both refused in click order: undoing each flip ends on, while restoring the
	// value seen before each click would end off.
	it('undoes each of two failed toggles', async () => {
		const errors = vi.spyOn(toast, 'error');
		try {
			const [first, second] = [held<unknown>(), held<unknown>()];
			vi.mocked(toggleModelById)
				.mockReturnValueOnce(first.promise)
				.mockReturnValueOnce(second.promise);
			await render();
			await vi.waitFor(() => expect(rowIds()).toEqual(['model-item-a']), WAIT);

			enableSwitch('a').click();
			await vi.waitFor(() => expect(toggleModelById).toHaveBeenCalledTimes(1), WAIT);
			enableSwitch('a').click();
			await vi.waitFor(() => expect(toggleModelById).toHaveBeenCalledTimes(2), WAIT);

			first.reject({ detail: 'first refusal' });
			await vi.waitFor(() => expect(errors).toHaveBeenCalledTimes(1), WAIT);
			second.reject({ detail: 'second refusal' });
			await vi.waitFor(() => expect(errors).toHaveBeenCalledTimes(2), WAIT);
			await vi.waitFor(() => expect(getModels).toHaveBeenCalledTimes(2), WAIT);
			// A wait could pass on the state between the answers: settle, then read once.
			await settle();
			flushSync();
			expect(enableSwitch('a').getAttribute('aria-checked')).toBe('true');
			expect(disabledMark('a')).toBeNull();
			expect(toggleModelById).toHaveBeenCalledTimes(2);
		} finally {
			errors.mockRestore();
		}
	});

	// A list answer applied while the toggle is pending already holds the stored value (#1170).
	it('keeps the list answer after a failed toggle', async () => {
		const errors = vi.spyOn(toast, 'error');
		try {
			const reply = held<unknown>();
			vi.mocked(toggleModelById).mockReturnValueOnce(reply.promise);
			await render();
			await vi.waitFor(() => expect(rowIds()).toEqual(['model-item-a']), WAIT);

			enableSwitch('a').click();
			await vi.waitFor(() => expect(disabledMark('a')).not.toBeNull(), WAIT);

			typeQuery('a');
			await vi.waitFor(() => expect(getModelItems).toHaveBeenCalledTimes(2), WAIT);
			// A call count proves the request was sent, not applied: wait for the answer on the card.
			await vi.waitFor(() => {
				expect(disabledMark('a')).toBeNull();
				expect(enableSwitch('a').getAttribute('aria-checked')).toBe('true');
			}, WAIT);

			reply.reject({ detail: 'server message 4e7a' });
			await vi.waitFor(() => expect(errors).toHaveBeenCalledWith('server message 4e7a'), WAIT);
			await vi.waitFor(() => expect(getModels).toHaveBeenCalledTimes(1), WAIT);
			await settle();
			flushSync();
			expect(enableSwitch('a').getAttribute('aria-checked')).toBe('true');
			expect(disabledMark('a')).toBeNull();
			expect(summon('a')).toBeDefined();
		} finally {
			errors.mockRestore();
		}
	});

	it('publishes through the flow and stores the answer', async () => {
		admin();
		vi.mocked(updateModelAccessGrants).mockResolvedValue({ access_grants: [WILDCARD] });
		await render();
		await vi.waitFor(() => expect(rowIds()).toEqual(['model-item-a']), WAIT);
		expect(row('a').querySelector('[data-cy="agent-card-unpublished"]')).not.toBeNull();

		row('a').querySelector<HTMLButtonElement>('[role="switch"][aria-label="Publish"]')!.click();
		await vi.waitFor(() => expect(updateModelAccessGrants).toHaveBeenCalledTimes(1), WAIT);
		expect(updateModelAccessGrants).toHaveBeenCalledWith(TOKEN, 'a', 'Agent a', [WILDCARD], false);
		await vi.waitFor(
			() => expect(row('a').querySelector('[data-cy="agent-card-unpublished"]')).toBeNull(),
			WAIT
		);
	});

	it('opens the editor with the id encoded', async () => {
		answer([agent(ODD_ID)]);
		await render();
		await vi.waitFor(() => expect(rowIds()).toEqual([`model-item-${ODD_ID}`]), WAIT);

		row(ODD_ID).querySelector<HTMLButtonElement>('button[aria-label="Edit"]')!.click();
		expect(goto).toHaveBeenCalledWith('/workspace/models/edit?id=team%2Fa%20b%26c');
	});

	it('links summon to a chat with the id encoded', async () => {
		answer([agent(ODD_ID)]);
		await render();
		await vi.waitFor(() => expect(rowIds()).toEqual([`model-item-${ODD_ID}`]), WAIT);

		const link = [...row(ODD_ID).querySelectorAll('a')].find(
			(anchor) => anchor.textContent?.trim() === 'Summon'
		);
		expect(link?.getAttribute('href')).toBe('/?models=team%2Fa%20b%26c');
	});
});
