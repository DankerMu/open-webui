// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { tick } from 'svelte';
import { createClassComponent } from 'svelte/legacy';
import Modal from './Modal.svelte';

vi.mock('focus-trap', () => import('../../../../test/focus-trap-double'));

// Stands for another dialog's scroll lock; a valid value, so jsdom keeps it.
const SENTINEL = 'scroll';
const priorOverflow = document.body.style.overflow;

type Listen = MockInstance;
let windowAdd: Listen;
let windowRemove: Listen;
let documentAdd: Listen;
let documentRemove: Listen;
let destroy: (() => void) | undefined;

beforeEach(() => {
	windowAdd = vi.spyOn(window, 'addEventListener');
	windowRemove = vi.spyOn(window, 'removeEventListener');
	documentAdd = vi.spyOn(document, 'addEventListener');
	documentRemove = vi.spyOn(document, 'removeEventListener');
});

afterEach(async () => {
	destroy?.();
	await tick();
	destroy = undefined;
	vi.restoreAllMocks();
	document.body.replaceChildren();
	document.body.style.overflow = priorOverflow;
});

function render(show: boolean) {
	const component = createClassComponent({
		component: Modal,
		target: document.body,
		props: { show }
	});
	destroy = () => component.$destroy();
	return component;
}

function destroyNow(component: ReturnType<typeof render>) {
	component.$destroy();
	destroy = undefined;
}

// Svelte's own mount and unmount also call these: pick the dialog's calls by event, capture flag
// and handler identity.
const handlers = (spy: Listen, type: string, capture?: true) =>
	spy.mock.calls
		.filter(([t, , options]) => t === type && (capture === undefined || options === true))
		.map(([, handler]) => handler);

const keydownAdded = () => handlers(windowAdd, 'keydown');
const pointerdownAdded = () => handlers(documentAdd, 'pointerdown', true);

function expectListenersRemoved() {
	const [keydown] = keydownAdded();
	const [pointerdown] = pointerdownAdded();
	expect(keydownAdded()).toHaveLength(1);
	expect(pointerdownAdded()).toHaveLength(1);
	expect.soft(handlers(windowRemove, 'keydown')).toContain(keydown);
	expect.soft(handlers(documentRemove, 'pointerdown', true)).toContain(pointerdown);
}

async function renderOpen() {
	const component = render(true);
	await tick();
	const node = document.querySelector('.modal');
	expect(document.body.style.overflow).toBe('hidden');
	expect(node?.parentNode).toBe(document.body);
	return { component, node: node! };
}

describe('Modal teardown', () => {
	it('releases the scroll lock, its node and its global listeners when destroyed while open', async () => {
		const { component, node } = await renderOpen();
		destroyNow(component);
		expect.soft(document.body.style.overflow).toBe('unset');
		expect.soft(node.isConnected).toBe(false);
		expect(document.querySelector('.modal')).toBeNull();
		expectListenersRemoved();
	});

	it('releases the same when closed through show', async () => {
		const { component, node } = await renderOpen();
		component.$set({ show: false });
		await tick();
		expect(node.isConnected).toBe(false);
		expect(document.body.style.overflow).toBe('unset');
		expectListenersRemoved();
	});

	it('touches nothing when destroyed without opening', async () => {
		const component = render(false);
		await tick();
		document.body.style.overflow = SENTINEL;
		expect(() => destroyNow(component)).not.toThrow();
		expect(document.querySelector('.modal')).toBeNull();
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
