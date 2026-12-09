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

const none = { selectedTag: '', selectedConnectionType: '', selectedKind: '' };
const listed = (state: { selectedTag: string; selectedConnectionType: string }) =>
	items
		.filter((item) => matchesModelFilter(item, { ...state, selectedKind: '' }, true))
		.map((item) => item.value);

describe('modelFilterOptions', () => {
	it('lists local, external, direct, then the tags, translating only the connection labels', () => {
		expect(modelFilterOptions(items, ['chat', 'coding'], t, true)).toEqual([
			{ value: 'connection:local', label: 'T(Local)' },
			{ value: 'connection:external', label: 'T(External)' },
			{ value: 'connection:direct', label: 'T(Direct)' },
			{ value: 'tag:chat', label: 'chat' },
			{ value: 'tag:coding', label: 'coding' }
		]);
	});

	it('offers only the connections some entry has', () => {
		expect(modelFilterOptions([external, bare], [], t, true)).toEqual([
			{ value: 'connection:external', label: 'T(External)' }
		]);
		expect(modelFilterOptions([bare], [], t, true)).toEqual([]);
	});

	it('builds connection options from hidden entries too', () => {
		expect(modelFilterOptions([hidden], [], t, true)).toEqual([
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
		expect(matchesModelFilter({}, none, true)).toBe(true);
		expect(
			matchesModelFilter(
				{},
				{ selectedTag: 'chat', selectedConnectionType: '', selectedKind: '' },
				true
			)
		).toBe(false);
		expect(
			matchesModelFilter(
				{},
				{ selectedTag: '', selectedConnectionType: 'local', selectedKind: '' },
				true
			)
		).toBe(false);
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
			nextModelFilter(
				{ selectedTag: '', selectedConnectionType: 'local', selectedKind: '' },
				'tag:coding'
			)
		).toEqual({ selectedTag: 'coding', selectedConnectionType: '', selectedKind: '' });
	});

	it('switches from a tag to a connection and back', () => {
		const onConnection = nextModelFilter(
			{ selectedTag: 'coding', selectedConnectionType: '', selectedKind: '' },
			'connection:external'
		);
		expect(onConnection).toEqual({
			selectedTag: '',
			selectedConnectionType: 'external',
			selectedKind: ''
		});
		expect(nextModelFilter(onConnection, 'tag:chat')).toEqual({
			selectedTag: 'chat',
			selectedConnectionType: '',
			selectedKind: ''
		});
	});

	it('clears both with the empty value', () => {
		expect(
			nextModelFilter({ selectedTag: 'chat', selectedConnectionType: '', selectedKind: '' }, '')
		).toEqual(none);
		expect(
			nextModelFilter({ selectedTag: '', selectedConnectionType: 'direct', selectedKind: '' }, '')
		).toEqual(none);
	});

	it('keeps the rest of the value after the first prefix', () => {
		expect(nextModelFilter(none, 'tag:a:b')).toEqual({
			selectedTag: 'a:b',
			selectedConnectionType: '',
			selectedKind: ''
		});
	});

	it('leaves the state unchanged for a value without a known prefix', () => {
		const state = { selectedTag: 'chat', selectedConnectionType: '', selectedKind: '' };
		expect(nextModelFilter(state, 'bogus')).toEqual(state);
	});
});

describe('modelFilterValue', () => {
	it('names the active filter, the connection first', () => {
		expect(modelFilterValue(none)).toBe('');
		expect(
			modelFilterValue({ selectedTag: 'chat', selectedConnectionType: '', selectedKind: '' })
		).toBe('tag:chat');
		expect(
			modelFilterValue({ selectedTag: '', selectedConnectionType: 'direct', selectedKind: '' })
		).toBe('connection:direct');
		expect(
			modelFilterValue({ selectedTag: 'chat', selectedConnectionType: 'local', selectedKind: '' })
		).toBe('connection:local');
	});

	it('round-trips every value the transition accepts', () => {
		for (const value of [
			'',
			'tag:chat',
			'connection:local',
			'connection:direct',
			'kind:llm',
			'kind:agent',
			'kind:team'
		]) {
			expect(modelFilterValue(nextModelFilter(none, value))).toBe(value);
		}
	});
});

// Kind filter: expected values from openspec/changes/webui-agent-platform-foundation/specs/
// webui-selector-kinds/spec.md (kind options, one filter at a time, hidden entries).

const agent = { value: 'helper', model: { preset: true, connection_type: 'local' } };
const team = {
	value: 'crew',
	model: {
		preset: true,
		tags: [{ name: 'chat' }],
		info: { meta: { team: { members: ['helper'] } } }
	}
};
const hiddenAgent = { value: 'ghost', model: { preset: true, info: { meta: { hidden: true } } } };
const hiddenTeam = {
	value: 'ghost-crew',
	model: { preset: true, info: { meta: { hidden: true, team: { members: ['helper'] } } } }
};
const mixed = [local, external, agent, team, hiddenAgent];

const LLM = { value: 'kind:llm', label: 'T(LLM)' };
const AGENT = { value: 'kind:agent', label: 'T(Agent)' };
const TEAM = { value: 'kind:team', label: 'T(Team)' };

const kindState = (selectedKind: string) => ({ ...none, selectedKind });
const matched = (list: typeof mixed, state: typeof none, includeHidden: boolean) =>
	list.filter((item) => matchesModelFilter(item, state, includeHidden)).map((item) => item.value);

describe('kind options', () => {
	it('come first as LLM, Agent, Team, then the connections, then the tags', () => {
		expect(modelFilterOptions([...mixed, direct], ['chat', 'coding'], t, false)).toEqual([
			LLM,
			AGENT,
			TEAM,
			{ value: 'connection:local', label: 'T(Local)' },
			{ value: 'connection:external', label: 'T(External)' },
			{ value: 'connection:direct', label: 'T(Direct)' },
			{ value: 'tag:chat', label: 'chat' },
			{ value: 'tag:coding', label: 'coding' }
		]);
	});

	it('offer LLM and Agent always and Team only when some entry is a team', () => {
		expect(modelFilterOptions([bare], [], t, false)).toEqual([LLM, AGENT]);
		expect(modelFilterOptions([], [], t, false)).toEqual([LLM, AGENT]);
		expect(modelFilterOptions([bare, agent], [], t, false)).toEqual([
			LLM,
			AGENT,
			{ value: 'connection:local', label: 'T(Local)' }
		]);
	});

	it('leave out Team when the only team is hidden', () => {
		expect(modelFilterOptions([bare, hiddenTeam], [], t, false)).toEqual([LLM, AGENT]);
		expect(modelFilterOptions([bare, hiddenTeam, team], [], t, false)).toEqual([LLM, AGENT, TEAM]);
	});

	it('are not offered in selectionOnly mode, where the other options stay', () => {
		expect(modelFilterOptions([local, team], ['coding'], t, false)).toEqual([
			LLM,
			AGENT,
			TEAM,
			{ value: 'connection:local', label: 'T(Local)' },
			{ value: 'tag:coding', label: 'coding' }
		]);
		expect(modelFilterOptions([local, team], ['coding'], t, true)).toEqual([
			{ value: 'connection:local', label: 'T(Local)' },
			{ value: 'tag:coding', label: 'coding' }
		]);
	});

	it('are built from the whole list, not from the entries an active filter or search lists', () => {
		const onAgent = mixed.filter((item) => matchesModelFilter(item, kindState('agent'), false));
		expect(onAgent.map((item) => item.value)).toEqual(['helper']);
		expect(modelFilterOptions(onAgent, [], t, false)).toEqual([
			LLM,
			AGENT,
			{ value: 'connection:local', label: 'T(Local)' }
		]);
		expect(modelFilterOptions(mixed, [], t, false).slice(0, 3)).toEqual([LLM, AGENT, TEAM]);
	});
});

describe('kind match', () => {
	it('lists only the entries of the chosen kind, by modelKind', () => {
		expect(matched(mixed, kindState('llm'), false)).toEqual(['llama', 'gpt']);
		expect(matched(mixed, kindState('agent'), false)).toEqual(['helper']);
		expect(matched(mixed, kindState('team'), false)).toEqual(['crew']);
	});

	it('lists every kind when no kind is chosen', () => {
		expect(matched(mixed, none, false)).toEqual(['llama', 'gpt', 'helper', 'crew']);
	});

	it('leaves a hidden agent out unless hidden entries are included', () => {
		expect(matched([hiddenAgent], kindState('agent'), false)).toEqual([]);
		expect(matched([hiddenAgent], kindState('agent'), true)).toEqual(['ghost']);
		expect(matched([hiddenAgent], none, false)).toEqual([]);
	});

	it('matches no entry for an unknown kind', () => {
		expect(matched(mixed, kindState('robot'), true)).toEqual([]);
	});
});

describe('kind transition', () => {
	it('choosing a kind clears the tag and the connection', () => {
		expect(nextModelFilter({ ...none, selectedTag: 'chat' }, 'kind:agent')).toEqual(
			kindState('agent')
		);
		expect(nextModelFilter({ ...none, selectedConnectionType: 'external' }, 'kind:llm')).toEqual(
			kindState('llm')
		);
	});

	it('choosing a tag or a connection clears the kind', () => {
		expect(nextModelFilter(kindState('agent'), 'tag:chat')).toEqual({
			...none,
			selectedTag: 'chat'
		});
		expect(nextModelFilter(kindState('agent'), 'connection:external')).toEqual({
			...none,
			selectedConnectionType: 'external'
		});
	});

	it('the empty value clears all three', () => {
		expect(nextModelFilter(kindState('team'), '')).toEqual(none);
		expect(
			nextModelFilter(
				{ selectedTag: 'chat', selectedConnectionType: 'local', selectedKind: 'llm' },
				''
			)
		).toEqual(none);
	});

	it('names the active kind', () => {
		expect(modelFilterValue(kindState('agent'))).toBe('kind:agent');
	});
});
