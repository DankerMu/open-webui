// The access and bulk targets of a row of the administrator's model list
// (openspec/changes/archive/2026-12-18-webui-agent-center, groups 36 and 45): the page's label, colour and views, its
// menu and its bulk actions read them from here.
import { modelKind } from '$lib/utils/agent-kind';
import { isPublished, type AccessGrant } from '$lib/utils/agent-publish';

type AccessState = 'public' | 'shared' | 'private';

/**
 * The stored grants of a row: an agent or team row carries them at `info.access_grants` and is
 * never merged with a DB row (backend/open_webui/utils/models.py); an LLM row at the top level.
 */
export function grantsOf(model: unknown): AccessGrant[] {
	const row = (model ?? {}) as { access_grants?: unknown; info?: { access_grants?: unknown } };
	const grants = modelKind(model) === 'llm' ? row.access_grants : row.info?.access_grants;
	return Array.isArray(grants) ? grants : [];
}

export function accessState(model: unknown): AccessState {
	const grants = grantsOf(model);
	if (isPublished(grants)) return 'public';
	return grants.length > 0 ? 'shared' : 'private';
}

const ACCESS_CLASS: Record<AccessState, string> = {
	public: 'text-[#4f7a5a] dark:text-[#8db395]',
	shared: 'text-[#4f6f93] dark:text-[#8ba6c6]',
	private: 'text-gray-500 dark:text-gray-400'
};

export const accessClass = (state: AccessState) => ACCESS_CLASS[state];

/** The rows a bulk action reaches: LLM and arena rows that `pick` selects, never an agent (#1164). */
export const bulkTargets = <T>(rows: T[], pick: (row: T) => boolean) =>
	rows.filter((row) => modelKind(row) === 'llm' && pick(row));
