// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { tick } from 'svelte';
import { createClassComponent } from 'svelte/legacy';
import { user, skills, type SessionUser } from '$lib/stores';
import { i18n } from '../../../../../../test/ocu-workspace-fixtures';
import CommandSuggestionList from '../CommandSuggestionList.svelte';

const command = vi.fn();
const onSelect = vi.fn();
const request = vi.fn();
const row = (key: string) => ({
	kind: 'native',
	key,
	name: '技能 ' + key,
	description: null,
	display_name: null,
	owner: null,
	owned: false,
	added: true,
	published: false,
	default_enabled: false,
	enabled: true,
	write_access: false,
	updated_at: 1,
	is_active: true
});
const result = (...keys: string[]) => Response.json({ items: keys.map(row), total: keys.length });
const choices = () => [
	...document.querySelectorAll<HTMLButtonElement>('#suggestions-container button')
];
let picker: ReturnType<typeof createClassComponent>;

// Drive the same command payload and query updates as the rich text suggestion renderer.
async function search(query: string) {
	picker.$set({ query });
	await tick();
	await vi.advanceTimersByTimeAsync(201);
}

beforeEach(() => {
	vi.useFakeTimers();
	localStorage.token = 'session';
	user.set({ id: 'reader', role: 'user' } as SessionUser);
	vi.stubGlobal('fetch', request);
	picker = createClassComponent({
		component: CommandSuggestionList,
		target: document.body,
		props: { char: '$', command, onSelect },
		context: new Map([['i18n', i18n]])
	});
});

afterEach(() => {
	picker.$destroy();
	document.body.replaceChildren();
	user.set(undefined);
	localStorage.clear();
	vi.useRealTimers();
	vi.unstubAllGlobals();
	vi.resetAllMocks();
});

describe('native dollar mentions', () => {
	it('uses only the session’s usable native skills and preserves the id and label', async () => {
		request.mockResolvedValueOnce(result('a', 'b'));
		await search('技能');
		const [url, init] = request.mock.calls[0];
		expect(new URL(url, 'http://localhost').searchParams.get('usable')).toBe('true');
		expect(new Headers(init.headers).get('authorization')).toBe('Bearer session');
		choices()[1].click();
		expect(command).toHaveBeenCalledWith({ id: 'b|技能 b', label: '技能 b' });
		expect(onSelect).toHaveBeenCalledWith({
			type: 'skill',
			data: expect.objectContaining({ id: 'b', name: '技能 b' })
		});
	});

	it('retires a query immediately and ignores a late reply after clearing the search', async () => {
		const late = Promise.withResolvers<Response>();
		request
			.mockResolvedValueOnce(result('a', 'b'))
			.mockReturnValueOnce(late.promise)
			.mockResolvedValueOnce(result('c'));
		await search('first');
		choices()[1].dispatchEvent(new MouseEvent('mousemove'));
		await search('second');
		expect(choices()).toHaveLength(0);
		picker._onKeyDown(new KeyboardEvent('keydown', { key: 'Enter' }));
		expect(command).not.toHaveBeenCalled();
		await search('');
		late.resolve(result('old'));
		await vi.advanceTimersByTimeAsync(1);
		picker._onKeyDown(new KeyboardEvent('keydown', { key: 'Tab' }));
		expect(command).toHaveBeenCalledWith({ id: 'c|技能 c', label: '技能 c' });
	});

	it('offers no partial page on failure and permits a new search', async () => {
		request
			.mockResolvedValueOnce(
				Response.json({
					items: Array.from({ length: 30 }, (_, i) => row('page-' + i)),
					total: 31
				})
			)
			.mockResolvedValueOnce(new Response(null, { status: 403 }))
			.mockResolvedValueOnce(result('new'));
		await search('page');
		expect(choices()).toHaveLength(0);
		await search('new');
		expect(choices()[0].textContent).toContain('技能 new');
	});

	it('blocks stale clicks and refreshes the open suggestions after a personal write', async () => {
		request.mockResolvedValueOnce(result('old')).mockResolvedValueOnce(result());
		await search('old');
		const old = choices()[0];
		const finish = skills.beginWrite();
		old.click();
		await tick();
		finish();
		await vi.advanceTimersByTimeAsync(201);
		expect(command).not.toHaveBeenCalled();
		expect(request).toHaveBeenCalledTimes(2);
		expect(choices()).toHaveLength(0);
	});

	it('rejects a queued selection before the storage notification and drops the old login', async () => {
		request.mockResolvedValueOnce(result('old'));
		await search('old');
		localStorage.token = 'replacement';
		choices()[0].click();
		window.dispatchEvent(new StorageEvent('storage'));
		await tick();
		expect(command).not.toHaveBeenCalled();
		expect(choices()).toHaveLength(0);
	});
});
