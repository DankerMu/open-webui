// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import type { MissingEntry } from '$lib/utils/agent-publish';
import { i18n } from '../../../../../test/ocu-workspace-fixtures';
import PublishBlockedDialog from './PublishBlockedDialog.svelte';

// Modal's real trap throws in jsdom: tabbable sees no client rects, so nothing is focusable.
vi.mock('focus-trap', () => ({
	createFocusTrap: () => {
		const trap = {
			activate: () => trap,
			deactivate: () => trap,
			pause: () => trap,
			unpause: () => trap
		};
		return trap;
	}
}));

const entry = (
	kind: MissingEntry['kind'],
	id: string,
	reason: MissingEntry['reason'],
	name?: string
): MissingEntry => ({ agent_id: 'a1', kind, id, reason, owned: name !== undefined, name });

let component: Record<string, unknown> | undefined;

function render(missing: MissingEntry[], names?: Record<string, string>) {
	const onClose = vi.fn();
	component = mount(PublishBlockedDialog, {
		target: document.body,
		props: { missing, onClose, ...(names ? { names } : {}) },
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
