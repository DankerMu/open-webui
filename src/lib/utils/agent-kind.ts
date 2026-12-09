type ModelKind = 'llm' | 'agent' | 'team';

/** `value[key]` when `value` is an object, else undefined: model entries may hold any shape. */
const field = (value: unknown, key: string): unknown =>
	typeof value === 'object' && value !== null ? (value as Record<string, unknown>)[key] : undefined;

/**
 * The kind of a model-list entry: a preset (workspace custom model) is a team when
 * `info.meta.team.members` is a non-empty array and an agent otherwise; every other entry is an LLM.
 */
export function modelKind(model: unknown): ModelKind {
	if (field(model, 'preset') !== true) return 'llm';
	const members = field(field(field(field(model, 'info'), 'meta'), 'team'), 'members');
	return Array.isArray(members) && members.length > 0 ? 'team' : 'agent';
}
