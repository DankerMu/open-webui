// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import { SvelteMap } from 'svelte/reactivity';
import type { SessionUser } from '$lib/stores';
import type { AccessGrant } from '$lib/utils/agent-publish';
import { i18n } from '../../../../../test/ocu-workspace-fixtures';
import PublishSwitch from './PublishSwitch.svelte';

const NOTE = 'You may not publish agents. Saving will unpublish this agent.';
const userRead = { principal_type: 'user', principal_id: '*', permission: 'read' } as const;
const userWrite = { principal_type: 'user', principal_id: '*', permission: 'write' } as const;
const anyoneRead = { principal_type: 'anyone', principal_id: '*', permission: 'read' } as const;
const group = { principal_type: 'group', principal_id: 'g1', permission: 'read' } as const;
const named = { principal_type: 'user', principal_id: 'u1', permission: 'write' } as const;
const caller = (role: string, models: boolean, public_models: boolean): SessionUser => ({
	id: 'u0',
	email: 'u0@example.com',
	name: 'u0',
	profile_image_url: '',
	role,
	permissions: { sharing: { models, public_models } }
});
const may = caller('user', true, true);
const mayNot = caller('user', false, false);
const publicOnly = caller('user', false, true);

let component: Record<string, unknown> | undefined;

function render(grants: AccessGrant[], user: SessionUser, shown?: { note: boolean }) {
	// Reactive, as the editor's bind:grants is: the component re-reads the grants it wrote.
	const source = new SvelteMap([['grants', grants]]);
	const state = {
		get grants() {
			return source.get('grants')!;
		},
		set grants(value: AccessGrant[]) {
			source.set('grants', value);
		},
		user,
		...shown
	};
	component = mount(PublishSwitch, {
		target: document.body,
		props: state,
		context: new Map<unknown, unknown>([['i18n', i18n]])
	});
	flushSync();
	return state;
}

// The test's i18n returns the key, so the switch's name is the key.
const toggle = () =>
	document.body.querySelector<HTMLButtonElement>('[role="switch"][aria-label="Publish"]');
const shown = () => ({
	checked: toggle()?.getAttribute('aria-checked') ?? null,
	label: document.body.textContent?.includes('Publish') ?? false,
	note: document.body.textContent?.includes(NOTE) ?? false
});

afterEach(async () => {
	if (component) await unmount(component);
	component = undefined;
	document.body.replaceChildren();
});

describe('publish switch', () => {
	it.each([
		['may publish, off', may, [group], { checked: 'false', label: true, note: false }],
		['may publish, on', may, [group, userRead], { checked: 'true', label: true, note: false }],
		['may not publish, on', mayNot, [userRead], { checked: 'true', label: true, note: true }],
		[
			'public_models alone, on',
			publicOnly,
			[userRead],
			{ checked: 'true', label: true, note: false }
		],
		[
			'may not publish, off',
			mayNot,
			[userWrite, group],
			{ checked: null, label: false, note: false }
		]
	])('%s', (_case, user, grants, expected) => {
		render(grants, user);
		expect(shown()).toEqual(expected);
	});

	// A card has no save: it passes note={false}.
	it('shows no note with note={false} to a caller who may not publish, on', () => {
		render([userRead], mayNot, { note: false });
		expect(shown()).toEqual({ checked: 'true', label: true, note: false });
	});

	it.each([
		['a caller who may publish', may],
		['an administrator without the two permissions', caller('admin', false, false)]
	])(
		'for %s, a toggle from off adds user:*:read and keeps the group grant',
		async (_case, user) => {
			const state = render([group], user);
			toggle()!.click();
			await vi.waitFor(() => expect(state.grants).toEqual([group, userRead]));
		}
	);

	it('for a caller who may publish, a toggle from on drops the wildcards, keeps named grants', async () => {
		const state = render([userRead, group, anyoneRead, userWrite, named], may);
		toggle()!.click();
		await vi.waitFor(() => expect(state.grants).toEqual([group, named]));
	});

	it('for a caller who may not publish, a toggle from on drops the wildcards and the switch', async () => {
		const state = render([group, userRead, named], mayNot);
		toggle()!.click();
		await vi.waitFor(() => expect(state.grants).toEqual([group, named]));
		await vi.waitFor(() => expect(document.body.querySelector('[role="switch"]')).toBeNull());
	});
});
