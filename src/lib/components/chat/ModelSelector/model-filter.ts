// Filter row of the model selector: the options it offers, whether an entry passes the
// active filter, and the state a chosen filter value leads to. One filter is active at a time.

import { modelKind } from '$lib/utils/agent-kind';

type Translate = (key: string) => string;

type FilterEntry = {
	model?: {
		preset?: boolean;
		tags?: { name: string }[];
		connection_type?: string;
		direct?: boolean;
		info?: { meta?: { hidden?: boolean; team?: unknown } };
	};
};

type ModelFilterState = {
	selectedTag: string;
	selectedConnectionType: string;
	selectedKind: string;
};

type ModelFilterOption = { value: string; label: string };

// Hidden entries are listed only where the caller includes them (the admin's base-model picker).
const isListed = (item: FilterEntry, includeHidden: boolean): boolean =>
	includeHidden || !(item.model?.info?.meta?.hidden ?? false);

// Lowercased, deduplicated and sorted tags of the entries the selector lists.
export const modelFilterTags = (items: FilterEntry[], includeHidden: boolean): string[] => {
	const tags = items
		.filter((item) => isListed(item, includeHidden))
		.flatMap((item) => item.model?.tags ?? [])
		.map((tag) => tag.name.toLowerCase());
	return Array.from(new Set(tags)).sort((a, b) => a.localeCompare(b));
};

// Kind options lead the chat selector's row; Team only when a non-hidden entry is a team.
// The selectionOnly picker (agent editor base model) offers none.
const kindOptions = (items: FilterEntry[], t: Translate): ModelFilterOption[] => [
	{ value: 'kind:llm', label: t('LLM') },
	{ value: 'kind:agent', label: t('Agent') },
	...(items.some((item) => isListed(item, false) && modelKind(item.model) === 'team')
		? [{ value: 'kind:team', label: t('Team') }]
		: [])
];

// Connection options are built from every entry, hidden ones included.
export const modelFilterOptions = (
	items: FilterEntry[],
	tags: string[],
	t: Translate,
	selectionOnly: boolean
): ModelFilterOption[] => [
	...(selectionOnly ? [] : kindOptions(items, t)),
	...(items.some((item) => item.model?.connection_type === 'local')
		? [{ value: 'connection:local', label: t('Local') }]
		: []),
	...(items.some((item) => item.model?.connection_type === 'external')
		? [{ value: 'connection:external', label: t('External') }]
		: []),
	...(items.some((item) => item.model?.direct)
		? [{ value: 'connection:direct', label: t('Direct') }]
		: []),
	...tags.map((tag) => ({ value: `tag:${tag}`, label: tag }))
];

const matchesConnection = (item: FilterEntry, connectionType: string): boolean => {
	if (connectionType === '') return true;
	if (connectionType === 'local' || connectionType === 'external') {
		return item.model?.connection_type === connectionType;
	}
	if (connectionType === 'direct') return Boolean(item.model?.direct);
	return false;
};

export const matchesModelFilter = (
	item: FilterEntry,
	state: ModelFilterState,
	includeHidden: boolean
): boolean =>
	isListed(item, includeHidden) &&
	(state.selectedKind === '' || modelKind(item.model) === state.selectedKind) &&
	(state.selectedTag === '' ||
		(item.model?.tags ?? [])
			.map((tag) => tag.name.toLowerCase())
			.includes(state.selectedTag.toLowerCase())) &&
	matchesConnection(item, state.selectedConnectionType);

export const modelFilterValue = (state: ModelFilterState): string => {
	if (state.selectedConnectionType) return `connection:${state.selectedConnectionType}`;
	if (state.selectedTag) return `tag:${state.selectedTag}`;
	if (state.selectedKind) return `kind:${state.selectedKind}`;
	return '';
};

// A value without a known prefix leaves the state as it is.
export const nextModelFilter = (state: ModelFilterState, filterValue: string): ModelFilterState => {
	const none = { selectedTag: '', selectedConnectionType: '', selectedKind: '' };
	if (!filterValue) return none;
	if (filterValue.startsWith('connection:')) {
		return { ...none, selectedConnectionType: filterValue.replace('connection:', '') };
	}
	if (filterValue.startsWith('tag:')) {
		return { ...none, selectedTag: filterValue.replace('tag:', '') };
	}
	if (filterValue.startsWith('kind:')) {
		return { ...none, selectedKind: filterValue.replace('kind:', '') };
	}
	return state;
};
