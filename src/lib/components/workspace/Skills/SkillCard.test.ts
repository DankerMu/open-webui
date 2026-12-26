// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import type { SkillItem } from '$lib/apis/skill-center';
import { i18n } from '../../../../../test/ocu-workspace-fixtures';
import SkillCard from './SkillCard.svelte';

const base = {
	key: 'invoice',
	name: 'Invoice',
	display_name: null,
	description: null,
	owner: null,
	owned: false,
	added: false,
	published: true,
	default_enabled: false,
	enabled: false,
	write_access: false,
	updated_at: 1
};

let card: ReturnType<typeof mount>;
function render(item: SkillItem, view: 'all' | 'mine') {
	card = mount(SkillCard, {
		target: document.body,
		context: new Map([['i18n', i18n]]),
		props: { item, view }
	});
	flushSync();
	return document.querySelector('[role=group]')!;
}

afterEach(() => {
	unmount(card);
	document.body.innerHTML = '';
});

describe('skill card state', () => {
	it('distinguishes a globally active native skill from personal availability', () => {
		const row = render({ ...base, kind: 'native', is_active: true, added: false }, 'all');
		expect(row.id).toBe('skill-item-native-invoice');
		expect(row.textContent).toContain('Instruction skill');
		expect(row.textContent).toContain('Published');
		expect(row.textContent).toContain('Unavailable');
		expect(row.textContent).not.toContain('Inactive');
		expect(row.textContent).toContain('No description');
		expect(row.textContent).toContain('Deleted User');
		expect(row.textContent).toContain('Read Only');
		expect(row.querySelector('button')?.textContent?.trim()).toBe('Add');
	});

	it('identifies a public default without offering an addition', () => {
		const row = render(
			{ ...base, kind: 'native', is_active: true, default_enabled: true, enabled: true },
			'all'
		);
		expect(row.querySelector('button')).toBeNull();
		expect(row.textContent).toContain('Default');
	});

	it('keeps a package label, key and author visible without leaking origin markers on All', () => {
		const row = render(
			{
				...base,
				kind: 'uploaded',
				disabled: false,
				display_name: '开票',
				name: 'invoice',
				description: '开具发票',
				owner: { id: 'u', name: 'Ada' },
				owned: true,
				default_enabled: true,
				added: true,
				published: false,
				enabled: true,
				write_access: true
			},
			'all'
		);
		expect(row.id).toBe('skill-item-uploaded-invoice');
		for (const label of [
			'Script package',
			'开票',
			'/invoice',
			'开具发票',
			'Ada',
			'Unpublished',
			'Available'
		])
			expect(row.textContent).toContain(label);
		expect(row.textContent).not.toMatch(/Created by me|Added by me|Read Only/);
		expect(row.querySelectorAll('button')).toHaveLength(1);
		expect(row.querySelector('button')?.textContent?.trim()).toBe('Remove');
	});

	it('shows both applicable origins on one card in Mine', () => {
		const row = render(
			{ ...base, kind: 'native', is_active: false, owned: true, added: true },
			'mine'
		);
		for (const label of ['Inactive', 'Created by me', 'Added by me'])
			expect(row.textContent).toContain(label);
		expect(document.querySelectorAll('[role=group]')).toHaveLength(1);
	});

	it('shows the English package name without a label and marks a disabled addition', () => {
		const row = render(
			{ ...base, kind: 'uploaded', name: 'invoice', disabled: true, added: true },
			'mine'
		);
		expect(row.textContent?.match(/invoice/g)).toHaveLength(1);
		for (const label of ['invoice', 'Unavailable', 'Disabled', 'Added by me', 'Remove'])
			expect(row.textContent).toContain(label);
		expect(row.textContent).not.toContain('Created by me');
	});
});
