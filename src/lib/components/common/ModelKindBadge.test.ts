// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import { i18n } from '../../../../test/ocu-workspace-fixtures';
import ModelKindBadge from './ModelKindBadge.svelte';

let component: Record<string, unknown> | undefined;

function render(kind: 'agent' | 'team' | 'llm' | null) {
	component = mount(ModelKindBadge, {
		target: document.body,
		props: { kind },
		context: new Map<unknown, unknown>([['i18n', i18n]])
	});
	flushSync();
}

const badges = () => [...document.body.querySelectorAll('[data-cy="model-kind-badge"]')];

afterEach(() => {
	if (component) unmount(component);
	component = undefined;
	document.body.innerHTML = '';
});

describe('ModelKindBadge', () => {
	it('reads Agent for an agent', () => {
		render('agent');
		expect(badges().map((badge) => badge.textContent?.trim())).toEqual(['Agent']);
	});

	it('reads Team for a team', () => {
		render('team');
		expect(badges().map((badge) => badge.textContent?.trim())).toEqual(['Team']);
	});

	it('renders nothing for an LLM', () => {
		render('llm');
		expect(document.body.textContent?.trim()).toBe('');
		expect(badges()).toHaveLength(0);
	});

	it('renders nothing without a kind', () => {
		render(null);
		expect(document.body.textContent?.trim()).toBe('');
		expect(badges()).toHaveLength(0);
	});
});
