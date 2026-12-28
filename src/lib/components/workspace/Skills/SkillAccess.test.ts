// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';
import { toast } from 'svelte-sonner';
import { user, config, type SessionUser } from '$lib/stores';
import { i18n } from '../../../../../test/ocu-workspace-fixtures';
import SkillAccess from './SkillAccess.svelte';

vi.mock('focus-trap', () => import('../../../../../test/focus-trap-double'));
vi.mock('svelte-sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

const native = { kind: 'native', key: 'weekly' } as const;
const pack = { kind: 'uploaded', key: 'weekly' } as const;
const published = { principal_type: 'user', principal_id: '*', permission: 'read' };
const group = { principal_type: 'group', principal_id: 'g', permission: 'read' };
const row = { name: 'weekly', display_name: 'Schedule', access_grants: [group] };
const admin = '/api/v1/ocu/skills/admin';
const detail = '/api/v1/skills/id/weekly';
const requests: string[] = [];
const refresh = vi.fn(async () => {});
let component: ReturnType<typeof mount> | undefined;

function render(reply: (path: string, data: unknown) => unknown, role = 'admin', enabled = true) {
	user.set({ role, id: 'me' } as SessionUser);
	config.set({ features: { enable_ocu_workspace: enabled } } as never);
	vi.stubGlobal('fetch', async (path: string, init: RequestInit) => {
		if (path.startsWith('/api/v1/groups/')) return Response.json([{ id: 'g', name: 'Staff' }]);
		if (path === '/api/v1/users/u/info') return Response.json({ id: 'u', name: 'Ursula' });
		requests.push(path);
		const result = await reply(path, init.body && JSON.parse(String(init.body)));
		return Response.json(result);
	});
	component = mount(SkillAccess, {
		target: document.body,
		props: { refresh },
		context: new Map([['i18n', i18n]])
	});
	flushSync();
	return component as unknown as { open: (item?: typeof native | typeof pack) => Promise<void> };
}

const dialog = () => document.querySelector<HTMLElement>('[role=dialog]');
const visibility = () => dialog()!.querySelector<HTMLSelectElement>('select')!;
async function publish() {
	const select = visibility();
	select.value = 'public';
	select.dispatchEvent(new Event('change'));
	await tick();
}

beforeEach(() => {
	localStorage.token = 'session';
	requests.length = 0;
	Element.prototype.animate = () => ({ cancel() {}, effect: null }) as unknown as Animation;
});
afterEach(async () => {
	if (component) await unmount(component);
	user.set(undefined);
	config.set(undefined);
	document.body.replaceChildren();
	delete (Element.prototype as Partial<Element>).animate;
	vi.clearAllMocks();
	vi.unstubAllGlobals();
});

describe('administrator skill access', () => {
	it('keeps the full package list separate from personal actions and reads it once', async () => {
		const access = render(() => [row, { ...row, name: 'other', display_name: null }]);
		await access.open();
		await tick();
		expect(dialog()?.textContent).toContain('Schedule');
		expect(dialog()?.textContent).toContain('other');
		expect(dialog()?.textContent).not.toMatch(/Download|Add|Remove/);
		expect(dialog()?.querySelectorAll('button')).toHaveLength(7);
		expect(dialog()?.querySelectorAll('button[aria-label="Delete"]')).toHaveLength(2);
		const inputs = dialog()!.querySelectorAll<HTMLInputElement>('input[aria-label="Display name"]');
		expect([...inputs].map((field) => [field.placeholder, field.value])).toEqual([
			['weekly', 'Schedule'],
			['other', '']
		]);
		expect(requests).toEqual([admin]);
	});

	it('reports a failed management listing without opening an empty list', async () => {
		const access = render(() => {
			throw new Error('Offline');
		});
		await access.open();
		await tick();
		expect(requests).toEqual([admin]);
		expect(dialog()).toBeNull();
		expect(toast.error).toHaveBeenCalledOnce();
	});

	it.each([
		{ confirmed: true, listFails: true, retained: false },
		{ confirmed: false, listFails: true, retained: true },
		{ confirmed: false, listFails: false, retained: false }
	])(
		'reconciles a management delete without replaying it %#',
		async ({ confirmed, listFails, retained }) => {
			const access = render((path) => {
				if (path === admin) {
					if (requests.length === 1) return [row];
					if (listFails) throw new Error('Listing failed');
					return [];
				}
				if (path === '/api/v1/ocu/skills/weekly') {
					if (!listFails) throw new Error('Lost response');
					return confirmed;
				}
				return [];
			});
			await access.open();
			await tick();
			const remove = () =>
				dialog()?.querySelector<HTMLButtonElement>('button[aria-label="Delete"]');
			remove()!.click();
			await tick();
			const confirm = document.querySelector('[role=dialog][aria-label="Delete skill?"]')!;
			confirm.querySelectorAll('button')[1].click();
			await vi.waitFor(() =>
				expect(requests).toEqual([admin, '/api/v1/ocu/skills/weekly', admin, '/api/v1/ocu/skills/'])
			);
			expect(!!remove()).toBe(retained);
			expect(toast.success).toHaveBeenCalledTimes(confirmed ? 1 : 0);
			expect(toast.error).toHaveBeenCalledWith(listFails ? 'Listing failed' : 'Lost response');
		}
	);

	it('blocks employees even when the caller tries both kinds and management', async () => {
		const access = render(() => [row], 'user');
		await access.open();
		await access.open(native);
		await access.open(pack);
		expect(requests).toEqual([]);
		expect(dialog()).toBeNull();
	});

	it('keeps native access when package management is disabled', async () => {
		const access = render(() => ({ id: 'weekly', access_grants: [group] }), 'admin', false);
		await access.open();
		await access.open(pack);
		await access.open(native);
		await vi.waitFor(() => expect(dialog()?.textContent).toContain('Staff'));
		expect(dialog()?.querySelectorAll('select')).toHaveLength(2);
		expect(requests).toEqual([detail]);
	});

	it.each(
		[
			null,
			[],
			[{ ...row, name: 'other' }],
			[{ ...row, access_grants: null }],
			[{ ...row, access_grants: [{ ...group, permission: 'write' }] }],
			[row, row]
		].map((data) => ({ data }))
	)('never turns a bad or missing listing %# into an empty replacement', async ({ data }) => {
		const access = render(() => data);
		await access.open(pack);
		expect(toast.error).toHaveBeenCalledOnce();
		expect(dialog()).toBeNull();
		expect(requests).toEqual([admin]);
	});

	it('discards a late listing when the browser changes accounts', async () => {
		const pending = Promise.withResolvers<unknown>();
		const access = render(() => pending.promise);
		const ready = access.open(pack);
		localStorage.token = 'other';
		pending.resolve([row]);
		await ready;
		expect(dialog()).toBeNull();
	});

	it('does not reopen the editor after closing the management list during a read', async () => {
		const pending = Promise.withResolvers<unknown>();
		const access = render(() => (requests.length === 1 ? [row] : pending.promise));
		await access.open();
		await tick();
		[...dialog()!.querySelectorAll('button')]
			.find((button) => button.textContent?.trim() === 'Access')!
			.click();
		await vi.waitFor(() => expect(requests).toEqual([admin, admin]));
		dialog()!.querySelector('button')!.click();
		await tick();
		pending.resolve([row]);
		await new Promise((resolve) => setTimeout(resolve, 0));
		expect(dialog()).toBeNull();
	});

	it('keeps named read grants on publish and reloads only the grants actually stored', async () => {
		const named = { ...published, principal_id: 'u' };
		const stored = { ...row, access_grants: [group, named] };
		const bodies: unknown[] = [];
		const access = render((path, data) => {
			if (path === admin) return [stored];
			bodies.push(data);
			stored.access_grants = [published];
			return stored;
		});
		await access.open(pack);
		await vi.waitFor(() => expect(dialog()?.textContent).toContain('Ursula'));
		expect(dialog()?.textContent).toContain('Staff');
		expect(visibility().value).toBe('private');
		expect(dialog()?.querySelectorAll('select')).toHaveLength(1);
		expect([...visibility().options].map((option) => option.value)).toEqual(['private', 'public']);
		expect(bodies).toEqual([]);
		await publish();
		await vi.waitFor(() => expect(refresh).toHaveBeenCalledOnce());
		expect(bodies).toEqual([{ access_grants: [group, named, published] }]);
		expect(toast.error).toHaveBeenCalledOnce();
		expect(requests).toEqual([admin, admin, '/api/v1/ocu/skills/weekly/access', admin]);
		expect(visibility().value).toBe('public');
		expect(dialog()?.textContent).not.toMatch(/Staff|Ursula/);
	});

	it('closes after an unreadable recovery instead of allowing another replacement', async () => {
		const access = render((path) => (path === admin && requests.length < 3 ? [row] : null));
		await access.open(pack);
		await tick();
		await publish();
		await vi.waitFor(() => expect(dialog()).toBeNull());
		expect(requests).toEqual([admin, admin, '/api/v1/ocu/skills/weekly/access', admin]);
		expect(toast.error).toHaveBeenCalled();
	});

	it('ends the old dialog before a click from a retired session can apply a choice', async () => {
		const access = render(() => [row]);
		await access.open(pack);
		await tick();
		localStorage.token = 'other';
		await publish();
		expect(requests).toEqual([admin]);
		expect(dialog()).toBeNull();
	});

	it('does not overwrite intervening named grants and restores the current view', async () => {
		let stored = { id: 'weekly', access_grants: [] as (typeof group)[] };
		const access = render(() => stored);
		await access.open(native);
		await tick();
		stored = { ...stored, access_grants: [group] };
		await publish();
		await vi.waitFor(() => expect(dialog()?.textContent).toContain('Staff'));
		expect(visibility().value).toBe('private');
		expect(requests.every((path) => path === detail)).toBe(true);
		expect(toast.error).toHaveBeenCalled();
	});

	it.each([native, pack])(
		'deduplicates writes and recovers from a mismatched $kind receipt after commit',
		async (item) => {
			const release = Promise.withResolvers<void>();
			const stored = { ...row, id: 'weekly', access_grants: [group] };
			const bodies: unknown[] = [];
			const access = render(async (path, data) => {
				if (path === detail) return stored;
				if (path === admin) return [stored];
				bodies.push(data);
				await release.promise;
				stored.access_grants = [group, published];
				return { ...stored, name: 'wrong', id: 'wrong' };
			});
			await access.open(item);
			await vi.waitFor(() => expect(dialog()?.textContent).toContain('Staff'));
			await publish();
			await publish();
			await vi.waitFor(() => expect(bodies).toHaveLength(1));
			release.resolve();
			await vi.waitFor(() => expect(refresh).toHaveBeenCalledOnce());
			expect(toast.error).toHaveBeenCalled();
			expect(bodies).toEqual([{ access_grants: [group, published] }]);
			expect(visibility().value).toBe('public');
			expect(requests.at(-1)).toBe(item.kind === 'native' ? detail : admin);
		}
	);

	it('does not submit if the session changes while checking the saved grants', async () => {
		const pending = Promise.withResolvers<unknown>();
		const access = render(() => (requests.length === 1 ? [row] : pending.promise));
		await access.open(pack);
		await tick();
		await publish();
		await vi.waitFor(() => expect(requests).toEqual([admin, admin]));
		localStorage.token = 'other';
		pending.resolve([row]);
		await new Promise((resolve) => setTimeout(resolve, 0));
		expect(requests).toEqual([admin, admin]);
		expect(dialog()).toBeNull();
	});

	it.each([
		{ item: native, leaveCenter: false, fail: false },
		{ item: pack, leaveCenter: false, fail: false },
		{ item: pack, leaveCenter: true, fail: false },
		{ item: pack, leaveCenter: true, fail: true }
	])(
		'finishes an accepted removal after closing during the grant check %#',
		async ({ item, leaveCenter, fail }) => {
			const gate = Promise.withResolvers<void>();
			const bodies: unknown[] = [];
			const stored = { ...row, id: item.key };
			const access = render(async (path, data) => {
				if (requests.length === 2) await gate.promise;
				if (path === detail) return stored;
				if (path === admin) return [stored];
				bodies.push(data);
				if (fail) throw new Error('access denied');
				stored.access_grants = [];
				return stored;
			});
			await access.open(item);
			await vi.waitFor(() => expect(dialog()?.textContent).toContain('Staff'));
			dialog()!.querySelector<HTMLButtonElement>('button.rounded-full')!.click();
			await vi.waitFor(() => expect(requests).toHaveLength(2));
			dialog()!.querySelector('button')!.click();
			await tick();
			expect(dialog()).toBeNull();
			if (leaveCenter) {
				await unmount(component!);
				component = undefined;
			}
			gate.resolve();
			await vi.waitFor(() => expect(bodies).toEqual([{ access_grants: [] }]));
			expect(stored.access_grants).toEqual(fail ? [group] : []);
			expect(toast.error).toHaveBeenCalledTimes(fail ? 1 : 0);
			expect(refresh).toHaveBeenCalledTimes(leaveCenter ? 0 : 1);
			expect(dialog()).toBeNull();
		}
	);
});
