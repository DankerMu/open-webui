// Filter row of the model selector: the options it offers, whether an entry passes the
// active filter, and the state a chosen filter value leads to. One filter is active at a time.

type Translate = (key: string) => string;

type FilterEntry = {
	model?: {
		tags?: { name: string }[];
		connection_type?: string;
		direct?: boolean;
		info?: { meta?: { hidden?: boolean } };
	};
};

type ModelFilterState = { selectedTag: string; selectedConnectionType: string };

type ModelFilterOption = { value: string; label: string };

// Lowercased, deduplicated and sorted tags of the entries the selector lists.
export const modelFilterTags = (items: FilterEntry[], includeHidden: boolean): string[] => {
	const tags = items
		.filter((item) => includeHidden || !(item.model?.info?.meta?.hidden ?? false))
		.flatMap((item) => item.model?.tags ?? [])
		.map((tag) => tag.name.toLowerCase());
	return Array.from(new Set(tags)).sort((a, b) => a.localeCompare(b));
};

// Connection options are built from every entry, hidden ones included.
export const modelFilterOptions = (
	items: FilterEntry[],
	tags: string[],
	t: Translate
): ModelFilterOption[] => [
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

export const matchesModelFilter = (item: FilterEntry, state: ModelFilterState): boolean =>
	(state.selectedTag === '' ||
		(item.model?.tags ?? [])
			.map((tag) => tag.name.toLowerCase())
			.includes(state.selectedTag.toLowerCase())) &&
	matchesConnection(item, state.selectedConnectionType);

export const modelFilterValue = (state: ModelFilterState): string => {
	if (state.selectedConnectionType) return `connection:${state.selectedConnectionType}`;
	if (state.selectedTag) return `tag:${state.selectedTag}`;
	return '';
};

// A value without a known prefix leaves the state as it is.
export const nextModelFilter = (state: ModelFilterState, filterValue: string): ModelFilterState => {
	if (!filterValue) return { selectedTag: '', selectedConnectionType: '' };
	if (filterValue.startsWith('connection:')) {
		return { selectedTag: '', selectedConnectionType: filterValue.replace('connection:', '') };
	}
	if (filterValue.startsWith('tag:')) {
		return { selectedTag: filterValue.replace('tag:', ''), selectedConnectionType: '' };
	}
	return state;
};
