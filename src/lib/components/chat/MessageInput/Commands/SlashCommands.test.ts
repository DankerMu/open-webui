// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { tick } from 'svelte';
import { createClassComponent } from 'svelte/legacy';
import { i18n } from '../../../../../../test/ocu-workspace-fixtures';
import type { OcuUserSkill } from '$lib/apis/ocu/skills';
import { config, skills, user, type SessionUser } from '$lib/stores';
import { get } from 'svelte/store';
import {
	ocuSkillDisplayNames,
	rememberOcuSkills,
	shownSkillName
} from '$lib/components/chat/ocu-skill-call';
import SlashCommands from './SlashCommands.svelte';
import CommandSuggestionList from '../CommandSuggestionList.svelte';

const packages = vi.fn();
const native = vi.fn();
const prompts = vi.fn();
const nativePage = (...items: (typeof NATIVE)[]) => ({
	items: items.map(({ id, ...row }) => ({
		...row,
		kind: 'native',
		key: id,
		display_name: null,
		owner: null,
		owned: false,
		added: true,
		default_enabled: false,
		is_active: true,
		enabled: true,
		published: false,
		write_access: false,
		updated_at: 1
	})),
	total: items.length
});

async function respond(path: string, init: RequestInit) {
	const url = new URL(path, 'http://localhost');
	const auth = new Headers(init.headers).get('authorization');
	if (url.pathname === '/api/v1/ocu/skills/') return Response.json(await packages(auth));
	if (url.pathname === '/api/v1/prompts/') return Response.json(await prompts(auth));
	if (url.pathname === '/api/v1/skill-center/') {
		return Response.json(await native(Object.fromEntries(url.searchParams), auth));
	}
	throw new Error('Unexpected request ' + path);
}

const GROUP = '[data-cy="ocu-skills-slash-group"]';
const NATIVE = { id: 'native-skill', name: 'Native skill', description: '' };
const invoice: OcuUserSkill = {
	name: 'invoice-builder',
	description: 'Builds invoices',
	display_name: null,
	enabled: true
};
const disabled: OcuUserSkill = {
	name: 'harness-smoke-skill',
	description: 'Harness smoke skill',
	display_name: null,
	enabled: false
};
const named = (name: string, display_name: string | null): OcuUserSkill => ({
	name,
	description: '',
	display_name,
	enabled: true
});
const invoiceNamed = named('invoice-builder', '发票生成');
const pdfTools = named('pdf-tools', null);

let component: ReturnType<typeof createClassComponent> | undefined;
let onSelect: ReturnType<typeof vi.fn>;

const setWorkspace = (enabled: boolean) =>
	config.set({ features: { enable_ocu_workspace: enabled } } as never);

// The suggestion renderer mounts this component through the same legacy wrapper and then only
// `$set`s `query` while the user types (RichTextInput/suggestions.ts).
async function render(query = '') {
	component = createClassComponent({
		component: SlashCommands,
		target: document.body,
		props: { query, onSelect },
		context: new Map<unknown, unknown>([['i18n', i18n]])
	});
	await settle(query);
}

async function renderList(command: ReturnType<typeof vi.fn>) {
	component = createClassComponent({
		component: CommandSuggestionList,
		target: document.body,
		props: { char: '/', query: '', command, onSelect },
		context: new Map<unknown, unknown>([['i18n', i18n]])
	});
	await settle('');
}

// One native debounce round (200 ms) is the sync point: it runs after the mount-time OCU fetch.
async function settle(query: string) {
	await tick();
	await vi.advanceTimersByTimeAsync(201);
	expect(native).toHaveBeenLastCalledWith(
		{
			view: 'all',
			kind: 'native',
			usable: 'true',
			page: '1',
			...(query && { query })
		},
		'Bearer session'
	);
}

async function type(query: string) {
	component!.$set({ query });
	await settle(query);
}

const group = () => document.body.querySelector(GROUP);
const rows = () =>
	[...document.body.querySelectorAll(`${GROUP} [data-cy^="ocu-skills-slash-"]`)].map((row) =>
		row.getAttribute('data-cy')
	);
const nativeRow = () =>
	[...document.body.querySelectorAll('button')].find((button) =>
		button.textContent?.includes(NATIVE.name)
	);
const row = (name: string) =>
	document.body.querySelector<HTMLButtonElement>(`[data-cy="ocu-skills-slash-${name}"]`);

describe('slash menu workspace skills group', () => {
	beforeEach(() => {
		vi.useFakeTimers();
		vi.stubGlobal('fetch', respond);
		localStorage.token = 'session';
		user.set({ id: 'reader', role: 'user' } as SessionUser);
		onSelect = vi.fn();
		prompts.mockResolvedValue([]);
		native.mockResolvedValue(nativePage(NATIVE));
		packages.mockResolvedValue([invoice, disabled]);
		setWorkspace(true);
	});

	afterEach(() => {
		component?.$destroy();
		component = undefined;
		document.body.replaceChildren();
		config.set(undefined);
		user.set(undefined);
		localStorage.clear();
		vi.useRealTimers();
		vi.unstubAllGlobals();
		vi.resetAllMocks();
	});

	it('lists only the enabled skills under the Workspace Skills header', async () => {
		await render();
		expect(packages).toHaveBeenCalledWith('Bearer session');
		expect(group()?.textContent).toContain('Workspace Skills');
		expect(rows()).toEqual(['ocu-skills-slash-invoice-builder']);
		expect(row('invoice-builder')?.textContent).toContain('invoice-builder');
	});

	it('filters by query and fetches once across query changes', async () => {
		await render();
		await type('inv');
		expect(rows()).toEqual(['ocu-skills-slash-invoice-builder']);
		await type('INV');
		expect(rows()).toEqual(['ocu-skills-slash-invoice-builder']);
		await type('zzz');
		expect(group()).toBeNull();
		await type('');
		expect(rows()).toEqual(['ocu-skills-slash-invoice-builder']);
		expect(packages).toHaveBeenCalledTimes(1);
	});

	it('sorts the enabled entries by name', async () => {
		packages.mockResolvedValue([
			invoice,
			disabled,
			{ name: 'budget-planner', description: '', display_name: null, enabled: true }
		]);
		await render();
		expect(rows()).toEqual(['ocu-skills-slash-budget-planner', 'ocu-skills-slash-invoice-builder']);
	});

	it('selects an entry by click without touching the native items', async () => {
		await render();
		row('invoice-builder')!.click();
		expect(onSelect).toHaveBeenCalledTimes(1);
		expect(onSelect).toHaveBeenCalledWith({
			type: 'ocu_skill',
			data: expect.objectContaining({ name: 'invoice-builder' })
		});
	});

	it('appends the entries after the native skills for keyboard selection', async () => {
		await render();
		// Query '' with no optional commands: model, settings, the native skill, then the OCU entry.
		component!.selectDown();
		component!.selectDown();
		await tick();
		expect(nativeRow()?.getAttribute('data-selected')).toBe('true');
		component!.selectDown();
		await tick();
		expect(nativeRow()?.getAttribute('data-selected')).toBe('false');
		expect(row('invoice-builder')?.getAttribute('data-selected')).toBe('true');
		await component!.select();
		expect(onSelect).toHaveBeenCalledWith({
			type: 'ocu_skill',
			data: expect.objectContaining({ name: 'invoice-builder' })
		});
	});

	it('omits packages but keeps prompts and native skills while the workspace is off', async () => {
		setWorkspace(false);
		prompts.mockResolvedValue([{ command: 'invoice', name: 'Invoice prompt', content: 'Test' }]);
		await render();
		await type('inv');
		expect(packages).not.toHaveBeenCalled();
		expect(nativeRow()).toBeTruthy();
		await component!.select();
		expect(onSelect).toHaveBeenCalledWith({
			type: 'prompt',
			data: expect.objectContaining({ command: 'invoice' })
		});
		component!.selectDown();
		await component!.select();
		expect(onSelect).toHaveBeenLastCalledWith({ type: 'skill', data: NATIVE });
		expect(group()).toBeNull();
		expect(document.body.querySelector('[data-cy^="ocu-skills-slash-"]')).toBeNull();
	});

	it('moves up from a package to the native row and stops at the first result', async () => {
		await render('inv');
		component!.selectDown();
		await tick();
		expect(row('invoice-builder')?.dataset.selected).toBe('true');
		component!.selectUp();
		await tick();
		expect(nativeRow()?.dataset.selected).toBe('true');
		expect(row('invoice-builder')?.dataset.selected).toBe('false');
		component!.selectUp();
		await tick();
		expect(nativeRow()?.dataset.selected).toBe('true');
		await component!.select();
		expect(onSelect).toHaveBeenCalledOnce();
		expect(onSelect).toHaveBeenCalledWith({ type: 'skill', data: NATIVE });
	});

	it('gives an empty group when the skill list request fails', async () => {
		packages.mockRejectedValue(new Error('HTTP 500'));
		await render();
		expect(packages).toHaveBeenCalledTimes(1);
		expect(group()).toBeNull();
		expect(nativeRow()).toBeTruthy();
	});

	it('inserts the `/` mention the editor writes as <$ocu--name|name>, with no onSelect', async () => {
		const command = vi.fn();
		await renderList(command);
		row('invoice-builder')!.click();
		expect(command).toHaveBeenCalledTimes(1);
		expect(command).toHaveBeenCalledWith({
			id: 'ocu--invoice-builder|invoice-builder',
			label: 'invoice-builder',
			mentionSuggestionChar: '/'
		});
		expect(onSelect).not.toHaveBeenCalled();
	});

	it('keeps the native skill branch: its id, no trigger char, and onSelect', async () => {
		const command = vi.fn();
		await renderList(command);
		nativeRow()!.click();
		expect(command).toHaveBeenCalledWith({
			id: 'native-skill|Native skill',
			label: 'Native skill'
		});
		expect(onSelect).toHaveBeenCalledWith({ type: 'skill', data: NATIVE });
	});

	it('keeps keyboard focus on the chosen package when a native row arrives before it', async () => {
		const waiting = Promise.withResolvers<ReturnType<typeof nativePage>>();
		native.mockReturnValueOnce(waiting.promise);
		packages.mockResolvedValue([invoice, named('invoice-two', null)]);
		await render('inv');
		component!.selectDown();
		await tick();
		expect(row('invoice-two')?.dataset.selected).toBe('true');
		waiting.resolve(nativePage(NATIVE));
		await vi.advanceTimersByTimeAsync(1);
		expect(nativeRow()).toBeTruthy();
		expect(row('invoice-two')?.dataset.selected).toBe('true');
		await component!.select();
		expect(onSelect).toHaveBeenCalledWith({ type: 'ocu_skill', data: named('invoice-two', null) });
	});

	it('keeps prompts usable during a slow native lookup with OCU off', async () => {
		setWorkspace(false);
		const waiting = Promise.withResolvers<ReturnType<typeof nativePage>>();
		native.mockReturnValueOnce(waiting.promise);
		prompts.mockResolvedValue([{ command: 'inv', name: 'Invoice', content: 'Prompt text' }]);
		await render('inv');
		await component!.select();
		expect(onSelect).toHaveBeenCalledWith({
			type: 'prompt',
			data: expect.objectContaining({ command: 'inv' })
		});
		waiting.resolve(nativePage(NATIVE));
		await vi.advanceTimersByTimeAsync(1);
		expect(nativeRow()).toBeTruthy();
		expect(packages).not.toHaveBeenCalled();
	});

	it('rejects a stale query and keeps an empty result ready for a new keyboard selection', async () => {
		const late = Promise.withResolvers<ReturnType<typeof nativePage>>();
		native.mockReturnValueOnce(late.promise).mockResolvedValueOnce(nativePage());
		await render('old');
		component!.selectDown();
		await type('new');
		late.resolve(nativePage(NATIVE));
		await vi.advanceTimersByTimeAsync(1);
		expect(nativeRow()).toBeUndefined();
		await component!.select();
		expect(onSelect).not.toHaveBeenCalled();
		await type('native');
		await component!.select();
		expect(onSelect).toHaveBeenCalledWith({ type: 'skill', data: NATIVE });
	});

	it('refreshes both groups on personal changes and keeps disabled labels for history', async () => {
		await render('inv');
		const finish = skills.beginWrite();
		nativeRow()!.click();
		row(invoice.name)!.click();
		await tick();
		expect(onSelect).not.toHaveBeenCalled();
		expect(group()).toBeNull();
		expect(nativeRow()).toBeUndefined();
		native.mockResolvedValue(nativePage());
		packages.mockResolvedValue([{ ...invoiceNamed, enabled: false }]);
		finish();
		await settle('inv');
		expect(packages).toHaveBeenCalledTimes(2);
		expect(nativeRow()).toBeUndefined();
		expect(group()).toBeNull();
		expect(get(ocuSkillDisplayNames).get(invoice.name)).toBe('发票生成');
	});

	it('rejects a queued click and clears the previous login from every remote group', async () => {
		await render('inv');
		localStorage.token = 'other';
		nativeRow()!.click();
		row(invoice.name)!.click();
		await component!.select();
		window.dispatchEvent(new StorageEvent('storage'));
		await tick();
		expect(onSelect).not.toHaveBeenCalled();
		expect(group()).toBeNull();
		expect(nativeRow()).toBeUndefined();
	});

	it('drops an old package reply when the workspace closes and keeps native failures isolated', async () => {
		const late = Promise.withResolvers<OcuUserSkill[]>();
		packages.mockReturnValueOnce(late.promise);
		await render('inv');
		setWorkspace(false);
		await tick();
		late.resolve([invoice]);
		await vi.advanceTimersByTimeAsync(1);
		expect(group()).toBeNull();
		expect(nativeRow()).toBeTruthy();
		setWorkspace(true);
		native.mockRejectedValueOnce(new Error('network'));
		await type('invoice');
		expect(nativeRow()).toBeUndefined();
		expect(row(invoice.name)).toBeTruthy();
		await component!.select();
		expect(onSelect).toHaveBeenCalledWith({ type: 'ocu_skill', data: invoice });
	});

	describe('display names', () => {
		const slug = (name: string) =>
			document.body.querySelector(`[data-cy="ocu-slash-skill-slug-${name}"]`);
		const invoiceMention = {
			id: 'ocu--invoice-builder|发票生成',
			label: '发票生成',
			mentionSuggestionChar: '/'
		};

		// After the outer set-up: no native skill, so at query 发票 the OCU entry is item 0.
		beforeEach(() => {
			native.mockResolvedValue(nativePage());
			packages.mockResolvedValue([invoiceNamed, pdfTools]);
		});

		it.each([
			['发票', ['ocu-skills-slash-invoice-builder']],
			['invoice', ['ocu-skills-slash-invoice-builder']],
			['INVOICE', ['ocu-skills-slash-invoice-builder']],
			['pdf', ['ocu-skills-slash-pdf-tools']]
		])('query %s matches the display name or the English name', async (query, expected) => {
			await render();
			await type(query);
			expect(rows()).toEqual(expected);
		});

		it('shows the display name first and the English name as secondary text', async () => {
			await render();
			const shown = row('invoice-builder')!.querySelector('span')!;
			expect(shown.textContent?.trim()).toBe('发票生成');
			expect(slug('invoice-builder')?.textContent?.trim()).toBe('invoice-builder');
			expect(shown.compareDocumentPosition(slug('invoice-builder')!)).toBe(
				Node.DOCUMENT_POSITION_FOLLOWING
			);
			expect(row('pdf-tools')!.querySelector('span')!.textContent?.trim()).toBe('pdf-tools');
			expect(slug('pdf-tools')).toBeNull();
		});

		it('sorts by the shown name, not the English name', async () => {
			packages.mockResolvedValue([named('beta-tool', null), named('zeta-tool', 'Alpha 工具')]);
			await render();
			expect(rows()).toEqual(['ocu-skills-slash-zeta-tool', 'ocu-skills-slash-beta-tool']);
		});

		it('hands the skill to onSelect by click and by Enter on the selected row', async () => {
			await render();
			row('invoice-builder')!.click();
			expect(onSelect).toHaveBeenLastCalledWith({ type: 'ocu_skill', data: invoiceNamed });
			await type('发票');
			expect(row('invoice-builder')?.getAttribute('data-selected')).toBe('true');
			await component!.select();
			expect(onSelect).toHaveBeenCalledTimes(2);
			expect(onSelect).toHaveBeenLastCalledWith({ type: 'ocu_skill', data: invoiceNamed });
		});

		it('inserts ocu--{name}|{shown name} with the shown name as label, by click and Enter', async () => {
			const command = vi.fn();
			await renderList(command);
			row('invoice-builder')!.click();
			expect(command).toHaveBeenLastCalledWith(invoiceMention);
			row('pdf-tools')!.click();
			expect(command).toHaveBeenLastCalledWith({
				id: 'ocu--pdf-tools|pdf-tools',
				label: 'pdf-tools',
				mentionSuggestionChar: '/'
			});
			await type('发票');
			expect(row('invoice-builder')?.getAttribute('data-selected')).toBe('true');
			component!._onKeyDown(new KeyboardEvent('keydown', { key: 'Enter' }));
			expect(command).toHaveBeenCalledTimes(3);
			expect(command).toHaveBeenLastCalledWith(invoiceMention);
			expect(onSelect).not.toHaveBeenCalled();
		});

		it('hands the loaded list to the tool-call rows', async () => {
			rememberOcuSkills([named('invoice-builder', null)]);
			await render();
			expect(shownSkillName(get(ocuSkillDisplayNames), 'invoice-builder')).toBe('发票生成');
		});

		it('keeps the rows on their earlier names when the list request fails', async () => {
			rememberOcuSkills([named('invoice-builder', '旧名')]);
			packages.mockRejectedValue(new Error('HTTP 500'));
			await render();
			expect(packages).toHaveBeenCalledTimes(1);
			expect(shownSkillName(get(ocuSkillDisplayNames), 'invoice-builder')).toBe('旧名');
		});
	});
});
