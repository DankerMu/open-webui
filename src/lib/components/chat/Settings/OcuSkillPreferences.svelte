<script lang="ts">
	import { getContext, onMount } from 'svelte';
	import type { Writable } from 'svelte/store';
	import type { i18n as i18nType } from 'i18next';
	import { toast } from 'svelte-sonner';

	import { getPackagePreferences } from '$lib/apis/skill-center';
	import { workspaceFilesEnabled } from '$lib/apis/ocu';
	import { skills as cache, config, user } from '$lib/stores';
	import { canEnterWorkspace } from '$lib/utils/workspace-tabs';
	import SkillPreference from '$lib/components/workspace/Skills/SkillPreference.svelte';
	import UserSettingRow from './UserSettingRow.svelte';
	import UserSettingSection from './UserSettingSection.svelte';

	const i18n: Writable<i18nType> = getContext('i18n');

	const currentViewer = cache.bindViewer();
	const token = localStorage.token;
	let skills: Awaited<ReturnType<typeof getPackagePreferences>> = [];
	let loaded = false;
	let sequence = 0;

	function retireList() {
		sequence++;
		skills = [];
		loaded = false;
	}

	$: if (!canEnterWorkspace($user) || !workspaceFilesEnabled($config) || !currentViewer())
		retireList();

	async function loadSkills(id: number) {
		if (!currentViewer() || !canEnterWorkspace($user) || !workspaceFilesEnabled($config)) return;
		loaded = false;
		try {
			const rows = await getPackagePreferences(token);
			if (id !== sequence || !currentViewer()) return;
			skills = rows;
		} catch (error) {
			if (id !== sequence || !currentViewer()) return;
			skills = [];
			toast.error(error instanceof Error ? error.message : $i18n.t('Something went wrong :/'));
		}
		loaded = true;
	}

	onMount(() => {
		const stop = cache.writes.subscribe((pending) => {
			sequence++;
			if (!pending) loadSkills(sequence);
		});
		return () => {
			sequence++;
			stop();
		};
	});
</script>

<svelte:window on:storage={() => !currentViewer() && retireList()} />

<div data-cy="ocu-skills-pref" class="flex flex-col h-full justify-between text-sm">
	<h2 class="text-sm font-medium text-gray-900 dark:text-white mb-4">
		{$i18n.t('Workspace Skills')}
	</h2>

	<div class="flex-1 min-h-0 overflow-y-auto scrollbar-hover pr-1.5">
		<UserSettingSection first>
			{#each skills as skill (skill.key)}
				<div data-cy="ocu-skills-pref-row-{skill.key}" class="flex flex-col gap-2.5">
					<UserSettingRow description={skill.description ?? ''}>
						<div slot="label">
							<span data-cy="ocu-skills-pref-name-{skill.key}"
								>{skill.display_name ?? skill.key}</span
							>
							{#if skill.display_name !== null}
								<span
									data-cy="ocu-skills-pref-slug-{skill.key}"
									class="ml-1 text-gray-400 dark:text-gray-600">{skill.key}</span
								>
							{/if}
						</div>
						<SkillPreference item={skill} busy={!loaded} />
					</UserSettingRow>
				</div>
			{:else}
				{#if loaded}
					<p data-cy="ocu-skills-pref-empty" class="text-xs text-gray-400 dark:text-gray-600">
						{$i18n.t('No workspace skills are available to you.')}
					</p>
				{/if}
			{/each}
		</UserSettingSection>
	</div>
</div>
