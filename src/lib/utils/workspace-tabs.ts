import type { WorkspaceSection } from '$lib/stores';
import { mayManageSkills } from './skill-management';

type WorkspaceTab = { id: WorkspaceSection; href: string };
type Viewer = {
	role?: string;
	permissions?: { workspace?: Partial<Record<WorkspaceSection, unknown>> };
};
type Features = { features?: { enable_plugins?: boolean } };

/**
 * The Workspace tabs in display order. Each id is the tab's URL segment, which also keys the
 * count store and the active marker; the agents tab keeps the `models` segment and address.
 */
export const WORKSPACE_TABS: readonly WorkspaceTab[] = [
	{ id: 'models', href: '/workspace/models' },
	{ id: 'skills', href: '/workspace/skills' },
	{ id: 'knowledge', href: '/workspace/knowledge' },
	{ id: 'prompts', href: '/workspace/prompts' },
	{ id: 'tools', href: '/workspace/tools' }
];

export function canEnterWorkspace(user: Viewer | null | undefined): boolean {
	return user?.role === 'admin' || user?.role === 'user';
}

/** Every verified employee can browse skills. The other tabs retain their existing gates. */
export function visibleWorkspaceTabs(
	user: Viewer | null | undefined,
	config: Features | null | undefined
): WorkspaceTab[] {
	if (!canEnterWorkspace(user)) return [];
	const admin = user?.role === 'admin';
	return WORKSPACE_TABS.filter(
		({ id }) =>
			(id !== 'tools' || Boolean(config?.features?.enable_plugins)) &&
			(id === 'skills' || admin || Boolean(user?.permissions?.workspace?.[id]))
	);
}

/** Use SvelteKit's matched route, so a query, trailing slash or dynamic id cannot change the guard. */
export function canOpenWorkspaceRoute(
	user: Viewer | null | undefined,
	config: Features | null | undefined,
	routeId: string | null
): boolean {
	if (!canEnterWorkspace(user)) return false;
	// Keep the existing admin deep-link policy and the separate functions redirect.
	if (user?.role === 'admin') return true;
	const [section, child] = routeId?.split('/workspace/')[1]?.split('/') ?? [];
	if (!section || section === 'functions') return true;
	if (section === 'skills' && child) return mayManageSkills(user);
	return visibleWorkspaceTabs(user, config).some((tab) => tab.id === section);
}

/** Where `/workspace` sends `user`: the first tab the user may view, or `/` when there is none. */
export function workspaceLanding(
	user: Viewer | null | undefined,
	config: Features | null | undefined
): string {
	return visibleWorkspaceTabs(user, config)[0]?.href ?? '/';
}
