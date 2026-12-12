// The client side of the publish rules (openspec/changes/webui-agent-center, task 20.1). The
// public test repeats the local copies in workspace/common/AccessControl.svelte and the admin model
// settings, which this change may not edit: known debt.

/** The three fields of a grant this module reads; other fields of a row are kept untouched. */
export type AccessGrant = {
	principal_type: 'user' | 'group' | 'anyone';
	principal_id: string;
	permission: 'read' | 'write';
};

type Caller = { role: string; permissions?: { sharing?: Record<string, boolean> } } | undefined;

// Per kind: the permission to share at all, then the one to share with every user.
const SHARING = {
	model: ['models', 'public_models'],
	knowledge: ['knowledge', 'public_knowledge'],
	skill: ['skills', 'public_skills']
} as const;

const isWildcard = (grant: AccessGrant) =>
	grant.principal_id === '*' &&
	(grant.principal_type === 'user' || grant.principal_type === 'anyone');

/** The backend's test (models/access_grants.py): some grant is `user:*:read`. */
export const isPublished = (grants: AccessGrant[]) =>
	grants.some(
		(grant) =>
			grant.principal_type === 'user' && grant.principal_id === '*' && grant.permission === 'read'
	);

/** A new array. Off drops every user and anyone wildcard, read and write, as the dialog's Private. */
export function setPublished(grants: AccessGrant[], on: boolean): AccessGrant[] {
	if (!on) return grants.filter((grant) => !isWildcard(grant));
	if (isPublished(grants)) return [...grants];
	return [...grants, { principal_type: 'user', principal_id: '*', permission: 'read' }];
}

/** The rule under which the access dialog offers Public; stricter than the server. */
export const mayPublish = (user: Caller, kind: keyof typeof SHARING) =>
	user?.role === 'admin' ||
	SHARING[kind].every((name) => user?.permissions?.sharing?.[name] === true);

/** The server's rule: without it, the grant filter removes the wildcard grant at save. */
export const keepsPublished = (user: Caller, kind: keyof typeof SHARING) =>
	user?.role === 'admin' || user?.permissions?.sharing?.[SHARING[kind][1]] === true;

/** One dependency that blocks a publish: an entry of the 400 refusal `agent_publish_blocked`. */
export type MissingEntry = {
	agent_id: string;
	kind: 'llm' | 'agent' | 'skill' | 'uploaded_skill' | 'knowledge';
	id: string;
	reason: 'unpublished' | 'not_found' | 'self';
	owned: boolean;
	name?: string;
};

const isObject = (value: unknown): value is Record<string, unknown> =>
	typeof value === 'object' && value !== null;

// The refusal of either client shape: `createNewModel` throws `detail`, `updateModelById` the
// body `{ detail }`.
const refusalOf = (error: unknown): Record<string, unknown> =>
	isObject(error) ? (isObject(error.detail) ? error.detail : error) : {};

/** The entries of a publish refusal. Null for any other error, the 409 among them. */
export function missingOf(error: unknown): MissingEntry[] | null {
	const refusal = refusalOf(error);
	return refusal.code === 'agent_publish_blocked' && Array.isArray(refusal.missing)
		? (refusal.missing as MissingEntry[])
		: null;
}

/** A published team that lists the agent: an entry of the 409 refusal `agent_has_dependents`. */
export type Dependent = { id: string; name: string };

/** The teams of a dependents refusal. Null for any other error and for an empty list. */
export function dependentsOf(error: unknown): Dependent[] | null {
	const refusal = refusalOf(error);
	return refusal.code === 'agent_has_dependents' &&
		Array.isArray(refusal.dependents) &&
		refusal.dependents.length > 0
		? (refusal.dependents as Dependent[])
		: null;
}
