// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';
import { i18n } from '../../../../../../test/ocu-workspace-fixtures';
import ModelMenu from './ModelMenu.svelte';

// Row shapes of GET /api/models (backend/open_webui/utils/models.py) and the kinds of
// src/lib/utils/agent-kind.ts: a preset is an agent, or a team with members; others are LLMs.
const WILDCARD = { principal_type: 'user', principal_id: '*', permission: 'read' };
const AGENT = { id: 'helper', name: 'Helper', preset: true, info: { meta: {} } };
const PUBLISHED_AGENT = { ...AGENT, info: { meta: {}, access_grants: [WILDCARD] } };
const TEAM = {
	id: 'crew',
	name: 'Crew',
	preset: true,
	info: { meta: { team: { members: ['a'] } } }
};
const LLM = { id: 'gpt', name: 'GPT', owned_by: 'openai' };
const PUBLIC_LLM = { ...LLM, access_grants: [WILDCARD] };
const ARENA = { id: 'arena-model', name: 'Arena Model', arena: true, owned_by: 'arena', info: {} };

let component: Record<string, unknown> | undefined;
const handlers = () => ({
	exportHandler: vi.fn(),
	hideHandler: vi.fn(),
	privacyHandler: vi.fn(),
	editHandler: vi.fn(),
	defaultSelectedHandler: vi.fn(),
	defaultPinnedHandler: vi.fn(),
	pinModelHandler: vi.fn(),
	copyLinkHandler: vi.fn(),
	cloneHandler: vi.fn(),
	onClose: vi.fn()
});
let calls = handlers();

const menu = () => document.querySelector('[role="menu"]');
const items = () =>
	[...(menu()?.querySelectorAll<HTMLButtonElement>('button') ?? [])].map(
		(item) => item.textContent?.trim() ?? ''
	);
const item = (text: string) =>
	[...(menu()?.querySelectorAll<HTMLButtonElement>('button') ?? [])].find(
		(button) => button.textContent?.trim() === text
	)!;

async function open(model: object) {
	calls = handlers();
	component = mount(ModelMenu, {
		target: document.body,
		props: { user: { role: 'admin' }, model, ...calls },
		context: new Map<unknown, unknown>([['i18n', i18n]])
	});
	flushSync();
	document.querySelector<HTMLElement>('[aria-haspopup="true"]')!.click();
	await tick();
	await tick();
	expect(menu()).not.toBeNull();
}

const priorAnimate = Object.getOwnPropertyDescriptor(Element.prototype, 'animate');
beforeEach(() => {
	// jsdom has no Web Animations; the menu transition finishes on the next microtask.
	Object.defineProperty(Element.prototype, 'animate', {
		configurable: true,
		value: () => {
			const animation = { currentTime: 0, playState: 'finished', effect: null, cancel: () => {} };
			queueMicrotask(() => (animation as { onfinish?: () => void }).onfinish?.());
			return animation;
		}
	});
	vi.stubGlobal(
		'ResizeObserver',
		class {
			observe() {}
			disconnect() {}
		}
	);
});

afterEach(() => {
	if (component) unmount(component);
	component = undefined;
	document.body.innerHTML = '';
	vi.unstubAllGlobals();
	if (priorAnimate) Object.defineProperty(Element.prototype, 'animate', priorAnimate);
	else delete (Element.prototype as { animate?: unknown }).animate;
});

const PUBLISH_ITEMS = ['Make Public', 'Make Private', 'Hide Model', 'Show Model'];

describe('ModelMenu on an agent or team row', () => {
	it.each([
		['an agent', AGENT],
		['a published agent', PUBLISHED_AGENT],
		['a team', TEAM]
	])('offers Edit and neither the public nor the hide item on %s', async (_label, model) => {
		await open(model);
		expect(items()).toContain('Edit');
		for (const text of PUBLISH_ITEMS) expect(items()).not.toContain(text);
	});

	it('calls editHandler from Edit and closes the menu', async () => {
		await open(AGENT);
		item('Edit').click();
		await tick();
		expect(calls.editHandler).toHaveBeenCalledTimes(1);
		expect(calls.privacyHandler).not.toHaveBeenCalled();
		expect(calls.hideHandler).not.toHaveBeenCalled();
		await vi.waitFor(() => expect(menu()).toBeNull());
	});
});

describe('ModelMenu on an LLM or arena row', () => {
	it.each([
		['an LLM', LLM],
		['an arena row', ARENA]
	])('offers Make Public and Hide Model and no Edit on %s', async (_label, model) => {
		await open(model);
		expect(items()).toEqual(expect.arrayContaining(['Make Public', 'Hide Model']));
		expect(items()).not.toContain('Edit');
	});

	it('offers Make Private on a public LLM and calls privacyHandler', async () => {
		await open(PUBLIC_LLM);
		expect(items()).not.toContain('Make Public');
		item('Make Private').click();
		await tick();
		expect(calls.privacyHandler).toHaveBeenCalledTimes(1);
		expect(calls.editHandler).not.toHaveBeenCalled();
	});

	it('calls hideHandler from Hide Model', async () => {
		await open(LLM);
		item('Hide Model').click();
		await tick();
		expect(calls.hideHandler).toHaveBeenCalledTimes(1);
	});
});
