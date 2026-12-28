import { WEBUI_API_BASE_URL } from '$lib/constants';
import { publishSkill } from '$lib/apis/ocu/skills';
import { updateSkillAccessGrants } from '$lib/apis/skills';
import { confirmedSkillGrants } from '$lib/utils/skill-management';

export type SkillView = 'all' | 'mine';
export const SKILLS_PER_PAGE = 30;

type Metadata = {
	key: string;
	name: string;
	display_name: string | null;
	description: string | null;
	owner: { id: string; name: string } | null;
	owned: boolean;
	added: boolean;
	published: boolean;
	default_enabled: boolean;
	enabled: boolean;
	write_access: boolean;
	updated_at: number;
};

export type SkillItem = Metadata &
	({ kind: 'native'; is_active: boolean } | { kind: 'uploaded'; disabled: boolean });

type SkillPage = { items: SkillItem[]; total: number };
type SkillFilters = {
	view?: SkillView;
	page?: number;
	query?: string;
	kind?: SkillItem['kind'];
	usable?: boolean;
	signal?: AbortSignal;
};

function validItem(item: SkillItem) {
	if (!item || typeof item.key !== 'string' || !item.key || typeof item.name !== 'string')
		return false;
	if (
		item.owner !== null &&
		(typeof item.owner?.id !== 'string' || typeof item.owner?.name !== 'string')
	)
		return false;
	if (
		![item.display_name, item.description].every(
			(value) => value === null || typeof value === 'string'
		)
	)
		return false;
	const state = [
		item.owned,
		item.added,
		item.published,
		item.default_enabled,
		item.enabled,
		item.write_access
	];
	if (!Number.isSafeInteger(item.updated_at) || !state.every((flag) => typeof flag === 'boolean'))
		return false;
	return item.kind === 'native'
		? typeof item.is_active === 'boolean'
		: item.kind === 'uploaded' && typeof item.disabled === 'boolean';
}

export async function setSkillPublication(
	token: string,
	{ kind, key }: Pick<SkillItem, 'kind' | 'key'>,
	published: boolean
): Promise<void> {
	if (kind === 'uploaded') return publishSkill(token, key, published);
	const stored = await updateSkillAccessGrants(token, key, published);
	confirmedSkillGrants(stored, key, { published });
}

export async function setSkillAddition(
	token: string,
	{ kind, key }: Pick<SkillItem, 'kind' | 'key'>,
	added: boolean
): Promise<SkillItem> {
	const response = await fetch(
		`${WEBUI_API_BASE_URL}/skill-center/${kind}/${encodeURIComponent(key)}/install`,
		{
			method: 'PUT',
			headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
			body: JSON.stringify({ added })
		}
	);
	if (!response.ok) throw new Error(`HTTP ${response.status}`);
	const item: SkillItem = await response.json();
	if (!validItem(item) || item.kind !== kind || item.key !== key || item.added !== added)
		throw new Error('Invalid skill addition response');
	return item;
}

export async function getSkillCenter(
	token: string,
	{ view = 'all', page = 1, query = '', kind, usable, signal }: SkillFilters = {}
): Promise<SkillPage> {
	const params = new URLSearchParams({ view, page: String(page) });
	if (query) params.set('query', query);
	if (kind) params.set('kind', kind);
	if (usable !== undefined) params.set('usable', String(usable));
	const response = await fetch(`${WEBUI_API_BASE_URL}/skill-center/?${params}`, {
		method: 'GET',
		signal,
		headers: { Authorization: `Bearer ${token}` }
	});
	if (!response.ok) throw new Error(`HTTP ${response.status}`);
	const result: SkillPage = await response.json();
	if (
		!Array.isArray(result?.items) ||
		!Number.isSafeInteger(result.total) ||
		result.items.length > Math.min(result.total, SKILLS_PER_PAGE) ||
		!result.items.every(validItem) ||
		new Set(result.items.map((item) => `${item.kind}:${item.key}`)).size !== result.items.length
	) {
		throw new Error('Invalid skill center response');
	}
	return result;
}

function usableNative(item: SkillItem) {
	return (
		item.kind === 'native' && item.enabled && item.is_active && (item.default_enabled || item.added)
	);
}

// Publish a list only once every page has arrived with the same scope and total.
async function readSkillPages<K extends SkillItem['kind']>(
	token: string,
	kind: K,
	filters: Pick<SkillFilters, 'usable' | 'query' | 'signal'>
) {
	type Row = Extract<SkillItem, { kind: K }>;
	const matches = (item: SkillItem): item is Row => item.kind === kind;
	const rows = new Map<string, Row>();
	const subject = kind === 'uploaded' ? 'package' : 'native skill';
	let total: number | undefined;
	for (let page = 1; ; page++) {
		const result = await getSkillCenter(token, { kind, page, ...filters });
		filters.signal?.throwIfAborted();
		total ??= result.total;
		if (
			result.total !== total ||
			result.items.length !== Math.min(SKILLS_PER_PAGE, total - rows.size)
		)
			throw new Error(`Incomplete ${subject} listing`);
		for (const item of result.items) {
			if (!matches(item) || rows.has(item.key)) throw new Error(`Invalid ${subject} listing`);
			if (filters.usable && !usableNative(item))
				throw new Error('Invalid usable native skill listing');
			rows.set(item.key, item);
		}
		if (rows.size === total) return Array.from(rows.values());
	}
}

// A binding uses the author's read access. Personal addition and activation
// constrain chat suggestions, never what an agent may keep in its metadata.
export const getReadableNativeSkills = (token: string, signal?: AbortSignal) =>
	readSkillPages(token, 'native', { signal });

export const getReadablePackages = (token: string, signal?: AbortSignal) =>
	readSkillPages(token, 'uploaded', { signal });

export const getUsableNativeSkills = (token: string, query = '', signal?: AbortSignal) =>
	readSkillPages(token, 'native', { usable: true, query, signal });

// Both suggestion triggers hand the editor the same native mention payload.
export async function getNativeSkillMentions(token: string, query: string) {
	const rows = await getUsableNativeSkills(token, query.trim());
	return rows.map(({ key, name, description }) => ({ id: key, name, description }));
}
