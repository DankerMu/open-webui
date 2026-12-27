// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mount, unmount } from 'svelte';
import { toast } from 'svelte-sonner';
import { user, config, type SessionUser } from '$lib/stores';
import { i18n } from '../../../../../test/ocu-workspace-fixtures';
import OcuSkillPreferences from './OcuSkillPreferences.svelte';

vi.mock('svelte-sonner', () => ({ toast: { error: vi.fn() } }));
const request = vi.fn();
const row = (name: string, disabled = false, display_name: string | null = null) => ({
	kind: 'uploaded',
	key: name,
	name,
	display_name,
	description: name + ' description',
	owner: null,
	owned: false,
	added: false,
	published: false,
	write_access: false,
	default_enabled: false,
	updated_at: 1,
	disabled,
	enabled: false
});
const page = (items: ReturnType<typeof row>[], total = items.length) =>
	Response.json({ items, total });
let component: ReturnType<typeof mount>;
const byCy = (cy: string) => document.querySelector<HTMLElement>(`[data-cy="${cy}"]`);
const control = (name: string) =>
	byCy('ocu-skills-pref-switch-' + name)?.querySelector<HTMLButtonElement>('[role=switch]');
const checked = (name: string) => control(name)?.getAttribute('aria-checked');

function render(enabled = true) {
	user.set({ role: 'user', id: 'me' } as SessionUser);
	config.set({ features: { enable_ocu_workspace: enabled } } as never);
	component = mount(OcuSkillPreferences, {
		target: document.body,
		context: new Map([['i18n', i18n]])
	});
}
beforeEach(() => {
	localStorage.token = 'session';
	vi.stubGlobal('fetch', request);
});
afterEach(async () => {
	await unmount(component);
	document.body.replaceChildren();
	user.set(undefined);
	config.set(undefined);
	vi.unstubAllGlobals();
	vi.resetAllMocks();
});

describe('personal workspace skills tab', () => {
	it('shows all readable packages, including unavailable ones across pages, with their own choices', async () => {
		const rows = Array.from({ length: 30 }, (_, index) => row('item-' + index));
		request
			.mockResolvedValueOnce(page(rows, 31))
			.mockResolvedValueOnce(page([row('invoice', true, '发票生成')], 31));
		render();
		await vi.waitFor(() => expect(checked('invoice')).toBe('false'));
		expect(document.querySelectorAll('[role=switch]')).toHaveLength(31);
		expect(checked('item-0')).toBe('true');
		expect(byCy('ocu-skills-pref-row-item-0')?.textContent).toContain('item-0 description');
		expect(byCy('ocu-skills-pref-name-item-0')?.parentElement?.textContent?.trim()).toBe('item-0');
		expect(byCy('ocu-skills-pref-slug-item-0')).toBeNull();
		expect(byCy('ocu-skills-pref-name-invoice')?.textContent).toBe('发票生成');
		expect(byCy('ocu-skills-pref-slug-invoice')?.textContent).toBe('invoice');
		expect(control('invoice')?.getAttribute('aria-label')).toBe('invoice');
		expect(byCy('ocu-skills-pref-empty')).toBeNull();
		expect(request.mock.calls.map(([path]) => path)).toEqual([
			'/api/v1/skill-center/?view=all&page=1&kind=uploaded',
			'/api/v1/skill-center/?view=all&page=2&kind=uploaded'
		]);
	});

	it('clears the disable without adding, even when the toggle reports enabled false', async () => {
		const reply = Promise.withResolvers<Response>();
		request
			.mockResolvedValueOnce(page([row('a', true), row('b')]))
			.mockReturnValueOnce(reply.promise)
			.mockResolvedValueOnce(page([row('a'), row('b')]));
		render();
		await vi.waitFor(() => expect(checked('a')).toBe('false'));
		control('a')!.click();
		await vi.waitFor(() => expect(request).toHaveBeenCalledTimes(2));
		expect(control('a')!.matches(':disabled')).toBe(true);
		expect(control('b')!.matches(':disabled')).toBe(false);
		expect(JSON.parse(request.mock.calls[1][1].body)).toEqual({ enabled: true });
		reply.resolve(Response.json({ name: 'a', enabled: false }));
		await vi.waitFor(() => expect(request).toHaveBeenCalledTimes(3));
		await vi.waitFor(() => expect(checked('a')).toBe('true'));
		expect(checked('b')).toBe('true');
		expect(request.mock.calls[2][1].method).toBe('GET');
		expect(toast.error).not.toHaveBeenCalled();
	});

	it('uses the stored disable after a missing reply', async () => {
		request
			.mockResolvedValueOnce(page([row('a')]))
			.mockRejectedValueOnce(new Error('lost'))
			.mockResolvedValueOnce(page([row('a', true)]));
		render();
		await vi.waitFor(() => expect(checked('a')).toBe('true'));
		control('a')!.click();
		await vi.waitFor(() => expect(toast.error).toHaveBeenCalledWith('lost'));
		await vi.waitFor(() => expect(checked('a')).toBe('false'));
		expect(request).toHaveBeenCalledTimes(3);
	});

	it('shows the empty state when no package is readable', async () => {
		request.mockResolvedValueOnce(page([]));
		render();
		await vi.waitFor(() => expect(byCy('ocu-skills-pref-empty')).not.toBeNull());
		expect(document.querySelector('[role=switch]')).toBeNull();
		expect(toast.error).not.toHaveBeenCalled();
	});

	it('reports listing failures without exposing a partial list', async () => {
		request
			.mockResolvedValueOnce(
				page(
					Array.from({ length: 30 }, (_, i) => row('key-' + i)),
					31
				)
			)
			.mockResolvedValueOnce(Response.json({}, { status: 500 }));
		render();
		await vi.waitFor(() => expect(toast.error).toHaveBeenCalledWith('HTTP 500'));
		expect(document.querySelector('[role=switch]')).toBeNull();
		expect(byCy('ocu-skills-pref-empty')).not.toBeNull();
	});

	it.each(['account', 'storage'])('retires an old list after a change in %s', async (change) => {
		request.mockResolvedValueOnce(page([row('a')]));
		render();
		await vi.waitFor(() => expect(checked('a')).toBe('true'));
		if (change === 'account') user.set({ role: 'user', id: 'other' } as SessionUser);
		else {
			localStorage.token = 'other';
			window.dispatchEvent(new Event('storage'));
		}
		await vi.waitFor(() => expect(byCy('ocu-skills-pref-row-a')).toBeNull());
		expect(request).toHaveBeenCalledOnce();
	});

	it('does not list packages with workspace disabled', async () => {
		render(false);
		expect(request).not.toHaveBeenCalled();
	});
});
