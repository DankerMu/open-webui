import { describe, expect, it } from 'vitest';
import { modelKind } from './agent-kind';

// Expected kinds: openspec/changes/webui-agent-platform-foundation/specs/webui-selector-kinds/spec.md
// (Requirement: Every selector entry has exactly one kind) and the nine cases of tasks.md 2.1.
describe('modelKind', () => {
	it('classifies a custom model without team data as an agent', () => {
		expect(modelKind({ id: 'helper', preset: true, info: { meta: { description: 'x' } } })).toBe(
			'agent'
		);
	});

	it('classifies a custom model with one member as a team', () => {
		expect(
			modelKind({ id: 'crew', preset: true, info: { meta: { team: { members: ['helper'] } } } })
		).toBe('team');
	});

	it('does not make a team from a team value that is not an object', () => {
		expect(modelKind({ preset: true, info: { meta: { team: 'helper' } } })).toBe('agent');
	});

	it('does not make a team from team data without members', () => {
		expect(modelKind({ preset: true, info: { meta: { team: {} } } })).toBe('agent');
	});

	it('does not make a team from an empty members array', () => {
		expect(modelKind({ preset: true, info: { meta: { team: { members: [] } } } })).toBe('agent');
	});

	it('does not make a team from members given as a non-empty string', () => {
		expect(modelKind({ preset: true, info: { meta: { team: { members: 'helper' } } } })).toBe(
			'agent'
		);
	});

	it('classifies a base model as an LLM even when it carries members', () => {
		expect(modelKind({ id: 'gpt', info: { meta: { team: { members: ['helper'] } } } })).toBe('llm');
	});

	it('ignores team members beside info instead of under info.meta', () => {
		expect(modelKind({ preset: true, team: { members: ['helper'] }, info: { meta: {} } })).toBe(
			'agent'
		);
	});

	it('classifies a custom model without info as an agent', () => {
		expect(modelKind({ id: 'bare', preset: true })).toBe('agent');
	});
});
