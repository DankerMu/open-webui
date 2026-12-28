import { describe, expect, it } from 'vitest';
import { defaultSkillIds } from './default-skill-ids';

// Expected ids: openspec/changes/archive/2026-12-18-webui-agent-center/specs/webui-agent-center/spec.md
// (Requirement: Agent bindings follow the publish rule's reading) and tasks.md 43.1;
// the reading is distinct_ids in backend/open_webui/utils/agent_publish.py.
const SKILLS = [
	{ key: 'x', is_active: true, enabled: true },
	{ key: 'w', is_active: true, enabled: true },
	{ key: 'y', is_active: false, enabled: false },
	{ key: 'a', is_active: true, enabled: false }
];

describe('defaultSkillIds', () => {
	it.each([
		['a string', 'x'],
		['an object', { x: true }],
		['a number', 5],
		['true', true],
		['null', null],
		['undefined', undefined]
	])('names nothing for %s', (_label, value) => {
		expect(defaultSkillIds(value, SKILLS)).toEqual([]);
	});

	it('keeps the distinct non-empty strings of an array', () => {
		expect(defaultSkillIds(['x', '', 3, null, 'x'], SKILLS)).toEqual(['x']);
	});

	it('keeps the first-seen order', () => {
		expect(defaultSkillIds(['w', 'x', 'w'], SKILLS)).toEqual(['w', 'x']);
	});

	it('drops an inactive and an unknown Skill', () => {
		expect(defaultSkillIds(['y', 'x', 'z', 'a'], SKILLS)).toEqual(['x']);
	});

	it('names nothing before the Skills have loaded', () => {
		expect(defaultSkillIds(['x'], null)).toEqual([]);
	});
});
