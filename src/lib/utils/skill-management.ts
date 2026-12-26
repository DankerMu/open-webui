import type { SkillItem } from '$lib/apis/skill-center';
import { isPublished, mayPublish, setPublished, type AccessGrant } from './agent-publish';

type Viewer = { role?: string; permissions?: { workspace?: { skills?: unknown } } };

export function mayManageSkills(user: Viewer | null | undefined): boolean {
	return (
		user?.role === 'admin' ||
		(user?.role === 'user' && user.permissions?.workspace?.skills === true)
	);
}

// The native list and detail endpoints report ownership and write grants separately
// from the workspace permission. Admin management does not depend on the read bypass.
export function mayManageNativeSkill(
	user: Viewer | null | undefined,
	skill: { write_access?: boolean | null }
): boolean {
	return mayManageSkills(user) && (user?.role === 'admin' || skill.write_access === true);
}

export function mayManagePackage(user: Viewer | null | undefined, owned: boolean) {
	return mayManageSkills(user) && (user?.role === 'admin' || owned);
}

export function mayChangeSkillPublication(
	user: (Viewer & Parameters<typeof mayPublish>[0]) | null | undefined,
	item: Pick<SkillItem, 'kind' | 'write_access' | 'owned' | 'published'>
): boolean {
	if (!user || !item.write_access) return false;
	if (!(item.kind === 'uploaded' ? mayManagePackage(user, item.owned) : mayManageSkills(user)))
		return false;
	// Losing either sharing permission still allows a manager to withdraw.
	return item.published || mayPublish(user, 'skill');
}

type Intent =
	| { published?: boolean; access_grants?: never }
	| { access_grants: AccessGrant[]; published?: never };

export function sameSkillGrants(left: AccessGrant[], right: AccessGrant[]) {
	const key = ({ principal_type, principal_id, permission }: AccessGrant) =>
		JSON.stringify([principal_type, principal_id, permission]);
	const keys = new Set(left.map(key));
	return keys.size === right.length && right.every((grant) => keys.delete(key(grant)));
}

// Dialog rows may carry identifiers from a previous read. Only send grant fields.
export function skillGrantFields(grants: AccessGrant[]) {
	return grants.map(({ principal_type, principal_id, permission }) => ({
		principal_type,
		principal_id,
		permission
	}));
}

// Only explicit administrator changes beyond the public switch can replace all grants.
// The ordinary and publication paths must not replay a snapshot from the editor.
export function skillSaveIntent(
	stored: AccessGrant[],
	draft: AccessGrant[],
	admin: boolean,
	unconfirmed = false
): Intent {
	const published = isPublished(draft);
	const changed = published !== isPublished(stored);
	if (sameSkillGrants(changed ? setPublished(stored, published) : stored, draft)) {
		// An earlier request may have committed even if its reply was lost. In that
		// case a return to the original switch position is also an explicit choice.
		return changed || unconfirmed ? { published } : {};
	}
	if (!admin) throw new Error('Invalid skill grant replacement');
	return { access_grants: skillGrantFields(draft) };
}

export function confirmedSkillGrants(response: unknown, id: string, intent: Intent): AccessGrant[] {
	if (
		!response ||
		typeof response !== 'object' ||
		!('id' in response) ||
		response.id !== id ||
		!('access_grants' in response) ||
		!Array.isArray(response.access_grants)
	) {
		throw new Error('Invalid skill receipt');
	}
	const grants = response.access_grants;
	if (
		!grants.every(
			(g) =>
				g &&
				['user', 'group', 'anyone'].includes(g.principal_type) &&
				typeof g.principal_id === 'string' &&
				g.principal_id &&
				['read', 'write'].includes(g.permission)
		) ||
		(intent.published !== undefined && isPublished(grants) !== intent.published) ||
		(intent.published === false &&
			grants.some((g) => g.principal_type === 'user' && g.principal_id === '*')) ||
		(intent.access_grants && !sameSkillGrants(intent.access_grants, grants))
	) {
		throw new Error('Invalid skill access confirmation');
	}
	return grants;
}
