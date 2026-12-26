<script lang="ts">
	import { getContext, onMount } from 'svelte';
	import type { Writable } from 'svelte/store';
	import type { i18n as i18nType } from 'i18next';
	import { toast } from 'svelte-sonner';
	import { skills as cache, skillTotal } from '$lib/stores';

	import { deleteSkill, getAdminSkills, type OcuAdminSkill } from '$lib/apis/ocu/skills';
	import ConfirmDialog from '$lib/components/common/ConfirmDialog.svelte';
	import SkillDisplayName from '$lib/components/workspace/Skills/SkillDisplayName.svelte';
	import SkillUpload from '$lib/components/workspace/Skills/SkillUpload.svelte';
	import SkillAccess from '$lib/components/workspace/Skills/SkillAccess.svelte';
	import AdminSettingRow from './AdminSettingRow.svelte';
	import AdminSettingSection from './AdminSettingSection.svelte';

	const i18n: Writable<i18nType> = getContext('i18n');

	const actionButtonClass =
		'text-xs text-gray-500 transition-colors hover:text-gray-900 dark:text-gray-500 dark:hover:text-white';

	let skills: OcuAdminSkill[] = [];

	let access: SkillAccess;
	let savingAccess = false;

	let showDelete = false;
	let deleteName = '';

	const reason = (error: unknown) => (error instanceof Error ? error.message : `${error}`);

	const loadSkills = async () => {
		try {
			skills = await getAdminSkills(localStorage.token);
		} catch (error) {
			toast.error(reason(error));
		}
	};

	const removeSkill = async () => {
		const name = deleteName;
		try {
			await deleteSkill(localStorage.token, name);
			skills = skills.filter((skill) => skill.name !== name);
		} catch (error) {
			toast.error(reason(error));
		} finally {
			skillTotal.refresh();
		}
	};

	// A previous settings overlay may still be saving a label when this one opens.
	onMount(() => {
		const currentViewer = cache.bindViewer();
		let started = false;
		return cache.labelWrites.subscribe((pending) => {
			if (started || pending || !currentViewer()) return;
			started = true;
			loadSkills();
		});
	});
</script>

<SkillAccess bind:this={access} bind:busy={savingAccess} />

<ConfirmDialog
	bind:show={showDelete}
	title={$i18n.t('Delete skill')}
	message={$i18n.t('Delete the skill {{name}}? This cannot be undone.', { name: deleteName })}
	confirmLabel={$i18n.t('Delete')}
	on:confirm={removeSkill}
/>

<div class="flex flex-col h-full justify-between text-sm">
	<h2 class="text-sm font-medium text-gray-900 dark:text-white mb-4">
		{$i18n.t('Workspace Skills')}
	</h2>

	<div class="flex-1 min-h-0 overflow-y-auto scrollbar-hover pr-1.5">
		<AdminSettingSection title={$i18n.t('Upload package')} first>
			<SkillUpload inline uploaded={loadSkills} bind:busy={savingAccess} />
		</AdminSettingSection>

		<AdminSettingSection title={$i18n.t('Skills')}>
			{#each skills as skill (skill.name)}
				<div data-cy="ocu-skills-row-{skill.name}">
					<AdminSettingRow label={skill.name} description={skill.description}>
						<div class="flex items-center gap-3">
							<SkillDisplayName
								name={skill.name}
								bind:displayName={skill.display_name}
								bind:busy={savingAccess}
							/>
							<button
								data-cy="ocu-skills-access-{skill.name}"
								class={actionButtonClass}
								type="button"
								disabled={savingAccess}
								on:click={() => access.open({ kind: 'uploaded', key: skill.name })}
							>
								{$i18n.t('Access')}
							</button>
							<button
								data-cy="ocu-skills-delete-{skill.name}"
								disabled={savingAccess}
								class={actionButtonClass}
								type="button"
								on:click={() => {
									deleteName = skill.name;
									showDelete = true;
								}}
							>
								{$i18n.t('Delete')}
							</button>
						</div>
					</AdminSettingRow>
				</div>
			{:else}
				<p class="text-xs text-gray-400 dark:text-gray-600">{$i18n.t('No skills uploaded yet.')}</p>
			{/each}
		</AdminSettingSection>
	</div>
</div>
