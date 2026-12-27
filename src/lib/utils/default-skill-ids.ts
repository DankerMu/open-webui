type SkillEntry = { key: string; is_active: boolean; enabled: boolean };

/**
 * Manual IDs from agent defaults and drafts, read as the publish rule reads them
 * (`distinct_ids` in `backend/open_webui/utils/agent_publish.py`): a value that is not an array
 * names nothing, and only its distinct non-empty strings count, in first-seen order. Of those,
 * only active, personally enabled entries survive. This never edits the agent's stored bindings.
 */
export function defaultSkillIds(value: unknown, skills: SkillEntry[] | null): string[] {
	if (!Array.isArray(value)) return [];
	const named = new Set(value.filter((id): id is string => typeof id === 'string' && id !== ''));
	const usable = new Set(skills?.filter((s) => s.enabled && s.is_active).map((s) => s.key));
	return [...named].filter((id) => usable.has(id));
}
