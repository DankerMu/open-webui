import type { WorkspaceSection } from '$lib/stores';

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

/**
 * The tabs `user` may view, in display order: an administrator sees every tab and another user
 * those whose `workspace.*` permission is on; the tools tab additionally needs plugins enabled.
 */
export function visibleWorkspaceTabs(
	user: Viewer | null | undefined,
	config: Features | null | undefined
): WorkspaceTab[] {
	const admin = user?.role === 'admin';
	return WORKSPACE_TABS.filter(
		({ id }) =>
			(id !== 'tools' || Boolean(config?.features?.enable_plugins)) &&
			(admin || Boolean(user?.permissions?.workspace?.[id]))
	);
}

/** Where `/workspace` sends `user`: the first tab the user may view, or `/` when there is none. */
export function workspaceLanding(
	user: Viewer | null | undefined,
	config: Features | null | undefined
): string {
	return visibleWorkspaceTabs(user, config)[0]?.href ?? '/';
}
