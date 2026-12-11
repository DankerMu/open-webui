import { describe, expect, it } from 'vitest';
import { isPublished, keepsPublished, mayPublish, setPublished } from './agent-publish';
import type { AccessGrant } from './agent-publish';

const grant = (
	principal_type: AccessGrant['principal_type'],
	principal_id: string,
	permission: AccessGrant['permission'] = 'read'
) => ({
	principal_type,
	principal_id,
	permission
});
const userRead = grant('user', '*');
const userWrite = grant('user', '*', 'write');
const anyoneRead = grant('anyone', '*');
const anyoneWrite = grant('anyone', '*', 'write');
const group = { ...grant('group', 'g1'), id: 'row-1', created_at: 1 };
const named = grant('user', 'u1', 'write');
const member = (models: boolean, public_models: boolean) => ({
	role: 'user',
	permissions: { sharing: { models, public_models } }
});

describe('isPublished', () => {
	it.each([
		['user:*:read', true, [userRead]],
		['user:*:read among others', true, [group, userWrite, userRead]],
		['user:*:write alone', false, [userWrite]],
		['anyone:*:read', false, [anyoneRead]],
		['a group grant', false, [group]],
		['named grants', false, [named, grant('user', 'u2')]],
		['no grant', false, []]
	])('%s gives %s', (_case, expected, grants) => {
		expect(isPublished(grants)).toBe(expected);
	});
});

describe('setPublished', () => {
	it('on appends user:*:read and keeps every other grant, without touching its input', () => {
		const grants = [group, userWrite, anyoneRead, named];
		const result = setPublished(grants, true);
		expect(result).toEqual([group, userWrite, anyoneRead, named, userRead]);
		expect(result).not.toBe(grants);
		expect(grants).toEqual([group, userWrite, anyoneRead, named]);
	});

	it('on leaves the content of published grants unchanged', () => {
		const grants = [userRead, group];
		const result = setPublished(grants, true);
		expect(result).toEqual([userRead, group]);
		expect(result).not.toBe(grants);
	});

	it('off drops every user and anyone wildcard and keeps named and group grants in order', () => {
		const grants = [userRead, group, anyoneWrite, userWrite, named, anyoneRead];
		const result = setPublished(grants, false);
		expect(result).toEqual([group, named]);
		expect(grants).toHaveLength(6);
	});
});

describe('mayPublish and keepsPublished', () => {
	it.each([
		['an administrator without the permissions', true, true, { role: 'admin', permissions: {} }],
		['a member with both permissions', true, true, member(true, true)],
		['a member with sharing.models alone', false, false, member(true, false)],
		['a member with sharing.public_models alone', false, true, member(false, true)],
		['a member with neither', false, false, member(false, false)],
		['a member without permissions', false, false, { role: 'user' }],
		['an undefined user', false, false, undefined]
	])('%s: may publish %s, keeps published %s', (_case, may, keeps, user) => {
		expect(mayPublish(user, 'model')).toBe(may);
		expect(keepsPublished(user, 'model')).toBe(keeps);
	});
});
