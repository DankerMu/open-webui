<script lang="ts">
	import Checkbox from '$lib/components/common/Checkbox.svelte';
	import Tooltip from '$lib/components/common/Tooltip.svelte';
	import TypeaheadSelector from './TypeaheadSelector.svelte';
	import { getContext, onMount } from 'svelte';
	import type { Writable } from 'svelte/store';
	import type { i18n as I18n } from 'i18next';
	import {
		getReadableNativeSkills,
		getReadablePackages,
		type SkillItem
	} from '$lib/apis/skill-center';
	import { user } from '$lib/stores';

	type Skill = {
		id: string;
		name?: string;
		description?: string;
		is_active?: boolean;
	};

	export let agent = false;
	export let current: () => boolean;
	export let packages = false;
	export let skills: Skill[] = [];
	export let selectedSkillIds: string[] = [];

	const i18n = getContext<Writable<I18n>>('i18n');
	let request: AbortController | undefined;
	let readable: SkillItem[] | null = null;
	let failed = false;
	let retired = false;

	function verify() {
		if (!retired && current()) return true;
		request?.abort();
		readable = null;
		retired = true;
		return false;
	}

	// A refreshed profile can change read access within the same login.
	// Keep saved keys independent of any partial, failed or superseded read.
	async function load() {
		if (!verify()) return;
		request?.abort();
		request = new AbortController();
		const { signal } = request;
		readable = null;
		failed = false;
		try {
			const read = packages ? getReadablePackages : getReadableNativeSkills;
			const rows = await read(localStorage.token, signal);
			if (!signal.aborted && verify()) readable = rows;
		} catch {
			if (!signal.aborted && verify()) failed = true;
		}
	}

	onMount(() => {
		if (!agent) return;
		const unsubscribe = user.subscribe(load);
		return () => {
			unsubscribe();
			request?.abort();
		};
	});

	function label(item: SkillItem, locale: I18n) {
		if (item.kind === 'uploaded') {
			// A personal disable survives removal. Both conditions may apply.
			const parts = [];
			if (item.enabled) parts.push(locale.t('Available'));
			if (!item.default_enabled && !item.added) parts.push(locale.t('Not added'));
			if (item.disabled) parts.push(locale.t('Turned off for me'));
			if (item.display_name) parts.push(item.display_name);
			return [...parts, item.key].join(' · ');
		}
		const name = item.name || item.key;
		return item.is_active ? name : locale.t('Inactive (cannot run)') + ' · ' + name;
	}

	$: options = agent
		? (readable ?? []).map((item) => ({
				id: item.key,
				name: label(item, $i18n),
				description: item.description ?? undefined
			}))
		: skills.filter((skill) => skill.is_active !== false);
	$: byId = new Map(options.map((item) => [item.id, item]));
	$: selectedSkills = agent
		? selectedSkillIds.map(
				(id): Skill =>
					byId.get(id) ?? {
						id,
						name: readable ? $i18n.t('Unavailable') + ' · ' + id : id
					}
			)
		: options.filter((skill) => selectedSkillIds.includes(skill.id));

	function change(ids: string[]) {
		if (verify()) selectedSkillIds = ids;
	}

	function toggle(skill: Skill) {
		if (byId.get(skill.id) !== skill) return;
		change(
			selectedSkillIds.includes(skill.id)
				? selectedSkillIds.filter((id) => id !== skill.id)
				: [...selectedSkillIds, skill.id]
		);
	}
</script>

<svelte:window on:storage={verify} on:focus={verify} on:pageshow={verify} />

<div>
	<div class="flex w-full items-center gap-2 mb-1">
		<div class=" self-center text-xs text-gray-500">
			{packages ? $i18n.t('Script package') : $i18n.t('Skills')}
		</div>

		{#if !retired && agent && !readable}
			{#if failed}
				<span class="text-xs text-red-600 dark:text-red-400" role="alert"
					>{packages
						? $i18n.t('Could not load packages.')
						: $i18n.t('Could not load skills.')}</span
				>
				<button type="button" class="focus-ring text-xs underline" on:click={load}
					>{$i18n.t('Retry')}</button
				>
			{:else}
				<span class="text-xs text-gray-500">{$i18n.t('Loading...')}</span>
			{/if}
		{:else if options.length > 0}
			<TypeaheadSelector
				id={packages ? 'model-packages-selector' : 'model-skills-selector'}
				wrapNames={packages}
				items={options}
				selectAllLabel={agent ? $i18n.t('Select All') : undefined}
				selectedIds={selectedSkillIds}
				placeholder={packages ? $i18n.t('Search packages') : $i18n.t('Search skills')}
				triggerLabel={packages ? $i18n.t('Select package') : $i18n.t('Select Skill')}
				emptyLabel={packages ? $i18n.t('No packages found') : $i18n.t('No skills found')}
				variant="dropdown"
				on:select={(e) => toggle(e.detail)}
				on:enableall={(e) => {
					const ids = e.detail.filter((item) => byId.get(item.id) === item).map((item) => item.id);
					change([...new Set([...selectedSkillIds, ...ids])]);
				}}
			/>
		{:else if agent && !retired}
			<span class="text-xs text-gray-500"
				>{packages ? $i18n.t('No packages found') : $i18n.t('No skills found')}</span
			>
		{/if}
	</div>

	<div class="flex flex-col mb-1">
		{#if !retired && selectedSkills.length > 0}
			<div class=" flex items-center flex-wrap mt-1">
				{#each selectedSkills as skill (skill.id)}
					<div class=" flex items-center gap-2 mr-3">
						<div class="self-center flex items-center">
							<Checkbox
								ariaLabel={skill.name}
								state="checked"
								on:change={(e) => {
									if (e.detail === 'unchecked') {
										change(selectedSkillIds.filter((id) => id !== skill.id));
									}
								}}
							/>
						</div>

						<Tooltip content={skill.description ?? skill.id}>
							<div class="break-all py-0.5 text-xs" class:capitalize={!agent}>
								{skill.name}
							</div>
						</Tooltip>
					</div>
				{/each}

				<button
					type="button"
					class="py-0.5 text-xs text-gray-500 hover:text-gray-700 dark:hover:text-gray-300"
					on:click={() => {
						change([]);
					}}
				>
					{agent ? $i18n.t('Clear') : $i18n.t('Disable all')}
				</button>
			</div>
		{/if}
	</div>

	<div class=" text-xs dark:text-gray-700">
		{packages
			? $i18n.t('Binding a package does not add it or turn it on.')
			: agent
				? $i18n.t('You can bind readable skills without adding them first.')
				: $i18n.t('To select skills here, add them to the "Skills" workspace first.')}
	</div>
</div>
