import { describe, expect, it } from 'vitest';
import {
	dependentsOf,
	isPublished,
	keepsPublished,
	mayPublish,
	missingOf,
	setPublished
} from './agent-publish';
import type { AccessGrant, MissingEntry } from './agent-publish';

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

describe('mayPublish for knowledge bases and Skills', () => {
	const sharing = (permissions: Record<string, boolean>) => ({
		role: 'user',
		permissions: { sharing: permissions }
	});
	it.each([
		['knowledge', 'both permissions', true, sharing({ knowledge: true, public_knowledge: true })],
		['knowledge', 'sharing.knowledge alone', false, sharing({ knowledge: true })],
		['knowledge', 'sharing.public_knowledge alone', false, sharing({ public_knowledge: true })],
		['knowledge', 'an administrator', true, { role: 'admin', permissions: {} }],
		['skill', 'both permissions', true, sharing({ skills: true, public_skills: true })],
		['skill', 'sharing.skills alone', false, sharing({ skills: true })],
		['skill', 'sharing.public_skills alone', false, sharing({ public_skills: true })],
		['skill', 'an administrator', true, { role: 'admin', permissions: {} }]
	] as const)('%s, %s: %s', (kind, _case, may, user) => {
		expect(mayPublish(user, kind)).toBe(may);
	});
});

describe('missingOf', () => {
	const missing: MissingEntry[] = [
		{ agent_id: 'a1', kind: 'llm', id: 'gpt', reason: 'unpublished', owned: false },
		{ agent_id: 'a1', kind: 'knowledge', id: 'k1', reason: 'not_found', owned: true, name: 'K' }
	];
	const refusal = { code: 'agent_publish_blocked', message: 'blocked', missing };
	const dependents = {
		code: 'agent_has_dependents',
		message: 'teams',
		dependents: [{ id: 't1', name: 'Team' }]
	};

	it.each([
		['the body (updateModelById)', { detail: refusal }],
		['the detail (createNewModel)', refusal]
	])('%s gives the entries', (_case, error) => {
		expect(missingOf(error)).toBe(missing);
	});

	it.each([
		['a string', 'agent_publish_blocked'],
		['a string detail', { detail: 'text' }],
		['the 409 body', { detail: dependents }],
		['the 409 detail', dependents],
		['the code without missing', { detail: { code: 'agent_publish_blocked', message: 'x' } }],
		['another code with an array missing', { detail: { code: 'other', missing } }],
		['a missing that is not an array', { code: 'agent_publish_blocked', missing: {} }],
		['a TypeError', new TypeError('Failed to fetch')],
		['null', null],
		['undefined', undefined]
	])('%s gives null', (_case, error) => {
		expect(missingOf(error)).toBeNull();
	});
});

describe('dependentsOf', () => {
	const dependents = [
		{ id: 't1', name: 'Team' },
		{ id: 't2', name: 'Other team' }
	];
	const conflict = { code: 'agent_has_dependents', message: 'teams', dependents };
	const blocked = {
		code: 'agent_publish_blocked',
		message: 'blocked',
		missing: [{ agent_id: 'a1', kind: 'llm', id: 'gpt', reason: 'unpublished', owned: false }]
	};

	it.each([
		['the body (updateModelById)', { detail: conflict }],
		['the detail', conflict]
	])('%s gives the teams', (_case, error) => {
		expect(dependentsOf(error)).toBe(dependents);
	});

	it.each([
		['another code with an array dependents', { detail: { code: 'other', dependents } }],
		['dependents that is not an array', { code: 'agent_has_dependents', dependents: {} }],
		['an empty dependents', { detail: { ...conflict, dependents: [] } }],
		['the code without dependents', { detail: { code: 'agent_has_dependents', message: 'x' } }],
		['a string', 'agent_has_dependents'],
		['a string detail', { detail: 'text' }],
		['the publish refusal body', { detail: blocked }],
		['the publish refusal detail', blocked],
		['a TypeError', new TypeError('Failed to fetch')],
		['null', null],
		['undefined', undefined]
	])('%s gives null', (_case, error) => {
		expect(dependentsOf(error)).toBeNull();
	});
});
