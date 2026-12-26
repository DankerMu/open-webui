import { describe, expect, it } from 'vitest';
import type { AccessGrant } from './agent-publish';
import {
	mayManageNativeSkill,
	skillSaveIntent,
	confirmedSkillGrants,
	mayChangeSkillPublication
} from './skill-management';

describe('publication on a skill card', () => {
	const user = {
		role: 'user',
		permissions: { workspace: { skills: true }, sharing: { skills: true, public_skills: true } }
	};
	const writer = { kind: 'native' as const, write_access: true, owned: false, published: false };
	const pack = { ...writer, kind: 'uploaded' as const, owned: true };

	it('requires management rights and distinguishes native collaborators from package readers', () => {
		expect(mayChangeSkillPublication(user, writer)).toBe(true);
		expect(mayChangeSkillPublication(user, pack)).toBe(true);
		expect(mayChangeSkillPublication(user, { ...pack, owned: false })).toBe(false);
		expect(mayChangeSkillPublication({ role: 'admin' }, { ...pack, owned: false })).toBe(true);
		for (const item of [writer, pack]) {
			expect(mayChangeSkillPublication(null, item)).toBe(false);
			expect(mayChangeSkillPublication(user, { ...item, write_access: false })).toBe(false);
			expect(mayChangeSkillPublication({ role: 'user' }, { ...item, published: true })).toBe(false);
		}
	});

	it.each(['skills', 'public_skills'])('without sharing.%s a manager can only withdraw', (key) => {
		const viewer = {
			...user,
			permissions: { ...user.permissions, sharing: { ...user.permissions.sharing, [key]: false } }
		};
		for (const item of [writer, pack]) {
			expect(mayChangeSkillPublication(viewer, item)).toBe(false);
			expect(mayChangeSkillPublication(viewer, { ...item, published: true })).toBe(true);
		}
	});
});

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

const group: AccessGrant = { principal_type: 'group', principal_id: 'g', permission: 'read' };
const open: AccessGrant = { principal_type: 'user', principal_id: '*', permission: 'read' };
const write: AccessGrant = { ...open, permission: 'write' };

describe('skill editor grant intent', () => {
	it('omits ordinary saves, including an unchanged admin dialog or a private create', () => {
		expect(skillSaveIntent([], [], false)).toEqual({});
		expect(skillSaveIntent([open, group], [group, open], true)).toEqual({});
		expect(skillSaveIntent([group], [{ ...group }], false)).toEqual({});
	});

	it('submits only a boolean for publication and withdrawal, even with named grants', () => {
		for (const admin of [true, false]) {
			expect(skillSaveIntent([group], [group, open], admin)).toEqual({ published: true });
			expect(skillSaveIntent([open, group, write], [group], admin)).toEqual({ published: false });
		}
	});

	it('permits an explicit directed replacement only for an administrator', () => {
		expect(skillSaveIntent([], [group, open], true)).toEqual({ access_grants: [group, open] });
		expect(skillSaveIntent([group], [], true)).toEqual({ access_grants: [] });
		expect(skillSaveIntent([open], [open, write], true)).toEqual({ access_grants: [open, write] });
		expect(() => skillSaveIntent([], [group], false)).toThrow(/Invalid skill/);
	});

	it('accepts the latest named grants on a boolean or ordinary save', () => {
		const stored = { id: 'a', access_grants: [group, open] };
		expect(confirmedSkillGrants(stored, 'a', { published: true })).toEqual([group, open]);
		expect(confirmedSkillGrants(stored, 'a', {})).toEqual([group, open]);
		expect(
			confirmedSkillGrants({ id: 'a', access_grants: [group] }, 'a', { published: false })
		).toEqual([group]);
		expect(confirmedSkillGrants(stored, 'a', { access_grants: [open, group] })).toEqual([
			group,
			open
		]);
	});

	it('rejects the wrong identity, malformed grants, and unconfirmed changes', () => {
		const stored = { id: 'a', access_grants: [group] };
		for (const response of [
			null,
			{ id: 'a' },
			{ id: 'a', access_grants: [{}] },
			{ ...stored, id: 'b' }
		])
			expect(() => confirmedSkillGrants(response, 'a', {})).toThrow(/Invalid skill/);
		expect(() => confirmedSkillGrants(stored, 'a', { published: true })).toThrow(/Invalid skill/);
		expect(() => confirmedSkillGrants(stored, 'a', { access_grants: [] })).toThrow(/Invalid skill/);
		expect(() =>
			confirmedSkillGrants({ id: 'a', access_grants: [open] }, 'a', { published: false })
		).toThrow(/Invalid skill/);
		expect(() =>
			confirmedSkillGrants({ id: 'a', access_grants: [write] }, 'a', { published: false })
		).toThrow(/Invalid skill/);
	});
});

describe('unconfirmed publication changes', () => {
	it.each([true, false])('sends an explicit return to %s without replaying grants', (published) => {
		const grants = published ? [open, group] : [group];
		expect(skillSaveIntent(grants, grants, false, true)).toEqual({ published });
		expect(skillSaveIntent(grants, grants, true, true)).toEqual({ published });
	});
});
