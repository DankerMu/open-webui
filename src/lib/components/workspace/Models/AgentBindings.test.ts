// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import type { Writable } from 'svelte/store';
import { config, functions, tools, user, type SessionUser } from '$lib/stores';
import { i18n } from '../../../../../test/ocu-workspace-fixtures';
import AgentBindings from './AgentBindings.svelte';

// The real Knowledge imports the file viewers and fetches on mount; the double shows the bound list.
vi.mock(
	'$lib/components/workspace/Models/Knowledge.svelte',
	() => import('../../../../../test/KnowledgeDouble.svelte')
);

type Item = { id: string; name: string; type?: string; is_global?: boolean; meta?: object };
type Bindings = {
	knowledge: Item[];
	toolIds: string[];
	skillIds: string[];
	ocuSkills: string[];
	filterIds: string[];
	defaultFilterIds: string[];
	actionIds: string[];
};

// Both stores are declared `writable(null)`; the editor's onMount fills them with these lists.
const fill = <T>(store: Writable<T>, value: Item[] | null) => store.set(value as T);
const plain: Item = { id: 'filter_plain', name: 'Plain Filter', type: 'filter' };
const toggleA: Item = { id: 'filter_a', name: 'Toggle A', type: 'filter', meta: { toggle: true } };
const toggleB: Item = { id: 'filter_b', name: 'Toggle B', type: 'filter', meta: { toggle: true } };
const actionA: Item = { id: 'action_a', name: 'Action A', type: 'action' };
const actionB: Item = { id: 'action_b', name: 'Action B', type: 'action' };
const allFunctions = [plain, toggleA, toggleB, actionA, actionB];
const kbA: Item = { id: 'kb_a', name: 'KB A', type: 'collection' };
const kbB: Item = { id: 'kb_b', name: 'KB B', type: 'collection' };
const skills = [
	{ id: 'skill_a', name: 'Skill A' },
	{ id: 'skill_b', name: 'Skill B' },
	{ id: 'skill_c', name: 'Skill C' }
];
const given = (): Bindings => ({
	knowledge: [kbA, kbB],
	toolIds: ['tool_a', 'tool_b'],
	skillIds: ['skill_a', 'skill_b'],
	ocuSkills: ['skill_a', 'weekly'],
	filterIds: ['filter_plain', 'filter_a', 'filter_b'],
	defaultFilterIds: ['filter_a', 'filter_b'],
	actionIds: ['action_a', 'action_b']
});

let component: Record<string, unknown> | undefined;

function render(bindings: Bindings, functionList: Item[] | null = allFunctions, agent?: boolean) {
	fill(tools, [
		{ id: 'tool_a', name: 'Tool A' },
		{ id: 'tool_b', name: 'Tool B' },
		{ id: 'tool_c', name: 'Tool C' }
	]);
	fill(functions, functionList);
	const state = { ...bindings };
	const target = document.createElement('div');
	document.body.append(target);
	component = mount(AgentBindings, {
		target,
		props: {
			get knowledge() {
				return state.knowledge;
			},
			set knowledge(value: Item[]) {
				state.knowledge = value;
			},
			get toolIds() {
				return state.toolIds;
			},
			set toolIds(value: string[]) {
				state.toolIds = value;
			},
			get skillIds() {
				return state.skillIds;
			},
			set skillIds(value: string[]) {
				state.skillIds = value;
			},
			get ocuSkills() {
				return state.ocuSkills;
			},
			set ocuSkills(value: string[]) {
				state.ocuSkills = value;
			},
			get filterIds() {
				return state.filterIds;
			},
			set filterIds(value: string[]) {
				state.filterIds = value;
			},
			get defaultFilterIds() {
				return state.defaultFilterIds;
			},
			set defaultFilterIds(value: string[]) {
				state.defaultFilterIds = value;
			},
			get actionIds() {
				return state.actionIds;
			},
			set actionIds(value: string[]) {
				state.actionIds = value;
			},
			skills,
			...(agent === undefined ? {} : { agent })
		},
		context: new Map<unknown, unknown>([['i18n', i18n]])
	});
	flushSync();
	return state;
}

// A selector's root, found by its heading: the toggle filter's checkbox appears under two headings.
function section(title: string) {
	const heading = [...document.querySelectorAll('div.text-gray-500')].find(
		(node) => node.textContent?.trim() === title
	);
	return heading?.parentElement?.parentElement ?? null;
}
const checkbox = (title: string, name: string) =>
	section(title)?.querySelector<HTMLButtonElement>(`[role="checkbox"][aria-label="${name}"]`) ??
	null;
const checkedNames = (title: string) =>
	[...(section(title)?.querySelectorAll('[role="checkbox"][aria-checked="true"]') ?? [])].map(
		(node) => node.getAttribute('aria-label')
	);
const knowledgeShown = () =>
	[...document.querySelectorAll('[data-knowledge-double]')].map((node) => node.textContent);

afterEach(async () => {
	if (component) await unmount(component);
	component = undefined;
	document.body.replaceChildren();
	fill(tools, null);
	fill(functions, null);
	user.set(undefined);
	config.set(undefined);
	localStorage.removeItem('token');
	vi.unstubAllGlobals();
});

describe('agent bindings', () => {
	it('shows each given selection, and only those', () => {
		render(given());
		expect(knowledgeShown()).toEqual(['KB A', 'KB B']);
		expect(checkedNames('Tools')).toEqual(['Tool A', 'Tool B']);
		expect(checkedNames('Skills')).toEqual(['Skill A', 'Skill B']);
		expect(checkedNames('Filters')).toEqual(['Plain Filter', 'Toggle A', 'Toggle B']);
		expect(checkedNames('Default Filters')).toEqual(['Toggle A', 'Toggle B']);
		expect(checkedNames('Actions')).toEqual(['Action A', 'Action B']);
		expect(document.querySelectorAll('hr')).toHaveLength(1);
	});

	it('reports the knowledge list without an unchecked item through the setter', () => {
		const state = render(given());
		document.querySelector<HTMLButtonElement>('[data-knowledge-double="kb_a"]')!.click();
		flushSync();
		expect(state).toEqual({ ...given(), knowledge: [kbB] });
	});

	it.each([
		['toolIds', 'Tools', 'Tool A', ['tool_b']],
		['skillIds', 'Skills', 'Skill B', ['skill_a']],
		['filterIds', 'Filters', 'Plain Filter', ['filter_a', 'filter_b']],
		['defaultFilterIds', 'Default Filters', 'Toggle A', ['filter_b']],
		['actionIds', 'Actions', 'Action B', ['action_a']]
	] as const)('reports %s without the item unchecked under %s', (key, title, name, rest) => {
		const state = render(given());
		checkbox(title, name)!.click();
		flushSync();
		expect(state).toEqual({ ...given(), [key]: rest });
	});

	it.each([
		['a toggle filter neither selected nor global', false, [plain, toggleA], ['filter_plain']],
		['a selected toggle filter', true, [plain, toggleA], ['filter_a']],
		['a global toggle filter', true, [plain, { ...toggleA, is_global: true }], []],
		['a selected filter without toggle', false, [plain, actionA], ['filter_plain']]
	])('given %s, the default-filter selector shows: %s', (_case, shown, list, filterIds) => {
		render({ ...given(), filterIds, defaultFilterIds: [] }, list);
		expect(section('Filters')).not.toBeNull();
		expect(section('Default Filters') !== null).toBe(shown);
	});

	it.each([
		[
			'set',
			true,
			'To select default filters here, enable toggleable filters for this agent first.'
		],
		[
			'unset',
			undefined,
			'To select default filters here, enable toggleable filters for this model first.'
		]
	])('with agent %s, the default-filter hint names its subject', (_case, agent, hint) => {
		render(
			{ ...given(), filterIds: [], defaultFilterIds: [] },
			[{ ...toggleA, is_global: true }],
			agent
		);
		const texts = [...(section('Default Filters')?.querySelectorAll('div') ?? [])].map((node) =>
			node.textContent?.trim()
		);
		expect(texts).toContain(hint);
	});

	it.each([
		['no function', null],
		['only a pipe function', [{ id: 'pipe_a', name: 'Pipe A', type: 'pipe' }]]
	])('with %s renders neither filters nor actions nor the divider', (_case, list) => {
		render(given(), list);
		expect(section('Tools')).not.toBeNull();
		expect(section('Skills')).not.toBeNull();
		expect(section('Filters')).toBeNull();
		expect(section('Default Filters')).toBeNull();
		expect(section('Actions')).toBeNull();
		expect(document.querySelector('hr')).toBeNull();
	});

	it('with an action and no filter renders the divider and the actions only', () => {
		render(given(), [actionA]);
		expect(section('Filters')).toBeNull();
		expect(checkedNames('Actions')).toEqual(['Action A']);
		expect(document.querySelectorAll('hr')).toHaveLength(1);
	});
});

describe('readable skills in the agent editor', () => {
	const readable = {
		kind: 'native',
		key: 'skill_a',
		name: 'Unadded',
		is_active: true,
		description: null,
		display_name: null,
		owner: null,
		owned: false,
		added: false,
		published: false,
		enabled: false,
		write_access: false,
		updated_at: 1,
		default_enabled: false
	};
	const inactive = { ...readable, key: 'skill_b', name: 'Archived', is_active: false };
	const login = () => user.set({ id: 'author', role: 'user' } as SessionUser);
	function open(fetch: (url: string) => unknown, ids = ['skill_b', 'missing', 'skill_a']) {
		localStorage.token = 'session';
		login();
		vi.stubGlobal('fetch', fetch);
		return render({ ...given(), skillIds: ids }, null, true);
	}
	const complete = () => Response.json({ items: [readable, inactive], total: 2 });
	const workspace = (enabled: boolean) =>
		config.set({ features: { enable_ocu_workspace: enabled } } as never);
	const pack = {
		...readable,
		kind: 'uploaded',
		name: 'skill_a',
		display_name: 'Invoice',
		default_enabled: true,
		disabled: true
	};
	const weekly = { ...readable, kind: 'uploaded', key: 'weekly', name: 'weekly', disabled: false };
	const storedNames = ['Turned off for me · Invoice · skill_a', 'Not added · weekly'];
	const packages = () => Response.json({ items: [pack, weekly], total: 2 });
	function withPackages(reply: () => Response | Promise<Response>, enabled = true) {
		workspace(enabled);
		const fetch = vi.fn((url: string) => (url.includes('kind=uploaded') ? reply() : complete()));
		const state = open(fetch, ['skill_a']);
		return { state, fetch };
	}

	it('distinguishes default availability and a personal disable before adding', async () => {
		const { state } = withPackages(() =>
			Response.json({
				items: [
					{ ...weekly, disabled: true },
					{ ...pack, disabled: false, enabled: true }
				],
				total: 2
			})
		);
		await vi.waitFor(() =>
			expect(checkedNames('Script package')).toEqual([
				'Available · Invoice · skill_a',
				'Not added · Turned off for me · weekly'
			])
		);
		expect(state.ocuSkills).toEqual(['skill_a', 'weekly']);
	});

	it('hides stale labels immediately and marks lost access only after a complete read', async () => {
		const retry = Promise.withResolvers<Response>();
		const reply = vi.fn().mockResolvedValueOnce(packages()).mockReturnValueOnce(retry.promise);
		const { state } = withPackages(reply);
		await vi.waitFor(() => expect(checkedNames('Script package')).toEqual(storedNames));
		login();
		flushSync();
		expect(checkedNames('Script package')).toEqual(['skill_a', 'weekly']);
		expect(section('Script package')?.textContent).not.toContain('Invoice');
		retry.resolve(Response.json({ items: [weekly], total: 1 }));
		await vi.waitFor(() =>
			expect(checkedNames('Script package')).toEqual([
				'Unavailable · skill_a',
				'Not added · weekly'
			])
		);
		expect(state.ocuSkills).toEqual(['skill_a', 'weekly']);
		checkbox('Script package', 'Unavailable · skill_a')!.click();
		flushSync();
		expect(state.ocuSkills).toEqual(['weekly']);
		expect(state.skillIds).toEqual(['skill_a']);
	});

	it('keeps English keys and native IDs separate, including a shared key', async () => {
		const { state } = withPackages(packages);
		await vi.waitFor(() => expect(checkedNames('Script package')).toEqual(storedNames));
		expect(checkedNames('Skills')).toEqual(['Unadded']);
		checkbox('Script package', storedNames[0])!.click();
		flushSync();
		expect(state.ocuSkills).toEqual(['weekly']);
		expect(state.skillIds).toEqual(['skill_a']);
		checkbox('Skills', 'Unadded')!.click();
		flushSync();
		expect(state.ocuSkills).toEqual(['weekly']);
		expect(state.skillIds).toEqual([]);
	});

	it('retains package keys on a failed listing, then retries only packages', async () => {
		const reply = vi
			.fn()
			.mockResolvedValueOnce(new Response(null, { status: 403 }))
			.mockResolvedValueOnce(packages());
		const { state, fetch } = withPackages(reply);
		await vi.waitFor(() =>
			expect(section('Script package')?.querySelector('[role="alert"]')).toBeTruthy()
		);
		expect(checkedNames('Script package')).toEqual(['skill_a', 'weekly']);
		expect(checkedNames('Skills')).toEqual(['Unadded']);
		[...section('Script package')!.querySelectorAll('button')]
			.find((button) => button.textContent?.trim() === 'Retry')!
			.click();
		await vi.waitFor(() => expect(checkedNames('Script package')).toEqual(storedNames));
		expect(state.ocuSkills).toEqual(['skill_a', 'weekly']);
		expect(fetch).toHaveBeenCalledTimes(3);
	});

	it('does not expose package choices from a superseded list or a replaced login', async () => {
		const old = Promise.withResolvers<Response>();
		const reply = vi
			.fn()
			.mockReturnValueOnce(old.promise)
			.mockResolvedValueOnce(Response.json({ items: [], total: 0 }));
		const { state } = withPackages(reply);
		await vi.waitFor(() => expect(reply).toHaveBeenCalledOnce());
		login();
		await vi.waitFor(() =>
			expect(checkedNames('Script package')).toEqual([
				'Unavailable · skill_a',
				'Unavailable · weekly'
			])
		);
		old.resolve(packages());
		await new Promise((resolve) => setTimeout(resolve, 0));
		expect(section('Script package')?.textContent).not.toContain('Invoice');
		user.set({ id: 'other', role: 'user' } as SessionUser);
		flushSync();
		expect(checkedNames('Script package')).toEqual([]);
		expect(reply).toHaveBeenCalledTimes(2);
		expect(state.ocuSkills).toEqual(['skill_a', 'weekly']);
	});

	it('hides the picker while workspace is off, including across a pending read', async () => {
		const old = Promise.withResolvers<Response>();
		const reply = vi.fn().mockReturnValueOnce(old.promise).mockResolvedValueOnce(packages());
		const { state } = withPackages(reply, false);
		await vi.waitFor(() => expect(checkedNames('Skills')).toEqual(['Unadded']));
		expect(section('Script package')).toBeNull();
		expect(reply).not.toHaveBeenCalled();
		workspace(true);
		await vi.waitFor(() => expect(reply).toHaveBeenCalledOnce());
		workspace(false);
		flushSync();
		old.resolve(Response.json({ items: [], total: 0 }));
		expect(section('Script package')).toBeNull();
		expect(state.ocuSkills).toEqual(['skill_a', 'weekly']);
		workspace(true);
		await vi.waitFor(() => expect(checkedNames('Script package')).toEqual(storedNames));
		expect(reply).toHaveBeenCalledTimes(2);
	});

	it('does not remount a retired form’s package keys in a later login', async () => {
		const reply = vi.fn(packages);
		const { state } = withPackages(reply, false);
		await vi.waitFor(() => expect(checkedNames('Skills')).toEqual(['Unadded']));
		user.set({ id: 'other', role: 'user' } as SessionUser);
		workspace(true);
		flushSync();
		expect(reply).not.toHaveBeenCalled();
		expect(checkedNames('Script package')).toEqual([]);
		expect(state.ocuSkills).toEqual(['skill_a', 'weekly']);
	});

	it('keeps saved order and lets the author remove just the inaccessible key', async () => {
		const fetch = vi.fn().mockResolvedValue(complete());
		const state = open(fetch);
		await vi.waitFor(() =>
			expect(checkedNames('Skills')).toEqual([
				'Inactive (cannot run) · Archived',
				'Unavailable · missing',
				'Unadded'
			])
		);
		expect(fetch).toHaveBeenCalledOnce();
		expect(section('Skills')!.textContent).not.toContain('Skill B');
		checkbox('Skills', 'Unavailable · missing')!.click();
		flushSync();
		expect(state.skillIds).toEqual(['skill_b', 'skill_a']);
		expect(state.toolIds).toEqual(given().toolIds);
	});

	it('keeps a missing id removable even when there are no choices', async () => {
		const state = open(vi.fn().mockResolvedValue(Response.json({ items: [], total: 0 })), [
			'orphan'
		]);
		await vi.waitFor(() => expect(section('Skills')!.textContent).toContain('No skills found'));
		checkbox('Skills', 'Unavailable · orphan')!.click();
		flushSync();
		expect(state.skillIds).toEqual([]);
	});

	it('discards a partial listing without discarding saved ids and retries from page one', async () => {
		const items = Array.from({ length: 30 }, (_, i) => ({ ...readable, key: 'item-' + i }));
		const fetch = vi
			.fn()
			.mockResolvedValueOnce(Response.json({ items, total: 31 }))
			.mockResolvedValueOnce(new Response('denied', { status: 403 }))
			.mockResolvedValueOnce(complete());
		const state = open(fetch, ['item-0', 'skill_a']);
		const retry = () =>
			[...section('Skills')!.querySelectorAll('button')].find(
				(b) => b.textContent?.trim() === 'Retry'
			);
		await vi.waitFor(() => expect(retry()).toBeDefined());
		expect(section('Skills')!.textContent).not.toContain('Unadded');
		expect(state.skillIds).toEqual(['item-0', 'skill_a']);
		retry()!.click();
		await vi.waitFor(() =>
			expect(checkedNames('Skills')).toEqual(['Unavailable · item-0', 'Unadded'])
		);
		expect(
			fetch.mock.calls.map(([url]) => new URL(url, 'http://localhost').searchParams.get('page'))
		).toEqual(['1', '2', '1']);
		expect(state.skillIds).toEqual(['item-0', 'skill_a']);
	});

	it('does not reintroduce a revoked name after a newer profile read', async () => {
		const old = Promise.withResolvers<Response>();
		const fetch = vi
			.fn()
			.mockReturnValueOnce(old.promise)
			.mockResolvedValueOnce(Response.json({ items: [], total: 0 }));
		const state = open(fetch, ['skill_a']);
		await vi.waitFor(() => expect(fetch).toHaveBeenCalledOnce());
		login();
		await vi.waitFor(() => expect(checkedNames('Skills')).toEqual(['Unavailable · skill_a']));
		expect(fetch.mock.calls[0][1].signal.aborted).toBe(true);
		old.resolve(complete());
		await new Promise((resolve) => setTimeout(resolve, 0));
		expect(checkedNames('Skills')).toEqual(['Unavailable · skill_a']);
		expect(state.skillIds).toEqual(['skill_a']);
	});

	it.each(['viewer', 'credential'])('retires the old choices on a change of %s', async (change) => {
		const fetch = vi.fn().mockResolvedValueOnce(complete());
		const state = open(fetch, ['skill_a']);
		await vi.waitFor(() => expect(checkedNames('Skills')).toEqual(['Unadded']));
		if (change === 'viewer') user.set({ id: 'other', role: 'user' } as SessionUser);
		else {
			localStorage.removeItem('token');
			window.dispatchEvent(new Event('storage'));
		}
		flushSync();
		expect(checkedNames('Skills')).toEqual([]);
		expect(section('Skills')!.textContent).not.toContain('Unadded');
		expect(fetch).toHaveBeenCalledOnce();
		expect(state.skillIds).toEqual(['skill_a']);
	});
});
