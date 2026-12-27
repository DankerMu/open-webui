<script lang="ts">
	import { getContext, onDestroy } from 'svelte';
	import { get, type Writable } from 'svelte/store';
	import type { i18n as I18n } from 'i18next';
	import { toast } from 'svelte-sonner';
	import { config, user, skills, skillTotal } from '$lib/stores';
	import type { SkillItem } from '$lib/apis/skill-center';
	import { deleteSkillById } from '$lib/apis/skills';
	import { workspaceFilesEnabled } from '$lib/apis/ocu';
	import { deleteSkill, getAdminSkills, type OcuAdminSkill } from '$lib/apis/ocu/skills';
	import { loadOcuSkillDisplayNames } from '$lib/components/chat/ocu-skill-call';
	import { mayManageNativeSkill, mayManagePackage } from '$lib/utils/skill-management';
	import ConfirmDialog from '$lib/components/common/ConfirmDialog.svelte';
	import Tooltip from '$lib/components/common/Tooltip.svelte';
	import GarbageBin from '$lib/components/icons/GarbageBin.svelte';

	const i18n = getContext<Writable<I18n>>('i18n');
	type Card = Pick<SkillItem, 'kind' | 'key' | 'name' | 'display_name' | 'owned' | 'write_access'>;
	export let item: Card | OcuAdminSkill;
	export let management: OcuAdminSkill[] | undefined = undefined;
	export let settings = false;
	export let busy = false;
	export let report: (error: unknown) => void = (error) =>
		toast.error(error instanceof Error ? error.message : $i18n.t('Something went wrong :/'));

	const currentViewer = skills.bindViewer();
	const token = localStorage.token;
	const writes = skills.writes;
	let active = true;
	let show = false;
	let selected: typeof item | null = null;
	onDestroy(() => (active = false));

	$: card = !management && 'kind' in item ? item : null;
	$: native = card?.kind === 'native';
	$: key = card?.key ?? item.name;
	$: label = item.display_name || item.name;
	$: allowed = card
		? card.write_access &&
			(native
				? mayManageNativeSkill($user, card)
				: workspaceFilesEnabled($config) && mayManagePackage($user, card.owned))
		: !!management && $user?.role === 'admin' && workspaceFilesEnabled($config);
	$: if (!allowed || item !== selected) show = false;

	function ready() {
		return active && currentViewer() && allowed && !busy && !get(writes);
	}

	function open() {
		if (!ready()) return;
		selected = item;
		show = true;
	}

	async function refreshManagement(name: string, deleted: boolean) {
		if (!management || !active || !allowed || !currentViewer()) return;
		try {
			const rows = await getAdminSkills(token);
			if (active && allowed && currentViewer()) management = rows;
		} catch (error) {
			if (!active || !allowed || !currentViewer()) return;
			if (deleted) management = management.filter((row) => row.name !== name);
			report(error);
		}
	}

	async function confirm() {
		if (selected !== item || !ready()) return;
		selected = null;
		const name = key;
		const uploaded = !native;
		const finish = skills.beginWrite('delete');
		let deleted = false;
		try {
			const result = await (uploaded
				? deleteSkill(token, name)
				: deleteSkillById(token, encodeURIComponent(name)));
			if (result !== true) throw new Error($i18n.t('Something went wrong :/'));
			deleted = true;
			if (currentViewer()) toast.success($i18n.t('Skill deleted successfully'));
		} catch (error) {
			if (currentViewer()) report(error);
		} finally {
			// A lost response may hide a committed delete. Reconcile by reading, never replaying it.
			await refreshManagement(name, deleted);
			const warm = finish();
			if (warm !== null && currentViewer()) {
				skillTotal.refresh();
				if (uploaded) loadOcuSkillDisplayNames(get(config), true);
				if (warm && (await skills.load()) === 'failed' && currentViewer()) report(null);
			}
		}
	}
</script>

{#if allowed}
	<Tooltip content={$i18n.t('Delete')}>
		<button
			type="button"
			data-cy={management ? 'ocu-skills-delete-' + key : undefined}
			aria-label={$i18n.t('Delete')}
			disabled={busy || !!$writes}
			class="focus-ring flex h-6 min-w-6 items-center justify-center rounded-lg text-xs text-gray-500 hover:bg-red-50 hover:text-red-600 disabled:opacity-50 dark:hover:bg-gray-800"
			on:click={open}
		>
			{#if settings}{$i18n.t('Delete')}{:else}<GarbageBin className="size-4" />{/if}
		</button>
	</Tooltip>
	<ConfirmDialog
		bind:show
		title={settings ? $i18n.t('Delete skill') : $i18n.t('Delete skill?')}
		confirmLabel={settings ? $i18n.t('Delete') : $i18n.t('Confirm')}
		on:confirm={confirm}
		on:cancel={() => (selected = null)}
	>
		<div class="space-y-2 break-words text-sm text-gray-600 dark:text-gray-300">
			<p>
				{$i18n.t('This will delete')}
				{native ? $i18n.t('Instruction skill') : $i18n.t('Script package')} ·
				<strong class="break-all">{label}</strong>{#if key !== label}
					<span class="ml-1 break-all">/{key}</span>{/if}
			</p>
			{#if !native}
				<p>
					{$i18n.t(
						'The English name stays reserved. Only the original owner or an administrator can recreate the package. Running sandboxes may retain the old files until rebuilt.'
					)}
				</p>
			{/if}
			<p>{$i18n.t('This action cannot be undone. Do you wish to continue?')}</p>
		</div>
	</ConfirmDialog>
{/if}
