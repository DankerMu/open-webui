// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount, type ComponentProps } from 'svelte';
import { get, writable } from 'svelte/store';
import { SvelteMap } from 'svelte/reactivity';
import { user, type SessionUser } from '$lib/stores';
import type { ReferenceElement } from 'tippy.js';
import { i18n } from '../../../../../test/ocu-workspace-fixtures';
import AgentCard from './AgentCard.svelte';

type Model = ComponentProps<typeof AgentCard>['model'];

const writer: Model = {
	id: 'helper',
	name: 'Helper',
	is_active: true,
	write_access: true,
	updated_at: 0,
	base_model_id: 'llm-x',
	user: { name: 'ada', email: 'ada@example.com' },
	access_grants: [],
	meta: { description: 'Writes reports' }
};
const reader: Model = { ...writer, write_access: false };

let component: Record<string, unknown> | undefined;
const mocks = () => ({
	onEdit: vi.fn<[], void>(),
	onDelete: vi.fn<[], void>(),
	onActiveChange: vi.fn<[boolean], void>()
});
let callbacks = mocks();
// Apart from `callbacks`, whose counts the cases above compare as three.
let onPublishChange = vi.fn<[boolean], void>();
// Reactive, as the page's each block is: `pass` gives the mounted card a row again.
const props = new SvelteMap<'model' | 'publishBusy', unknown>();

function render(model: Model, language?: string) {
	const context = language ? writable({ ...get(i18n), language }) : i18n;
	callbacks = mocks();
	onPublishChange = vi.fn<[boolean], void>();
	props.set('model', model);
	props.set('publishBusy', false);
	component = mount(AgentCard, {
		target: document.body,
		props: {
			get model() {
				return props.get('model') as Model;
			},
			get publishBusy() {
				return props.get('publishBusy') as boolean;
			},
			...callbacks,
			onPublishChange: (published: boolean) => onPublishChange(published)
		},
		context: new Map<unknown, unknown>([['i18n', context]])
	});
	flushSync();
}

const remount = (model: Model) => {
	if (component) unmount(component);
	document.body.innerHTML = '';
	render(model);
};

// The innermost element showing `text`, and the content of the tooltip around it.
const byText = (text: string) =>
	[...document.body.querySelectorAll('div')].find(
		(element) => element.children.length === 0 && element.textContent?.trim() === text
	);
const tooltipOf = (element: Element | undefined) =>
	(element?.parentElement as ReferenceElement | null)?._tippy?.props.content;
const avatar = () => document.body.querySelector('img')!;
const summon = () => document.body.querySelector('a');
const calls = () => Object.values(callbacks).map((callback) => callback.mock.calls.length);

afterEach(() => {
	if (component) unmount(component);
	component = undefined;
	document.body.innerHTML = '';
	user.set(undefined);
});

describe('agent card: avatar', () => {
	it('reads the image route with the id and the language', () => {
		render(writer, 'zh-CN');
		expect(avatar().getAttribute('src')).toBe(
			'/api/v1/models/model/profile/image?id=helper&lang=zh-CN'
		);
	});

	it('falls back to the logo when the image fails', () => {
		render(writer);
		avatar().dispatchEvent(new Event('error'));
		flushSync();
		expect(avatar().getAttribute('src')).toBe('/favicon.png');
	});

	it('dims the avatar of an inactive agent only', () => {
		render({ ...writer, is_active: false });
		expect(avatar().parentElement!.classList).toContain('opacity-50');
		unmount(component!);
		document.body.innerHTML = '';
		render(writer);
		expect(avatar().parentElement!.classList).not.toContain('opacity-50');
	});
});

describe('agent card: text', () => {
	it('shows the name as text outside any link, and the id', () => {
		render(writer);
		expect(tooltipOf(byText('Helper'))).toBe('Helper');
		expect(byText('Helper')?.closest('a')).toBeNull();
		expect(byText('helper')).toBeDefined();
	});

	it('shows the description in the text and the tooltip', () => {
		render(writer);
		expect(tooltipOf(byText('Writes reports'))).toBe('Writes reports');
	});

	it('shows No description without one, not the base model', () => {
		render({ ...writer, meta: {} });
		expect(tooltipOf(byText('No description'))).toBe('No description');
		expect(document.body.textContent).not.toContain('llm-x');
	});

	it('shows Read Only for a reader and not for a writer', () => {
		render(reader);
		expect(byText('Read Only')).toBeDefined();
		unmount(component!);
		document.body.innerHTML = '';
		render(writer);
		expect(document.body.textContent).not.toContain('Read Only');
	});
});

describe('agent card: author', () => {
	it('capitalises the name, with the email as tooltip', () => {
		render(writer);
		expect(tooltipOf(byText('Ada'))).toBe('ada@example.com');
	});

	it('shows Deleted User for a deleted owner', () => {
		render({ ...writer, user: null });
		expect(tooltipOf(byText('Deleted User'))).toBe('Deleted User');
	});
});

describe('agent card: entry', () => {
	it('renders the same for a hidden agent', () => {
		// bits-ui gives the switch's thumb an id per mount: the only difference between two mounts.
		const html = () => document.body.innerHTML.replace(/id="bits-[^"]*"/g, 'id="bits"');
		render(writer);
		const shown = html();
		unmount(component!);
		document.body.innerHTML = '';
		const hiddenMeta = { description: 'Writes reports', hidden: true };
		render({ ...writer, meta: hiddenMeta });
		expect(html()).toBe(shown);
	});

	it('has no root: avatar, text, author, then the controls', () => {
		render(writer);
		const children = [...document.body.children];
		expect(children).toHaveLength(4);
		const controls = [...children[3].querySelectorAll('a, button')].map((node) => node.tagName);
		expect(controls).toEqual(['A', 'BUTTON', 'BUTTON', 'BUTTON']);
		expect(document.body.querySelectorAll('a, button')).toHaveLength(4);
		expect(document.body.querySelector('[id^="model-item-"]')).toBeNull();
	});

	it('calls nothing on a click on the name, the description, the author or the avatar', () => {
		render(writer);
		for (const text of ['Helper', 'Writes reports', 'Ada']) byText(text)!.click();
		avatar().click();
		expect(calls()).toEqual([0, 0, 0]);
	});
});

describe('agent card: actions', () => {
	it('links Summon to the chat with the id encoded, only while active', () => {
		render({ ...writer, id: 'team/a b' });
		expect(summon()?.getAttribute('href')).toBe('/?models=team%2Fa%20b');
		expect(summon()?.textContent?.trim()).toBe('Summon');
		remount({ ...writer, is_active: false });
		expect(summon()).toBeNull();
	});

	it('gives a reader Summon and no button', () => {
		render(reader);
		expect(summon()?.getAttribute('href')).toBe('/?models=helper');
		expect(document.body.querySelectorAll('button')).toHaveLength(0);
	});

	it("calls each of a writer's controls once, the switch with the new state", async () => {
		render(writer);
		for (const label of ['Edit', 'Delete'])
			document.body.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!.click();
		document.body
			.querySelector<HTMLButtonElement>('[role="switch"][aria-label="Enabled"]')!
			.click();
		await vi.waitFor(() => expect(callbacks.onActiveChange).toHaveBeenCalledWith(false));
		expect(calls()).toEqual([1, 1, 1]);
	});

	it('switches an inactive agent on, the tooltip reading Disabled, then Enabled', async () => {
		const toggle = () =>
			document.body.querySelector<HTMLButtonElement>('[role="switch"][aria-label="Enabled"]')!;
		// The card's tooltip wraps Switch's own (empty) tooltip, which wraps the switch's row.
		const tooltip = () => tooltipOf(toggle().parentElement!.parentElement!);
		render({ ...writer, is_active: false });
		expect(tooltip()).toBe('Disabled');
		toggle().click();
		await vi.waitFor(() => expect(callbacks.onActiveChange).toHaveBeenCalledWith(true));
		expect(calls()).toEqual([0, 0, 1]);
		remount(writer);
		expect(tooltip()).toBe('Enabled');
	});
});

describe('agent card: kind, members and marks', () => {
	const team = (members: string[]): Model => ({ ...writer, meta: { team: { members } } });
	const one = (cy: string) => document.body.querySelector(`[data-cy="${cy}"]`);
	const members = () =>
		[...document.body.querySelectorAll('[data-cy="agent-card-member"]')].map((image) =>
			image.getAttribute('src')
		);
	it('reads Agent for an agent, with no member avatar and no rest', () => {
		for (const model of [writer, team([])]) {
			remount(model);
			expect(one('model-kind-badge')?.textContent?.trim()).toBe('Agent');
			expect(one('agent-card-members')).toBeNull();
			expect(members()).toEqual([]);
			expect(one('agent-card-members-rest')).toBeNull();
		}
	});

	it('reads Team for seven members: the first five in order, encoded, and +2', () => {
		const seven = ['a b', 'm2', 'm3', 'm4', 'm5', 'm6', 'm7'];
		render(team(seven), 'zh-CN');
		expect(one('model-kind-badge')?.textContent?.trim()).toBe('Team');
		expect(members()).toEqual(
			['a%20b', 'm2', 'm3', 'm4', 'm5'].map(
				(id) => `/api/v1/models/model/profile/image?id=${id}&lang=zh-CN`
			)
		);
		expect(one('agent-card-members-rest')?.textContent?.trim()).toBe('+2');
	});

	it('shows five members, a repeated id twice, and no rest', () => {
		render(team(['dup', 'dup', 'm3', 'm4', 'm5']));
		expect(members()).toHaveLength(5);
		expect(members()[1]).toBe(members()[0]);
		expect(one('agent-card-members-rest')).toBeNull();
	});

	it('marks Unpublished without user:*:read and not with it', () => {
		const member = { principal_type: 'user', principal_id: 'u1', permission: 'read' } as const;
		render({ ...writer, access_grants: [member] });
		expect(one('agent-card-unpublished')?.textContent?.trim()).toBe('Unpublished');
		remount({ ...writer, access_grants: [member, { ...member, principal_id: '*' }] });
		expect(one('agent-card-unpublished')).toBeNull();
	});

	it('marks Disabled when inactive and not when active', () => {
		render({ ...writer, is_active: false });
		expect(one('agent-card-disabled')?.textContent?.trim()).toBe('Disabled');
		remount(writer);
		expect(one('agent-card-disabled')).toBeNull();
	});
});

const wildcard = { principal_type: 'user', principal_id: '*', permission: 'read' } as const;
const published: Model = { ...writer, access_grants: [wildcard] };
const caller = (role: string, models: boolean, public_models: boolean) =>
	({
		id: 'u0',
		email: 'u0@example.com',
		name: 'u0',
		profile_image_url: '',
		role,
		permissions: { sharing: { models, public_models } }
	}) as SessionUser;
const NOTE = 'You may not publish agents. Saving will unpublish this agent.';
// The test's i18n returns the key, so the switch's name is the key.
const publish = () =>
	document.body.querySelector<HTMLButtonElement>('[role="switch"][aria-label="Publish"]');
const checked = () => publish()?.getAttribute('aria-checked') ?? null;
const pass = (model: Model) => {
	props.set('model', model);
	flushSync();
};
const busy = (value: boolean) => {
	props.set('publishBusy', value);
	flushSync();
};
// A macrotask: every microtask of the switch's change has run.
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('agent card: publish switch', () => {
	it.each([
		['an unpublished', writer, 'false'],
		['a published', published, 'true']
	])('shows a writer who may publish the switch of %s agent', (_case, model, state) => {
		user.set(caller('user', true, true));
		render(model);
		expect(checked()).toBe(state);
		expect(document.body.textContent).not.toContain(NOTE);
	});

	it('gives a reader none on a published row, for a caller who may publish', () => {
		user.set(caller('admin', true, true));
		render({ ...published, write_access: false });
		expect(publish()).toBeNull();
		expect(document.body.querySelectorAll('button')).toHaveLength(0);
	});

	it('gives a caller without the sharing permissions none when unpublished, no note when published', () => {
		user.set(caller('user', false, false));
		render(writer);
		expect(publish()).toBeNull();
		remount(published);
		expect(checked()).toBe('true');
		expect(document.body.textContent).not.toContain(NOTE);
	});

	it.each([
		['on', writer, true],
		['off', published, false]
	] as const)('reports a click %s once', async (_case, model, state) => {
		user.set(caller('user', true, true));
		render(model);
		publish()!.click();
		await vi.waitFor(() => expect(onPublishChange).toHaveBeenCalledWith(state));
		await settle();
		expect(onPublishChange).toHaveBeenCalledTimes(1);
		expect(calls()).toEqual([0, 0, 0]);
	});

	it('reports a Space keydown on the focused switch once', async () => {
		user.set(caller('user', true, true));
		render(writer);
		publish()!.focus();
		publish()!.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
		await vi.waitFor(() => expect(onPublishChange).toHaveBeenCalledWith(true));
		await settle();
		expect(onPublishChange).toHaveBeenCalledTimes(1);
	});

	it('reports nothing on mount or when the same row is rendered again', async () => {
		user.set(caller('user', true, true));
		render(published);
		await settle();
		pass(published);
		pass({ ...published });
		busy(true);
		busy(false);
		await settle();
		expect(checked()).toBe('true');
		expect(onPublishChange).not.toHaveBeenCalled();
	});

	// The page's sequence: busy during the request, then the row again with the stored grants.
	it('returns to the stored state when the row is passed again after a report', async () => {
		user.set(caller('user', true, true));
		render(writer);
		publish()!.click();
		await vi.waitFor(() => expect(onPublishChange).toHaveBeenCalledWith(true));
		expect(checked()).toBe('true');
		busy(true);
		await settle();
		pass({ ...writer, access_grants: [] });
		busy(false);
		await settle();
		expect(checked()).toBe('false');
		expect(onPublishChange).toHaveBeenCalledTimes(1);
	});

	it('follows the row passed again with other grants, reporting nothing', async () => {
		user.set(caller('user', true, true));
		render(writer);
		pass(published);
		await settle();
		expect(checked()).toBe('true');
		expect(document.body.querySelector('[data-cy="agent-card-unpublished"]')).toBeNull();
		expect(onPublishChange).not.toHaveBeenCalled();
	});

	it('reports nothing on a click while publishBusy', async () => {
		user.set(caller('user', true, true));
		render(writer);
		busy(true);
		publish()!.click();
		await settle();
		expect(onPublishChange).not.toHaveBeenCalled();
		expect(checked()).toBe('false');
	});
});
