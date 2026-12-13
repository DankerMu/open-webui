// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { tick } from 'svelte';
import { createClassComponent } from 'svelte/legacy';
import { i18n } from '../../../../test/ocu-workspace-fixtures';
import ConfirmDialog from './ConfirmDialog.svelte';

vi.mock('focus-trap', () => import('../../../../test/focus-trap-double'));

// Stands for another dialog's scroll lock; a valid value, so jsdom keeps it.
const SENTINEL = 'scroll';
const priorOverflow = document.body.style.overflow;

let keydownAdd: MockInstance;
let keydownRemove: MockInstance;
let destroy: (() => void) | undefined;

beforeEach(() => {
	keydownAdd = vi.spyOn(window, 'addEventListener');
	keydownRemove = vi.spyOn(window, 'removeEventListener');
});

afterEach(async () => {
	destroy?.();
	await tick();
	destroy = undefined;
	vi.restoreAllMocks();
	document.body.replaceChildren();
	document.body.style.overflow = priorOverflow;
});

function render(show: boolean, onConfirm = vi.fn()) {
	const component = createClassComponent({
		component: ConfirmDialog,
		target: document.body,
		props: { show, onConfirm },
		context: new Map<unknown, unknown>([['i18n', i18n]])
	});
	destroy = () => component.$destroy();
	return { component, onConfirm };
}

function destroyNow(component: ReturnType<typeof render>['component']) {
	component.$destroy();
	destroy = undefined;
}

const dialog = () => document.querySelector('[role="dialog"]');

// Svelte's own unmount also removes listeners: pick the dialog's by event and handler identity.
const keydownHandlers = (spy: MockInstance) =>
	spy.mock.calls.filter(([type]) => type === 'keydown').map(([, handler]) => handler);

function expectKeydownRemoved() {
	const added = keydownHandlers(keydownAdd);
	expect(added).toHaveLength(1);
	expect.soft(keydownHandlers(keydownRemove)).toContain(added[0]);
}

async function renderOpen() {
	const rendered = render(true);
	await tick();
	const node = dialog()?.parentElement;
	expect(document.body.style.overflow).toBe('hidden');
	expect(node?.parentNode).toBe(document.body);
	return { ...rendered, node: node! };
}

describe('ConfirmDialog teardown', () => {
	it('releases the scroll lock, its node and its keydown listener when destroyed while open', async () => {
		const { component, node } = await renderOpen();
		destroyNow(component);
		expect.soft(document.body.style.overflow).toBe('unset');
		expect.soft(node.isConnected).toBe(false);
		expect(dialog()).toBeNull();
		expectKeydownRemoved();
	});

	it('ignores a later Enter once destroyed while open', async () => {
		const { component, onConfirm } = await renderOpen();
		destroyNow(component);
		window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
		await tick();
		expect(onConfirm).not.toHaveBeenCalled();
	});

	it('releases the same when closed through show', async () => {
		const { component, node } = await renderOpen();
		component.$set({ show: false });
		await tick();
		expect(node.isConnected).toBe(false);
		expect(document.body.style.overflow).toBe('unset');
		expectKeydownRemoved();
	});

	it('touches nothing when destroyed without opening', async () => {
		const { component } = render(false);
		await tick();
		document.body.style.overflow = SENTINEL;
		expect(() => destroyNow(component)).not.toThrow();
		expect(dialog()).toBeNull();
		expect(document.body.style.overflow).toBe(SENTINEL);
	});

	it('leaves another lock alone when destroyed after it was closed', async () => {
		const { component } = await renderOpen();
		component.$set({ show: false });
		await tick();
		document.body.style.overflow = SENTINEL;
		destroyNow(component);
		expect(document.body.style.overflow).toBe(SENTINEL);
	});
});
