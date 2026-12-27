// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';
import { get } from 'svelte/store';
import { toast } from 'svelte-sonner';
import { user, skills, config, type SessionUser } from '$lib/stores';
import { i18n } from '../../../../../test/ocu-workspace-fixtures';
import SkillPreference from './SkillPreference.svelte';

vi.mock('svelte-sonner', () => ({ toast: { error: vi.fn() } }));

const request = vi.fn();
const row = {
	kind: 'uploaded' as const,
	key: 'invoice',
	disabled: false,
	added: false,
	default_enabled: false
};
let component: ReturnType<typeof mount>;
const control = () => document.querySelector<HTMLButtonElement>('[role="switch"]');
const checked = () => control()?.getAttribute('aria-checked');

function render(item = row, role = 'user', enabled = true) {
	user.set({ role, id: 'me', permissions: { workspace: { skills: false } } } as SessionUser);
	config.set({ features: { enable_ocu_workspace: enabled } } as never);
	component = mount(SkillPreference, {
		target: document.body,
		context: new Map([['i18n', i18n]]),
		props: { item }
	});
	flushSync();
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

describe('personal package switch', () => {
	it.each([
		[false, false, false, 'true', true],
		[false, false, true, 'false', true],
		[true, false, true, 'false', false],
		[false, true, false, 'true', false]
	] as const)(
		'distinguishes added=%s default=%s disabled=%s',
		(added, default_enabled, disabled, state, needsAdd) => {
			render({ ...row, disabled, added, default_enabled });
			expect(checked()).toBe(state);
			expect(control()?.getAttribute('aria-label')).toBe('invoice');
			expect(document.body.textContent?.includes('Not added')).toBe(needsAdd);
			expect(request).not.toHaveBeenCalled();
		}
	);

	it.each([
		['pending', true],
		['admin', false]
	] as const)('hides the switch for %s with workspace=%s', (role, enabled) => {
		render(row, role, enabled);
		expect(control()).toBeNull();
		expect(request).not.toHaveBeenCalled();
	});

	it('sends only one disable request even after queued clicks and Space', async () => {
		const reply = Promise.withResolvers<Response>();
		request.mockReturnValueOnce(reply.promise);
		render({ ...row, added: true });
		control()!.click();
		await vi.waitFor(() => expect(request).toHaveBeenCalledOnce());
		expect(get(skills.writes)).toBe(1);
		expect(control()!.matches(':disabled')).toBe(true);
		control()!.click();
		control()!.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
		await tick();
		await tick();
		await tick();
		expect(checked()).toBe('false');
		const [path, init] = request.mock.calls[0];
		expect(path).toBe('/api/v1/ocu/skills/invoice/toggle');
		expect(init.method).toBe('POST');
		expect(JSON.parse(init.body)).toEqual({ enabled: false });
		expect(new Headers(init.headers).get('authorization')).toBe('Bearer session');
		reply.resolve(Response.json({ name: 'invoice', enabled: false }));
		await vi.waitFor(() => expect(get(skills.writes)).toBe(0));
		expect(request).toHaveBeenCalledOnce();
		expect(toast.error).not.toHaveBeenCalled();
	});

	it.each(['refused', 'network', 'wrong identity', 'invalid flag', 'inconsistent'] as const)(
		'restores the old choice and reports a %s failure without replaying it',
		async (error) => {
			if (error === 'network') request.mockRejectedValueOnce(new Error('Disconnected'));
			else if (error === 'refused')
				request.mockResolvedValueOnce(Response.json({ detail: 'Access removed' }, { status: 404 }));
			else
				request.mockResolvedValueOnce(
					Response.json({
						name: error === 'wrong identity' ? 'other' : 'invoice',
						enabled: error === 'invalid flag' ? 0 : error === 'inconsistent'
					})
				);
			render();
			control()!.click();
			await vi.waitFor(() => expect(toast.error).toHaveBeenCalledOnce());
			if (error === 'refused') expect(toast.error).toHaveBeenCalledWith('Access removed');
			expect(checked()).toBe('true');
			expect(control()!.matches(':disabled')).toBe(false);
			expect(request).toHaveBeenCalledOnce();
		}
	);

	it('does not write from a retired session', async () => {
		render();
		localStorage.token = 'other';
		control()!.click();
		await tick();
		await tick();
		expect(request).not.toHaveBeenCalled();
		expect(checked()).toBe('true');
	});

	it('does not show a late error in a new session', async () => {
		const reply = Promise.withResolvers<Response>();
		request.mockReturnValueOnce(reply.promise);
		render();
		control()!.click();
		await vi.waitFor(() => expect(request).toHaveBeenCalledOnce());
		localStorage.token = 'other';
		reply.reject(new Error('stale'));
		await vi.waitFor(() => expect(get(skills.writes)).toBe(0));
		expect(toast.error).not.toHaveBeenCalled();
	});
});
