// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { flushSync, mount, unmount, type ComponentProps } from 'svelte';
import { get, writable } from 'svelte/store';
import type { ReferenceElement } from 'tippy.js';
import { i18n } from '../../../../../test/ocu-workspace-fixtures';
import AgentCardHost from '../../../../../test/AgentCardHost.svelte';
import type AgentCard from './AgentCard.svelte';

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

function render(model: Model, language?: string) {
	const context = language ? writable({ ...get(i18n), language }) : i18n;
	component = mount(AgentCardHost, {
		target: document.body,
		props: { model },
		context: new Map<unknown, unknown>([['i18n', context]])
	});
	flushSync();
}

// The innermost element showing `text`, and the content of the tooltip around it.
const byText = (text: string) =>
	[...document.body.querySelectorAll('div')].find(
		(element) => element.children.length === 0 && element.textContent?.trim() === text
	);
const tooltipOf = (element: Element | undefined) =>
	(element?.parentElement as ReferenceElement | null)?._tippy?.props.content;
const avatar = () => document.body.querySelector('img')!;

afterEach(() => {
	if (component) unmount(component);
	component = undefined;
	document.body.innerHTML = '';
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
	it('shows the name as text, no link, and the id', () => {
		render(writer);
		expect(tooltipOf(byText('Helper'))).toBe('Helper');
		expect(document.body.querySelector('a')).toBeNull();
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
		render(writer);
		const shown = document.body.innerHTML;
		unmount(component!);
		document.body.innerHTML = '';
		const hiddenMeta = { description: 'Writes reports', hidden: true };
		render({ ...writer, meta: hiddenMeta });
		expect(document.body.innerHTML).toBe(shown);
	});

	it('has no root: avatar, text, author, then the slot control', () => {
		render(writer);
		const children = [...document.body.children];
		expect(children).toHaveLength(4);
		expect(children[3].outerHTML).toBe('<button type="button">slot control</button>');
		expect(document.body.querySelectorAll('button, a, [id]')).toHaveLength(1);
	});
});

describe('agent card: kind, members and marks', () => {
	const team = (members: string[]): Model => ({ ...writer, meta: { team: { members } } });
	const one = (cy: string) => document.body.querySelector(`[data-cy="${cy}"]`);
	const members = () =>
		[...document.body.querySelectorAll('[data-cy="agent-card-member"]')].map((image) =>
			image.getAttribute('src')
		);
	const remount = (model: Model) => {
		if (component) unmount(component);
		document.body.innerHTML = '';
		render(model);
	};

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
