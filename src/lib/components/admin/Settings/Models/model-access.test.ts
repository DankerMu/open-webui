import { describe, expect, it } from 'vitest';
import { accessClass, accessState, bulkTargets, grantsOf } from './model-access';

// Row shapes of GET /api/models (backend/open_webui/utils/models.py): an agent or team row is a
// preset whose stored grants are at `info.access_grants`; an LLM row merged with its DB row
// carries them at the top level; an arena row carries none.
const WILDCARD = { principal_type: 'user', principal_id: '*', permission: 'read' } as const;
const USER = { principal_type: 'user', principal_id: 'u1', permission: 'read' } as const;
const GROUP = { principal_type: 'group', principal_id: 'g1', permission: 'read' } as const;
const WILDCARD_WRITE = { principal_type: 'user', principal_id: '*', permission: 'write' } as const;

const agent = (grants: unknown, top: unknown = undefined) => ({
	id: 'helper',
	preset: true,
	access_grants: top,
	info: { meta: {}, access_grants: grants }
});
const team = (grants: unknown) => ({
	id: 'crew',
	preset: true,
	info: { meta: { team: { members: ['helper'] } }, access_grants: grants }
});
const llm = (grants: unknown) => ({ id: 'gpt', owned_by: 'openai', access_grants: grants });
const arena = { id: 'arena-model', arena: true, owned_by: 'arena', info: { meta: {} } };

describe('grantsOf', () => {
	it('reads an agent row from info, never from the top level', () => {
		expect(grantsOf(agent([USER], [WILDCARD]))).toEqual([USER]);
	});

	it('reads a team row from info', () => {
		expect(grantsOf(team([WILDCARD, GROUP]))).toEqual([WILDCARD, GROUP]);
	});

	it('reads an LLM row from the top level, never from info', () => {
		expect(grantsOf({ ...llm([GROUP]), info: { access_grants: [WILDCARD] } })).toEqual([GROUP]);
	});

	it('is empty for a missing or non-array value', () => {
		expect(grantsOf(arena)).toEqual([]);
		expect(grantsOf({ id: 'bare', preset: true })).toEqual([]);
		expect(grantsOf(agent('user:*:read'))).toEqual([]);
		expect(grantsOf(agent({ 0: WILDCARD }))).toEqual([]);
		expect(grantsOf(llm(null))).toEqual([]);
		expect(grantsOf(null)).toEqual([]);
		expect(grantsOf(undefined)).toEqual([]);
	});
});

describe('accessState', () => {
	it('is public with the wildcard read grant', () => {
		expect(accessState(agent([USER, WILDCARD]))).toBe('public');
		expect(accessState(team([WILDCARD]))).toBe('public');
		expect(accessState(llm([WILDCARD]))).toBe('public');
	});

	it('is shared with any other grant, the wildcard write grant among them', () => {
		expect(accessState(agent([USER]))).toBe('shared');
		expect(accessState(team([GROUP]))).toBe('shared');
		expect(accessState(llm([WILDCARD_WRITE]))).toBe('shared');
	});

	it('is private without grants', () => {
		expect(accessState(agent([]))).toBe('private');
		expect(accessState(llm(undefined))).toBe('private');
		expect(accessState(arena)).toBe('private');
	});

	it('ignores a wildcard written at the top level of an agent row', () => {
		expect(accessState(agent([], [WILDCARD]))).toBe('private');
	});
});

describe('accessClass', () => {
	// The colours of the page's former modelAccessClass (admin/Settings/Models.svelte).
	it('keeps one colour per state', () => {
		expect(accessClass('public')).toBe('text-[#4f7a5a] dark:text-[#8db395]');
		expect(accessClass('shared')).toBe('text-[#4f6f93] dark:text-[#8ba6c6]');
		expect(accessClass('private')).toBe('text-gray-500 dark:text-gray-400');
	});
});

describe('bulkTargets', () => {
	// Hide all and disable all reach LLM and arena rows only (#1164).
	const gpt = llm([]);
	const helper = agent([]);
	const crew = team([]);
	const rows = [helper, gpt, crew, arena];

	it('drops agent and team rows and keeps the order', () => {
		expect(bulkTargets(rows, () => true)).toEqual([gpt, arena]);
	});

	it('keeps only the rows that pick selects', () => {
		expect(bulkTargets(rows, (row) => row.id !== 'gpt')).toEqual([arena]);
		expect(bulkTargets(rows, () => false)).toEqual([]);
	});
});
