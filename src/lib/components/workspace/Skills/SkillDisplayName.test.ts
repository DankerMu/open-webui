// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';
import { get } from 'svelte/store';
import { toast } from 'svelte-sonner';
import { config, skills, user, type SessionUser } from '$lib/stores';
import { i18n } from '../../../../../test/ocu-workspace-fixtures';
import { ocuSkillDisplayNames, rememberOcuSkills } from '$lib/components/chat/ocu-skill-call';
import SkillDisplayName from './SkillDisplayName.svelte';

vi.mock('svelte-sonner', () => ({ toast: { error: vi.fn() } }));

const name = 'invoice-builder';
const label = '发票生成';
const row = { name, display_name: label, description: 'Invoices', enabled: false };
const list = '/api/v1/ocu/skills/';
const request = vi.fn();
const saved = vi.fn();
let component: ReturnType<typeof mount>;
const input = () => document.querySelector<HTMLInputElement>('input');
const save = () => document.querySelector<HTMLButtonElement>('button');
const shown = () => get(ocuSkillDisplayNames).get(name);

function render(role = 'user', owned = true, allowed = true, enabled = true) {
	user.set({ id: 'me', role, permissions: { workspace: { skills: allowed } } } as SessionUser);
	config.set({ features: { enable_ocu_workspace: enabled } } as never);
	component = mount(SkillDisplayName, {
		target: document.body,
		context: new Map([['i18n', i18n]]),
		props: { name, displayName: label, owned, saved }
	});
	flushSync();
}

async function submit(value: string) {
	input()!.value = value;
	input()!.dispatchEvent(new Event('input', { bubbles: true }));
	await tick();
	save()!.click();
	await tick();
}

beforeEach(() => {
	localStorage.token = 'session';
	vi.stubGlobal('fetch', request);
});
afterEach(async () => {
	await unmount(component);
	user.set(undefined);
	config.set(undefined);
	document.body.replaceChildren();
	vi.unstubAllGlobals();
	vi.resetAllMocks();
});

describe('package display name', () => {
	it.each([
		['user', false, true, true],
		['user', true, false, true],
		['admin', false, true, false]
	] as const)(
		'hides editing for role %s, owned %s, permission %s, workspace %s',
		(role, owned, allowed, enabled) => {
			render(role, owned, allowed, enabled);
			expect(input()).toBeNull();
			expect(save()).toBeNull();
			expect(request).not.toHaveBeenCalled();
		}
	);

	it('uses the stored label, submits untrimmed input once and refreshes even disabled tool labels', async () => {
		render();
		expect(input()?.value).toBe(label);
		expect(input()?.placeholder).toBe(name);
		expect(input()?.hasAttribute('maxlength')).toBe(false);
		expect(input()?.getAttribute('aria-label')).toBe('Display name');
		expect(save()?.textContent?.trim()).toBe('Save');
		const next = '周'.repeat(32);
		const stored = { ...row, display_name: next };
		const commit = Promise.withResolvers<Response>();
		request.mockReturnValueOnce(commit.promise).mockResolvedValueOnce(Response.json([stored]));
		await submit('  ' + next + ' ');
		save()!.click();
		expect(request).toHaveBeenCalledOnce();
		expect(request.mock.calls[0][0]).toBe(list + name + '/display-name');
		expect(JSON.parse(request.mock.calls[0][1].body)).toEqual({ display_name: '  ' + next + ' ' });
		expect(save()?.disabled).toBe(true);
		commit.resolve(Response.json(stored));
		await vi.waitFor(() => expect(shown()).toBe(next));
		expect(input()?.value).toBe(next);
		expect(saved).toHaveBeenCalledOnce();
		expect(request.mock.calls[1][0]).toBe(list);
	});

	it('keeps rejected input and server reason, then clears the label on retry', async () => {
		render();
		const reason = 'display name must be at most 32 characters';
		request.mockImplementation(async (path: string, init: RequestInit) => {
			if (path === list) return Response.json([row]);
			return JSON.parse(String(init.body)).display_name
				? Response.json({ detail: reason }, { status: 400 })
				: Response.json({ ...row, display_name: null });
		});
		await submit('发'.repeat(33));
		await vi.waitFor(() => expect(toast.error).toHaveBeenCalledWith(reason));
		expect(input()?.value).toBe('发'.repeat(33));
		expect(saved).not.toHaveBeenCalled();
		await vi.waitFor(() => expect(save()?.disabled).toBe(false));
		await submit('');
		await vi.waitFor(() => expect(saved).toHaveBeenCalledOnce());
		expect(input()?.value).toBe('');
	});

	it('never uses an administrative response as a readable label', async () => {
		render('admin', false);
		rememberOcuSkills([row]);
		request
			.mockResolvedValueOnce(Response.json({ ...row, display_name: '私有', access_grants: [] }))
			.mockResolvedValueOnce(Response.json([]));
		await submit('私有');
		await vi.waitFor(() => expect(saved).toHaveBeenCalledOnce());
		await vi.waitFor(() => expect(shown()).toBeUndefined());
		expect(input()?.value).toBe('私有');
	});

	it('does not save from a retired login or accept its late response', async () => {
		render();
		const commit = Promise.withResolvers<Response>();
		request.mockReturnValueOnce(commit.promise);
		await submit('晚到');
		localStorage.token = 'other';
		commit.resolve(Response.json({ ...row, display_name: '晚到' }));
		await vi.waitFor(() => expect(get(skills.writes)).toBe(0));
		expect(input()?.value).toBe('晚到');
		expect(saved).not.toHaveBeenCalled();
		await submit('拒绝');
		expect(request).toHaveBeenCalledOnce();
	});

	it('keeps a network failure editable without acknowledging success', async () => {
		render();
		request.mockRejectedValueOnce(new Error('Offline')).mockResolvedValueOnce(Response.json([row]));
		await submit('网络');
		await vi.waitFor(() => expect(toast.error).toHaveBeenCalledWith('Offline'));
		expect(input()?.value).toBe('网络');
		expect(saved).not.toHaveBeenCalled();
	});
});
