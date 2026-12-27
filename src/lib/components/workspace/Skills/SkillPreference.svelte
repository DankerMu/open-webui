<script lang="ts">
	import { getContext, onDestroy } from 'svelte';
	import type { Writable } from 'svelte/store';
	import type { i18n as I18n } from 'i18next';
	import { toast } from 'svelte-sonner';
	import { config, skills, skillTotal, user } from '$lib/stores';
	import { workspaceFilesEnabled } from '$lib/apis/ocu';
	import { toggleSkill } from '$lib/apis/ocu/skills';
	import type { SkillItem } from '$lib/apis/skill-center';
	import { canEnterWorkspace } from '$lib/utils/workspace-tabs';
	import Switch from '$lib/components/common/Switch.svelte';

	const i18n = getContext<Writable<I18n>>('i18n');
	export let item: Pick<
		Extract<SkillItem, { kind: 'uploaded' }>,
		'key' | 'disabled' | 'added' | 'default_enabled'
	>;
	export let busy = false;

	const currentViewer = skills.bindViewer();
	const token = localStorage.token;
	let active = true;
	let pending: boolean | null = null;
	onDestroy(() => (active = false));
	$: allowed = canEnterWorkspace($user) && workspaceFilesEnabled($config);
	$: checked = !item.disabled;

	async function toggle(enabled: boolean) {
		// A focused switch may receive another Space even inside a disabled fieldset.
		if (!active || !currentViewer() || !allowed || busy || pending !== null) {
			checked = pending ?? !item.disabled;
			return;
		}
		pending = enabled;
		const finish = skills.beginWrite();
		try {
			// Both views re-read disabled when this write finishes.
			await toggleSkill(token, item.key, enabled);
		} catch (error) {
			checked = !item.disabled;
			if (currentViewer())
				toast.error(error instanceof Error ? error.message : $i18n.t('Something went wrong :/'));
		} finally {
			const warm = finish();
			pending = null;
			if (warm !== null) skillTotal.refresh();
			if (warm && (await skills.load()) === 'failed' && currentViewer())
				toast.error($i18n.t('Something went wrong :/'));
		}
	}
</script>

{#if allowed}
	<fieldset
		data-cy="ocu-skills-pref-switch-{item.key}"
		disabled={busy || pending !== null}
		class="order-first flex items-center gap-1.5 text-xs text-gray-500 disabled:opacity-50 dark:text-gray-400"
	>
		{#if !item.default_enabled && !item.added}
			<span>{$i18n.t('Not added')}</span>
		{/if}
		<span>{$i18n.t('Personal switch')}</span>
		<Switch bind:state={checked} ariaLabel={item.key} on:change={(event) => toggle(event.detail)} />
	</fieldset>
{/if}
