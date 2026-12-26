// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';
import { get } from 'svelte/store';
import { toast } from 'svelte-sonner';
import { config, skills, user, type SessionUser } from '$lib/stores';
import { i18n } from '../../../../../test/ocu-workspace-fixtures';
import SkillUpload from './SkillUpload.svelte';

vi.mock('focus-trap', () => import('../../../../../test/focus-trap-double'));
vi.mock('svelte-sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const zip = new File(['file'], 'local.zip');
const receipt = { name: 'invoice', description: 'work', size: 4, zip_sha256: '1'.repeat(64) };
const button = () => document.querySelector('button');
const input = () => document.querySelector<HTMLInputElement>('input[type=file]');
const error = () => document.querySelector('[data-cy=ocu-skills-upload-error]');
const uploaded = vi.fn();
const request = vi.fn();
let component: ReturnType<typeof mount>;

function render(role = 'user', allowed = true, enabled = true) {
	user.set({ id: 'me', role, permissions: { workspace: { skills: allowed } } } as SessionUser);
	config.set({ features: { enable_ocu_workspace: enabled } } as never);
	component = mount(SkillUpload, {
		target: document.body,
		context: new Map([['i18n', i18n]]),
		props: { uploaded }
	});
	flushSync();
}

async function open() {
	button()!.click();
	await tick();
	return input()!;
}

async function choose(picker: HTMLInputElement, files = [zip]) {
	Object.defineProperty(picker, 'files', { configurable: true, value: files });
	picker.dispatchEvent(new Event('change'));
	await tick();
}

beforeEach(() => {
	localStorage.token = 'session';
	Element.prototype.animate = () => ({ cancel() {}, effect: null }) as unknown as Animation;
	vi.stubGlobal('fetch', request);
});
afterEach(async () => {
	await unmount(component);
	user.set(undefined);
	config.set(undefined);
	delete (Element.prototype as Partial<Element>).animate;
	vi.unstubAllGlobals();
	vi.resetAllMocks();
	document.body.replaceChildren();
});

describe('uploading skill packages', () => {
	it.each([
		['user', false, true],
		['pending', true, true],
		['admin', false, false],
		['user', true, false]
	] as const)('hides upload for %s (permission %s, workspace %s)', (role, allowed, enabled) => {
		render(role, allowed, enabled);
		expect(button()).toBeNull();
		expect(input()).toBeNull();
		expect(request).not.toHaveBeenCalled();
	});

	it('presents the ZIP picker and both timing limits before choosing a file', async () => {
		render('admin', false);
		const picker = await open();
		expect(picker.type).toBe('file');
		expect(picker.accept).toBe('.zip,application/zip');
		expect(document.body.textContent).toContain('private');
		expect(document.body.textContent).toContain('without review');
		expect(document.body.textContent).toContain('rebuilt');
		expect(document.body.textContent).toContain('60–420 s');
		await choose(picker, []);
		expect(request).not.toHaveBeenCalled();
	});

	it('prevents duplicate writes and shows the stored result only after confirmation', async () => {
		render();
		const pending = Promise.withResolvers<Response>();
		request.mockReturnValue(pending.promise);
		const picker = await open();
		await choose(picker);
		await choose(picker);
		expect(request).toHaveBeenCalledOnce();
		expect(request.mock.calls[0][1].body).toBe(zip);
		expect(uploaded).not.toHaveBeenCalled();
		expect(toast.success).not.toHaveBeenCalled();
		expect(get(skills.writes)).toBe(1);
		pending.resolve(Response.json(receipt));
		await vi.waitFor(() => expect(uploaded).toHaveBeenCalledOnce());
		expect(toast.success).toHaveBeenCalledOnce();
		expect(toast.success).toHaveBeenCalledWith('File uploaded successfully', {
			description: 'invoice.zip · SHA-256 111111111111…'
		});
		expect(input()).toBeNull();
		expect(get(skills.writes)).toBe(0);
	});

	it('keeps the dialog open on network and server failures and allows the same file again', async () => {
		render();
		request
			.mockRejectedValueOnce(new TypeError('Offline'))
			.mockResolvedValueOnce(Response.json({ detail: 'Already reserved' }, { status: 409 }))
			.mockResolvedValueOnce(Response.json({ ...receipt, zip_sha256: null }))
			.mockResolvedValueOnce(Response.json(receipt));
		const picker = await open();
		for (const reason of ['Offline', 'Already reserved', 'Invalid package upload receipt']) {
			await choose(picker);
			await vi.waitFor(() => expect(error()?.textContent?.trim()).toBe(reason));
			expect(uploaded).not.toHaveBeenCalled();
			expect(toast.success).not.toHaveBeenCalled();
			expect(picker.value).toBe('');
		}
		await choose(picker);
		await vi.waitFor(() => expect(uploaded).toHaveBeenCalledOnce());
		expect(error()).toBeNull();
	});

	it('does not send a chosen file from a retired login', async () => {
		render();
		const picker = await open();
		localStorage.token = 'other';
		await choose(picker);
		expect(request).not.toHaveBeenCalled();
	});

	it('ignores the upload reply after a session change', async () => {
		render();
		const pending = Promise.withResolvers<Response>();
		request.mockReturnValue(pending.promise);
		await choose(await open());
		expect(request).toHaveBeenCalledOnce();
		localStorage.token = 'other';
		pending.resolve(Response.json(receipt));
		await vi.waitFor(() => expect(get(skills.writes)).toBe(0));
		expect(uploaded).not.toHaveBeenCalled();
		expect(toast.success).not.toHaveBeenCalled();
		expect(error()).toBeNull();
	});
});
