// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';
import { i18n } from '../../../../../test/ocu-workspace-fixtures';
import SiblingNavigation from './SiblingNavigation.svelte';

// Expected DOM: the sibling navigation UserMessage.svelte rendered inline at fdc8692c8b (:441-537).
const BUTTON_CLASS =
	'self-center p-1 hover:bg-black/5 dark:hover:bg-white/5 dark:hover:text-white hover:text-black rounded-md transition';
const PREVIOUS_PATH = 'M15.75 19.5 8.25 12l7.5-7.5';
const NEXT_PATH = 'm8.25 4.5 7.5 7.5-7.5 7.5';

const message = { id: 'b', role: 'user', content: 'hello' };

let component: ReturnType<typeof mount> | null = null;

function render(siblings: string[]) {
	const props = {
		message,
		siblings,
		gotoMessage: vi.fn(),
		showPreviousMessage: vi.fn(),
		showNextMessage: vi.fn()
	};
	component = mount(SiblingNavigation, {
		target: document.body,
		props,
		context: new Map<unknown, unknown>([['i18n', i18n]])
	});
	flushSync();
	return props;
}

const button = (label: string) =>
	document.body.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!;
const input = () => document.body.querySelector<HTMLInputElement>('#message-index-input-b');
const counter = () => document.body.querySelector<HTMLDivElement>('div.tracking-widest');

async function openIndexEditor() {
	counter()!.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
	await tick();
	await tick();
	return input()!;
}

afterEach(() => {
	if (component) unmount(component);
	component = null;
	document.body.innerHTML = '';
});

describe('the sibling navigation of a message', () => {
	it('draws nothing for a message without siblings', () => {
		render(['b']);
		expect(document.body.querySelector('button')).toBeNull();
		expect(document.body.textContent?.trim()).toBe('');
	});

	it('draws previous, the position counter and next in a left-to-right row', () => {
		render(['a', 'b', 'c']);
		const row = document.body.querySelector('div[dir="ltr"]')!;
		expect(row.className).toBe('flex self-center');
		expect([...row.children].map((child) => child.getAttribute('aria-label'))).toEqual([
			'Previous message',
			null,
			'Next message'
		]);
		expect(counter()!.textContent?.trim()).toBe('2/3');
		for (const [label, path] of [
			['Previous message', PREVIOUS_PATH],
			['Next message', NEXT_PATH]
		]) {
			expect(button(label).className).toBe(BUTTON_CLASS);
			expect(button(label).querySelector('path')!.getAttribute('d')).toBe(path);
		}
	});

	it('hands the message to the previous and next handlers', () => {
		const props = render(['a', 'b', 'c']);
		button('Previous message').click();
		expect(props.showPreviousMessage).toHaveBeenCalledWith(message);
		expect(props.showNextMessage).not.toHaveBeenCalled();
		button('Next message').click();
		expect(props.showNextMessage).toHaveBeenCalledWith(message);
	});

	it('opens a focused position input on double click', async () => {
		render(['a', 'b', 'c']);
		const field = await openIndexEditor();
		expect(counter()).toBeNull();
		expect(field.type).toBe('number');
		expect(field.value).toBe('2');
		expect([field.min, field.max]).toEqual(['1', '3']);
		expect(document.activeElement).toBe(field);
		expect(field.parentElement!.textContent?.trim()).toBe('/3');
	});

	it('goes to the typed position on Enter and closes the input', async () => {
		const props = render(['a', 'b', 'c']);
		const field = await openIndexEditor();
		field.value = '3';
		field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
		await tick();
		expect(props.gotoMessage).toHaveBeenCalledWith(message, 2);
		expect(input()).toBeNull();
		expect(counter()!.textContent?.trim()).toBe('2/3');
	});

	it('keeps the input open on other keys and goes to the position on blur', async () => {
		const props = render(['a', 'b', 'c']);
		const field = await openIndexEditor();
		field.value = '1';
		field.dispatchEvent(new KeyboardEvent('keydown', { key: '1', bubbles: true }));
		await tick();
		expect(props.gotoMessage).not.toHaveBeenCalled();
		expect(input()).toBe(field);
		field.blur();
		await tick();
		expect(props.gotoMessage).toHaveBeenCalledWith(message, 0);
		expect(input()).toBeNull();
	});
});
