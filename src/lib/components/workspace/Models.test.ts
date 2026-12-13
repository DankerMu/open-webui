// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount, type ComponentProps } from 'svelte';
import { getModelItems } from '$lib/apis/models';
import { getGroups } from '$lib/apis/groups';
import { i18n } from '../../../../test/ocu-workspace-fixtures';
import type AgentCard from './Models/AgentCard.svelte';
import Models from './Models.svelte';

vi.mock('$lib/apis/models', () => ({
	deleteModelById: vi.fn(),
	getModelItems: vi.fn(),
	toggleModelById: vi.fn(),
	updateModelAccessGrants: vi.fn()
}));
vi.mock('$lib/apis', () => ({ getModels: vi.fn() }));
vi.mock('$lib/apis/groups', () => ({ getGroups: vi.fn() }));
vi.mock('$app/navigation', () => ({ goto: vi.fn() }));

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
	component = mount(Models, {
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
const selected = () =>
	[...document.body.querySelectorAll('[role="tab"][aria-selected="true"]')].map((button) =>
		button.textContent?.trim()
	);

describe('agent center list', CASE, () => {
	beforeEach(() => {
		vi.clearAllMocks();
		localStorage.token = TOKEN;
		vi.mocked(getGroups).mockResolvedValue([]);
		answer([agent('a')]);
	});

	afterEach(() => {
		if (component) unmount(component);
		component = undefined;
		document.body.innerHTML = '';
	});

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

	it('requests the typed query after the debounce, from page 1', async () => {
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
});
