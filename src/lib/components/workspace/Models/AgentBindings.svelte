<script lang="ts">
	import { config, tools, functions, skills as cache } from '$lib/stores';
	import { workspaceFilesEnabled } from '$lib/apis/ocu';

	import Knowledge from '$lib/components/workspace/Models/Knowledge.svelte';
	import ToolsSelector from '$lib/components/workspace/Models/ToolsSelector.svelte';
	import SkillsSelector from '$lib/components/workspace/Models/SkillsSelector.svelte';
	import FiltersSelector from '$lib/components/workspace/Models/FiltersSelector.svelte';
	import ActionsSelector from '$lib/components/workspace/Models/ActionsSelector.svelte';
	import DefaultFiltersSelector from './DefaultFiltersSelector.svelte';

	export let knowledge: Array<Record<string, unknown>>;
	export let toolIds: string[];
	export let skillIds: string[];
	export let ocuSkills: string[] = [];
	export let filterIds: string[];
	export let defaultFilterIds: string[];
	export let actionIds: string[];
	export let skills: Array<{
		id: string;
		name?: string;
		description?: string;
		is_active?: boolean;
	}>;
	export let agent = false;

	// Both pickers belong to the form's login, even if the package picker mounts later.
	const current = agent ? cache.bindViewer() : () => true;
</script>

<div class="my-3">
	<Knowledge bind:selectedItems={knowledge} />
</div>

<div class="my-3">
	<ToolsSelector bind:selectedToolIds={toolIds} tools={$tools ?? []} />
</div>

<div class="my-3">
	<SkillsSelector bind:selectedSkillIds={skillIds} {skills} {agent} {current} />
</div>

{#if agent && workspaceFilesEnabled($config) && current()}
	<div class="my-3">
		<SkillsSelector bind:selectedSkillIds={ocuSkills} {agent} {current} packages />
	</div>
{/if}

{#if ($functions ?? []).filter((func) => func.type === 'filter').length > 0 || ($functions ?? []).filter((func) => func.type === 'action').length > 0}
	<hr class="my-3 border-gray-100/30 dark:border-gray-850/30" />

	{#if ($functions ?? []).filter((func) => func.type === 'filter').length > 0}
		<div class="my-3">
			<FiltersSelector
				bind:selectedFilterIds={filterIds}
				filters={($functions ?? []).filter((func) => func.type === 'filter')}
			/>
		</div>

		{@const toggleableFilters = $functions.filter(
			(func) =>
				func.type === 'filter' &&
				(filterIds.includes(func.id) || func?.is_global) &&
				func?.meta?.toggle
		)}

		{#if toggleableFilters.length > 0}
			<div class="my-3">
				<DefaultFiltersSelector
					bind:selectedFilterIds={defaultFilterIds}
					filters={toggleableFilters}
					{agent}
				/>
			</div>
		{/if}
	{/if}

	{#if ($functions ?? []).filter((func) => func.type === 'action').length > 0}
		<div class="my-3">
			<ActionsSelector
				bind:selectedActionIds={actionIds}
				actions={($functions ?? []).filter((func) => func.type === 'action')}
			/>
		</div>
	{/if}
{/if}
