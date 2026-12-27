<script lang="ts">
	import { getContext, onDestroy } from 'svelte';
	import { get, type Writable } from 'svelte/store';
	import type { i18n as I18n } from 'i18next';
	import { toast } from 'svelte-sonner';
	import { config, user, skills, skillTotal } from '$lib/stores';
	import { workspaceFilesEnabled } from '$lib/apis/ocu';
	import {
		getAdminSkills,
		packageGrants,
		updateSkillAccess,
		type OcuAdminSkill
	} from '$lib/apis/ocu/skills';
	import { getSkillById, updateSkillAccessGrants } from '$lib/apis/skills';
	import type { SkillItem } from '$lib/apis/skill-center';
	import type { AccessGrant } from '$lib/utils/agent-publish';
	import {
		confirmedSkillGrants,
		sameSkillGrants,
		skillGrantFields
	} from '$lib/utils/skill-management';
	import AccessControlModal from '../common/AccessControlModal.svelte';
	import SkillDisplayName from './SkillDisplayName.svelte';
	import SkillDelete from './SkillDelete.svelte';
	import AccessButton from '$lib/components/common/AccessButton.svelte';
	import Modal from '$lib/components/common/Modal.svelte';
	import XMark from '$lib/components/icons/XMark.svelte';

	const i18n = getContext<Writable<I18n>>('i18n');
	type Target = Pick<SkillItem, 'kind' | 'key'>;
	export let busy = false;
	export let refresh: (() => Promise<void>) | undefined = undefined;
	const token = localStorage.token;
	const currentViewer = skills.bindViewer();
	const itemWrites = skills.itemWrites;
	let active = true;
	onDestroy(() => (active = false));

	let managing = false;
	let packages: OcuAdminSkill[] = [];
	let editing = false;
	let target: Target;
	let stored: AccessGrant[] = [];
	let draft: AccessGrant[] = [];
	$: packagesEnabled = workspaceFilesEnabled($config);

	// An accepted change outlives the dialog and even the settings overlay.
	// Read current privileges directly, including after component subscriptions end.
	function canSave(item?: Target) {
		return (
			currentViewer() &&
			get(user)?.role === 'admin' &&
			(item?.kind === 'native' || workspaceFilesEnabled(get(config)))
		);
	}

	function authorized(item?: Target) {
		return active && canSave(item);
	}

	function report(error?: unknown) {
		toast.error(error instanceof Error ? error.message : $i18n.t('Something went wrong :/'));
	}

	async function read(item: Target) {
		if (item.kind === 'native') {
			const detail = await getSkillById(token, encodeURIComponent(item.key));
			return confirmedSkillGrants(detail, item.key, {});
		}
		const row = (await getAdminSkills(token)).find(({ name }) => name === item.key);
		if (!row) throw new Error($i18n.t('No skills found'));
		return row.access_grants;
	}

	// The full management listing never enters the personal card or count stores.
	export async function open(item?: Target, visible?: () => boolean) {
		if (busy || editing || !authorized(item) || (!item && get(itemWrites))) return;
		busy = true;
		try {
			if (item) {
				const grants = await read(item);
				if (!authorized(item) || (visible && !visible())) return;
				target = item;
				stored = draft = grants;
				editing = true;
			} else {
				const rows = await getAdminSkills(token);
				if (!authorized()) return;
				packages = rows;
				managing = true;
			}
		} catch {
			if (authorized(item)) report();
		} finally {
			busy = false;
		}
	}

	async function replace(item: Target, next: AccessGrant[]) {
		if (item.kind === 'native') {
			const grants = skillGrantFields(next);
			const result = await updateSkillAccessGrants(token, item.key, grants);
			confirmedSkillGrants(result, item.key, { access_grants: grants });
		} else {
			const row = await updateSkillAccess(token, item.key, packageGrants(next));
			if (row?.name !== item.key || !sameSkillGrants(packageGrants(row.access_grants), next))
				throw new Error($i18n.t('Something went wrong :/'));
		}
	}

	async function recover(item: Target) {
		if (!editing || !authorized(item)) return;
		try {
			const grants = await read(item);
			if (authorized(item)) stored = draft = grants;
		} catch {
			// A failed read is not an empty grant set. Reopening starts a fresh read.
			editing = false;
			if (authorized(item)) report();
		}
	}

	async function save() {
		const item = target;
		if (!authorized(item)) {
			editing = managing = false;
			return;
		}
		if (!editing || busy) return;
		const next = draft;
		busy = true;
		const finish = skills.beginWrite();
		try {
			// A full replacement must not replay changes made since opening the dialog.
			const latest = await read(item);
			if (!canSave(item)) return;
			if (!sameSkillGrants(stored, latest)) {
				stored = draft = latest;
				report();
				return;
			}
			await replace(item, next);
			stored = draft = next;
		} catch (error) {
			if (canSave(item)) report(error);
			await recover(item);
		} finally {
			const warm = finish();
			if (warm !== null) {
				skillTotal.refresh();
				if (authorized(item)) await refresh?.();
				if (warm && (await skills.load()) === 'failed' && authorized(item)) report();
			}
			if (!authorized(item)) editing = managing = false;
			busy = false;
		}
	}
</script>

{#if $user?.role === 'admin' && packagesEnabled}
	<Modal bind:show={managing} size="sm">
		<div class="p-4">
			<div class="mb-3 flex items-center justify-between font-medium">
				{$i18n.t('Manage')} · {$i18n.t('Script package')}
				<button
					type="button"
					aria-label={$i18n.t('Close')}
					class="focus-ring rounded-lg p-1"
					on:click={() => (managing = false)}><XMark className="size-4" /></button
				>
			</div>
			<div class="max-h-[60vh] divide-y divide-gray-100 overflow-auto dark:divide-gray-800">
				{#each packages as row (row.name)}
					<div class="flex items-center justify-between gap-3 py-2 text-sm">
						<div class="min-w-0 break-all">
							{row.display_name || row.name}
							{#if row.display_name}<div class="text-xs text-gray-500">/{row.name}</div>{/if}
						</div>
						<SkillDisplayName name={row.name} bind:displayName={row.display_name} {busy} />
						<AccessButton
							disabled={busy || !!$itemWrites}
							on:click={() => open({ kind: 'uploaded', key: row.name }, () => managing)}
						/>
						<SkillDelete item={row} bind:management={packages} {busy} />
					</div>
				{:else}
					<p class="py-4 text-center text-sm text-gray-500">{$i18n.t('No skills uploaded yet.')}</p>
				{/each}
			</div>
		</div>
	</Modal>
{/if}

{#if editing && $user?.role === 'admin' && (target.kind === 'native' || packagesEnabled)}
	<AccessControlModal
		bind:show={editing}
		bind:accessGrants={draft}
		{busy}
		resource={`· ${target.kind === 'native' ? $i18n.t('Instruction skill') : $i18n.t('Script package')} /${target.key}`}
		accessRoles={target.kind === 'native' ? ['read', 'write'] : ['read']}
		onChange={save}
	/>
{/if}
