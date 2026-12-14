type SkillEntry = { id: string; is_active?: boolean };

/**
 * The Skills an agent's `meta.skillIds` preselects, read as the publish rule reads it
 * (`distinct_ids` in `backend/open_webui/utils/agent_publish.py`): a value that is not an array
 * names nothing, and only its distinct non-empty strings count, in first-seen order. Of those,
 * only the ids of active entries of `skills` are kept.
 */
export function defaultSkillIds(value: unknown, skills: SkillEntry[] | null): string[] {
	if (!Array.isArray(value)) return [];
	const named = new Set(value.filter((id): id is string => typeof id === 'string' && id !== ''));
	return [...named].filter((id) => (skills ?? []).some((s) => s.id === id && s.is_active));
}
