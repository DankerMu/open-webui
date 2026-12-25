import { describe, expect, it } from 'vitest';
import { mayManageNativeSkill } from './skill-management';

describe('native skill management', () => {
	it('allows an administrator even when the read bypass is off', () => {
		expect(mayManageNativeSkill({ role: 'admin' }, { write_access: false })).toBe(true);
	});

	it('requires workspace permission as well as ownership or write access', () => {
		const member = { role: 'user', permissions: { workspace: { skills: true } } };
		expect(mayManageNativeSkill(member, { write_access: true })).toBe(true);
		expect(mayManageNativeSkill(member, { write_access: false })).toBe(false);
		expect(mayManageNativeSkill(member, {})).toBe(false);
		expect(mayManageNativeSkill({ role: 'user' }, { write_access: true })).toBe(false);
		expect(mayManageNativeSkill(undefined, { write_access: true })).toBe(false);
	});
});
