<script lang="ts">
	import { getContext, onDestroy } from 'svelte';
	import { get, type Writable } from 'svelte/store';
	import type { i18n as I18n } from 'i18next';
	import { toast } from 'svelte-sonner';
	import { config, user, skills, skillTotal } from '$lib/stores';
	import { workspaceFilesEnabled } from '$lib/apis/ocu';
	import { updateSkillDisplayName } from '$lib/apis/ocu/skills';
	import { loadOcuSkillDisplayNames } from '$lib/components/chat/ocu-skill-call';
	import { mayManagePackage } from '$lib/utils/skill-management';

	const i18n = getContext<Writable<I18n>>('i18n');
	export let name: string;
	export let displayName: string | null;
	export let owned = false;
	export let busy = false;
	export let saved: (() => void) | undefined = undefined;
	const currentViewer = skills.bindViewer();
	const token = localStorage.token;
	const writes = skills.writes;
	let active = true;
	onDestroy(() => (active = false));

	$: allowed = workspaceFilesEnabled($config) && mayManagePackage($user, owned);
	$: draft = displayName ?? '';

	const current = () => active && allowed && currentViewer();

	async function save() {
		if (busy || get(writes) || !current()) return;
		busy = true;
		const finish = skills.beginWrite('label');
		try {
			const stored = await updateSkillDisplayName(token, name, draft);
			if (current()) {
				displayName = stored.display_name;
				draft = displayName ?? '';
				saved?.();
			}
		} catch (error) {
			if (currentViewer())
				toast.error(error instanceof Error ? error.message : $i18n.t('Something went wrong :/'));
		} finally {
			// A missing reply can hide a commit. Refresh even when the editor has closed.
			const warm = finish();
			if (warm !== null && currentViewer()) {
				skillTotal.refresh();
				loadOcuSkillDisplayNames(get(config), true);
				if (warm && (await skills.load()) === 'failed' && currentViewer())
					toast.error($i18n.t('Something went wrong :/'));
			}
			busy = false;
		}
	}
</script>

{#if allowed}
	<div class="flex min-w-0 items-center gap-2">
		<input
			data-cy="ocu-skills-display-name-input-{name}"
			class="min-w-0 flex-1 rounded-lg border border-gray-200 bg-gray-50 px-2 py-1.5 text-sm dark:border-gray-700 dark:bg-gray-800"
			type="text"
			aria-label={$i18n.t('Display name')}
			placeholder={name}
			disabled={busy || !!$writes}
			bind:value={draft}
		/>
		<button
			data-cy="ocu-skills-display-name-save-{name}"
			class="focus-ring shrink-0 rounded-lg px-2 py-1.5 text-sm font-medium hover:bg-gray-100 disabled:opacity-50 dark:hover:bg-gray-800"
			type="button"
			disabled={busy || !!$writes}
			on:click={save}
		>
			{$i18n.t('Save')}
		</button>
	</div>
{/if}
