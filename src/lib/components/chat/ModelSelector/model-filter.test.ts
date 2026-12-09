import { describe, expect, it } from 'vitest';
import {
	matchesModelFilter,
	modelFilterOptions,
	modelFilterTags,
	modelFilterValue,
	nextModelFilter
} from './model-filter';

// Characterisation of the filter that Selector.svelte ran inline before the extraction:
// expected values come from reading that inline code, not from this module's output.

const t = (key: string) => `T(${key})`;

const local = { value: 'llama', model: { connection_type: 'local', tags: [{ name: 'Coding' }] } };
const external = { value: 'gpt', model: { connection_type: 'external', tags: [{ name: 'chat' }] } };
const direct = { value: 'direct-1', model: { connection_type: 'external', direct: true } };
const bare = { value: 'bare', model: {} };
const hidden = {
	value: 'secret',
	model: { connection_type: 'local', tags: [{ name: 'Zeta' }], info: { meta: { hidden: true } } }
};
const items = [local, external, direct, bare, hidden];

const none = { selectedTag: '', selectedConnectionType: '' };
const listed = (state: { selectedTag: string; selectedConnectionType: string }) =>
	items.filter((item) => matchesModelFilter(item, state)).map((item) => item.value);

describe('modelFilterOptions', () => {
	it('lists local, external, direct, then the tags, translating only the connection labels', () => {
		expect(modelFilterOptions(items, ['chat', 'coding'], t)).toEqual([
			{ value: 'connection:local', label: 'T(Local)' },
			{ value: 'connection:external', label: 'T(External)' },
			{ value: 'connection:direct', label: 'T(Direct)' },
			{ value: 'tag:chat', label: 'chat' },
			{ value: 'tag:coding', label: 'coding' }
		]);
	});

	it('offers only the connections some entry has', () => {
		expect(modelFilterOptions([external, bare], [], t)).toEqual([
			{ value: 'connection:external', label: 'T(External)' }
		]);
		expect(modelFilterOptions([bare], [], t)).toEqual([]);
	});

	it('builds connection options from hidden entries too', () => {
		expect(modelFilterOptions([hidden], [], t)).toEqual([
			{ value: 'connection:local', label: 'T(Local)' }
		]);
	});
});

describe('modelFilterTags', () => {
	it('lowercases, dedupes and sorts the tags of listed entries', () => {
		const shout = { value: 'shout', model: { tags: [{ name: 'CODING' }, { name: 'Art' }] } };
		expect(modelFilterTags([local, external, shout, bare, hidden], false)).toEqual([
			'art',
			'chat',
			'coding'
		]);
	});

	it('includes the tags of hidden entries only when hidden entries are included', () => {
		expect(modelFilterTags([hidden], false)).toEqual([]);
		expect(modelFilterTags([hidden], true)).toEqual(['zeta']);
	});
});

describe('matchesModelFilter', () => {
	it('passes every entry, hidden or without a model, when no filter is active', () => {
		expect(listed(none)).toEqual(['llama', 'gpt', 'direct-1', 'bare', 'secret']);
	});

	it('matches local, external and direct connections', () => {
		expect(listed({ selectedTag: '', selectedConnectionType: 'local' })).toEqual([
			'llama',
			'secret'
		]);
		expect(listed({ selectedTag: '', selectedConnectionType: 'external' })).toEqual([
			'gpt',
			'direct-1'
		]);
		expect(listed({ selectedTag: '', selectedConnectionType: 'direct' })).toEqual(['direct-1']);
	});

	it('passes an entry without a model only when no filter is active', () => {
		expect(matchesModelFilter({}, none)).toBe(true);
		expect(matchesModelFilter({}, { selectedTag: 'chat', selectedConnectionType: '' })).toBe(false);
		expect(matchesModelFilter({}, { selectedTag: '', selectedConnectionType: 'local' })).toBe(
			false
		);
	});

	it('matches no entry for an unknown connection type', () => {
		expect(listed({ selectedTag: '', selectedConnectionType: 'foo' })).toEqual([]);
	});

	it('matches a tag without regard to case', () => {
		expect(listed({ selectedTag: 'coding', selectedConnectionType: '' })).toEqual(['llama']);
		expect(listed({ selectedTag: 'CODING', selectedConnectionType: '' })).toEqual(['llama']);
		expect(listed({ selectedTag: 'zeta', selectedConnectionType: '' })).toEqual(['secret']);
	});

	it('requires both a tag and a connection when both are set', () => {
		expect(listed({ selectedTag: 'chat', selectedConnectionType: 'local' })).toEqual([]);
		expect(listed({ selectedTag: 'chat', selectedConnectionType: 'external' })).toEqual(['gpt']);
	});
});

describe('nextModelFilter', () => {
	it('chooses a tag and clears the connection', () => {
		expect(
			nextModelFilter({ selectedTag: '', selectedConnectionType: 'local' }, 'tag:coding')
		).toEqual({ selectedTag: 'coding', selectedConnectionType: '' });
	});

	it('switches from a tag to a connection and back', () => {
		const onConnection = nextModelFilter(
			{ selectedTag: 'coding', selectedConnectionType: '' },
			'connection:external'
		);
		expect(onConnection).toEqual({ selectedTag: '', selectedConnectionType: 'external' });
		expect(nextModelFilter(onConnection, 'tag:chat')).toEqual({
			selectedTag: 'chat',
			selectedConnectionType: ''
		});
	});

	it('clears both with the empty value', () => {
		expect(nextModelFilter({ selectedTag: 'chat', selectedConnectionType: '' }, '')).toEqual(none);
		expect(nextModelFilter({ selectedTag: '', selectedConnectionType: 'direct' }, '')).toEqual(
			none
		);
	});

	it('keeps the rest of the value after the first prefix', () => {
		expect(nextModelFilter(none, 'tag:a:b')).toEqual({
			selectedTag: 'a:b',
			selectedConnectionType: ''
		});
	});

	it('leaves the state unchanged for a value without a known prefix', () => {
		const state = { selectedTag: 'chat', selectedConnectionType: '' };
		expect(nextModelFilter(state, 'bogus')).toEqual(state);
	});
});

describe('modelFilterValue', () => {
	it('names the active filter, the connection first', () => {
		expect(modelFilterValue(none)).toBe('');
		expect(modelFilterValue({ selectedTag: 'chat', selectedConnectionType: '' })).toBe('tag:chat');
		expect(modelFilterValue({ selectedTag: '', selectedConnectionType: 'direct' })).toBe(
			'connection:direct'
		);
		expect(modelFilterValue({ selectedTag: 'chat', selectedConnectionType: 'local' })).toBe(
			'connection:local'
		);
	});

	it('round-trips every value the transition accepts', () => {
		for (const value of ['', 'tag:chat', 'connection:local', 'connection:direct']) {
			expect(modelFilterValue(nextModelFilter(none, value))).toBe(value);
		}
	});
});
