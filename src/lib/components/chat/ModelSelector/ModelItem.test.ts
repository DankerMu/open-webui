// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import { i18n } from '../../../../../test/ocu-workspace-fixtures';
import ModelItem from './ModelItem.svelte';

const llm = { id: 'gpt-x', name: 'GPT X', owned_by: 'openai' };
const agent = { id: 'helper', name: 'Helper', preset: true, info: { meta: {} } };
const team = {
	id: 'crew',
	name: 'Crew',
	preset: true,
	info: { meta: { team: { members: ['helper'] } } }
};

let component: Record<string, unknown> | undefined;

function render(model: { id: string; name: string }, props: Record<string, unknown> = {}) {
	component = mount(ModelItem, {
		target: document.body,
		props: { item: { value: model.id, label: model.name, model }, ...props },
		context: new Map<unknown, unknown>([['i18n', i18n]])
	});
	flushSync();
}

const entry = (id: string) => document.querySelector<HTMLButtonElement>(`[data-value="${id}"]`)!;
const badges = () => [...document.querySelectorAll('[data-cy="model-kind-badge"]')];

afterEach(() => {
	if (component) unmount(component);
	component = undefined;
	document.body.innerHTML = '';
});

describe('ModelItem kind badge', () => {
	it('shows the Agent badge after the name of an agent', () => {
		render(agent);
		expect(badges().map((badge) => badge.textContent?.trim())).toEqual(['Agent']);
		expect(entry('helper').textContent).toMatch(/Helper\s*Agent/);
	});

	it('shows the Team badge after the name of a team', () => {
		render(team);
		expect(badges().map((badge) => badge.textContent?.trim())).toEqual(['Team']);
		expect(entry('crew').textContent).toMatch(/Crew\s*Team/);
	});

	it('shows no kind badge on an LLM', () => {
		render(llm);
		expect(badges()).toEqual([]);
		expect(entry('gpt-x').textContent).not.toMatch(/Agent|Team/);
	});

	it('shows no kind badge in selection-only mode', () => {
		render(agent, { selectionOnly: true });
		expect(badges()).toEqual([]);
		unmount(component!);
		render(team, { selectionOnly: true });
		expect(badges()).toEqual([]);
		expect(entry('crew').textContent).not.toMatch(/Agent|Team/);
	});

	it('selects a badged entry through the click callback, once', () => {
		const onClick = vi.fn();
		render(agent, { onClick });
		entry('helper').click();
		expect(onClick).toHaveBeenCalledTimes(1);
	});
});
