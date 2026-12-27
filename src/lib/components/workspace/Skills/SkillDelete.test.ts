// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount, type ComponentProps } from 'svelte';
import { get } from 'svelte/store';
import { toast } from 'svelte-sonner';
import { config, skills, user, type SessionUser } from '$lib/stores';
import { i18n } from '../../../../../test/ocu-workspace-fixtures';
import { ocuSkillDisplayNames, rememberOcuSkills } from '$lib/components/chat/ocu-skill-call';
import SkillDelete from './SkillDelete.svelte';

vi.mock('focus-trap', () => import('../../../../../test/focus-trap-double'));
vi.mock('svelte-sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const pack = {
	kind: 'uploaded',
	key: 'invoice',
	name: 'invoice',
	display_name: '发票',
	owned: true,
	write_access: true
} as const;
const native = { ...pack, kind: 'native', name: '发票', display_name: null, owned: false } as const;
const list = '/api/v1/ocu/skills/';
const request = vi.fn();
let component: ReturnType<typeof mount>;
const open = () => document.querySelector<HTMLButtonElement>('button[aria-label="Delete"]');
const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]');
const confirm = () => dialog()!.querySelectorAll('button')[1];

function render(
	item: ComponentProps<typeof SkillDelete>['item'],
	role = 'user',
	allowed = true,
	enabled = true
) {
	user.set({ id: 'owner', role, permissions: { workspace: { skills: allowed } } } as SessionUser);
	config.set({ features: { enable_ocu_workspace: enabled } } as never);
	component = mount(SkillDelete, {
		target: document.body,
		context: new Map([['i18n', i18n]]),
		props: { item }
	});
	flushSync();
}

beforeEach(() => {
	localStorage.token = 'session';
	vi.stubGlobal('fetch', request);
	Element.prototype.animate = () => ({ cancel() {}, effect: null }) as unknown as Animation;
});
afterEach(async () => {
	await unmount(component);
	user.set(undefined);
	config.set(undefined);
	document.body.replaceChildren();
	delete (Element.prototype as Partial<Element>).animate;
	vi.unstubAllGlobals();
	vi.resetAllMocks();
});

describe('confirmed skill deletion', () => {
	it.each([
		[pack, 'user', false, true],
		[{ ...pack, owned: false }, 'user', true, true],
		[{ ...pack, write_access: false }, 'user', true, true],
		[pack, 'admin', true, false],
		[native, 'user', false, true]
	] as const)(
		'does not offer deletion without management authority %#',
		(item, role, allowed, enabled) => {
			render(item, role, allowed, enabled);
			expect(open()).toBeNull();
			expect(request).not.toHaveBeenCalled();
		}
	);

	it.each([
		[pack, 'Script package', list + 'invoice'],
		[native, 'Instruction skill', '/api/v1/skills/id/invoice/delete']
	] as const)('binds one confirmation to the %s endpoint', async (item, kind, path) => {
		render(item, 'user', true, item.kind === 'uploaded');
		rememberOcuSkills([{ name: 'invoice', display_name: '发票', description: '', enabled: false }]);
		const pending = Promise.withResolvers<Response>();
		request.mockReturnValueOnce(pending.promise).mockResolvedValueOnce(Response.json([]));
		open()!.dispatchEvent(new MouseEvent('click', { shiftKey: true }));
		await tick();
		for (const text of [kind, 'invoice', '发票']) expect(dialog()?.textContent).toContain(text);
		if (item.kind === 'uploaded') {
			expect(dialog()?.textContent).toContain('reserved');
			expect(dialog()?.textContent).toContain('rebuilt');
		}
		expect(request).not.toHaveBeenCalled();
		dialog()!.querySelector('button')!.click();
		await tick();
		expect(dialog()).toBeNull();
		expect(request).not.toHaveBeenCalled();
		open()!.click();
		await tick();
		const action = confirm();
		action.click();
		action.click();
		await vi.waitFor(() => expect(request).toHaveBeenCalledOnce());
		expect(request.mock.calls[0][0]).toBe(path);
		expect(request.mock.calls[0][1].method).toBe('DELETE');
		expect(new Headers(request.mock.calls[0][1].headers).get('Authorization')).toBe(
			'Bearer session'
		);
		expect(open()?.disabled).toBe(true);
		pending.resolve(Response.json(true));
		await vi.waitFor(() => expect(toast.success).toHaveBeenCalledOnce());
		if (item.kind === 'uploaded') {
			await vi.waitFor(() => expect(get(ocuSkillDisplayNames).has('invoice')).toBe(false));
			expect(request.mock.calls[1][0]).toBe(list);
		} else {
			expect(get(ocuSkillDisplayNames).get('invoice')).toBe('发票');
			expect(request).toHaveBeenCalledOnce();
		}
	});

	it.each(['session', 'role', 'workspace'])('checks %s again before sending', async (change) => {
		render(pack);
		open()!.click();
		await tick();
		const action = confirm();
		if (change === 'session') localStorage.token = 'other';
		if (change === 'role') user.set({ id: 'owner', role: 'user' } as SessionUser);
		if (change === 'workspace') config.set(undefined);
		action.click();
		await tick();
		await tick();
		expect(request).not.toHaveBeenCalled();
	});

	it.each(['network', 'receipt', 'denied'])(
		'reports %s failure and never repeats DELETE',
		async (failure) => {
			render(pack);
			if (failure === 'network') request.mockRejectedValueOnce(new Error('Offline'));
			else
				request.mockResolvedValueOnce(
					failure === 'receipt'
						? Response.json(false)
						: Response.json({ detail: 'Forbidden' }, { status: 403 })
				);
			request.mockResolvedValueOnce(Response.json([]));
			open()!.click();
			await tick();
			confirm().click();
			await vi.waitFor(() => expect(toast.error).toHaveBeenCalledOnce());
			expect(toast.success).not.toHaveBeenCalled();
			expect(get(skills.writes)).toBe(0);
			expect(request.mock.calls.map(([path]) => path)).toEqual([list + 'invoice', list]);
		}
	);
});
