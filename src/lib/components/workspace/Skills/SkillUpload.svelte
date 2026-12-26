<script lang="ts">
	import { getContext, onDestroy } from 'svelte';
	import { get, type Writable } from 'svelte/store';
	import type { i18n as I18n } from 'i18next';
	import { toast } from 'svelte-sonner';
	import { config, skills, skillTotal, user } from '$lib/stores';
	import { workspaceFilesEnabled } from '$lib/apis/ocu';
	import { uploadSkill } from '$lib/apis/ocu/skills';
	import { mayManageSkills } from '$lib/utils/skill-management';
	import Modal from '$lib/components/common/Modal.svelte';
	import XMark from '$lib/components/icons/XMark.svelte';

	const i18n = getContext<Writable<I18n>>('i18n');
	export let inline = false;
	export let busy = false;
	export let uploaded: () => void | Promise<void>;

	const currentViewer = skills.bindViewer();
	const token = localStorage.token;
	const writes = skills.writes;
	let active = true;
	let show = false;
	let error = '';
	let input: HTMLInputElement;
	onDestroy(() => (active = false));

	$: allowed = mayManageSkills($user) && workspaceFilesEnabled($config);
	const current = () => active && currentViewer() && allowed;
	const canChoose = () => current() && !busy && !get(writes);

	async function upload(event: Event) {
		const picker = event.currentTarget as HTMLInputElement;
		const file = picker.files?.[0];
		// Allow another selection of the same ZIP after any result.
		picker.value = '';
		if (!file || !canChoose()) return;

		busy = true;
		error = '';
		const finish = skills.beginWrite();
		try {
			const stored = await uploadSkill(token, file);
			if (current()) {
				show = false;
				// The personal list can omit a private package replaced by an administrator.
				if (!inline) {
					toast.success($i18n.t('File uploaded successfully'), {
						description: `${stored.name}.zip · SHA-256 ${stored.zip_sha256.slice(0, 12)}…`
					});
				}
				await uploaded();
			}
		} catch (reason) {
			if (current()) {
				error =
					reason instanceof Error && reason.message ? reason.message : $i18n.t('Upload failed');
				if (!inline && !show) toast.error(error);
			}
		} finally {
			// Even a lost reply can hide a commit. The mounted center also observes write completion.
			const warm = finish();
			if (warm !== null) skillTotal.refresh();
			if (warm && (await skills.load()) === 'failed' && current())
				toast.error($i18n.t('Something went wrong :/'));
			busy = false;
		}
	}
</script>

{#snippet picker()}
	<div class="space-y-2 text-sm leading-relaxed text-gray-600 dark:text-gray-300">
		<p>
			{$i18n.t(
				'New packages are private. Scripts run without review. Use a new sandbox after adding a package.'
			)}
		</p>
		<p data-cy="ocu-skills-notice-replacement">
			{$i18n.t(
				'Uploading the same package name replaces its ZIP. Sandboxes already mounting it can receive the update on a prompt refresh (about 60–420 s).'
			)}
		</p>
		<p data-cy="ocu-skills-notice-revocation">
			{$i18n.t(
				'After revocation or deletion, running sandboxes may retain access until rebuilt. Recreating the name starts a private package isolated from old mounts.'
			)}
		</p>
	</div>
	<input
		data-cy="ocu-skills-upload"
		bind:this={input}
		type="file"
		accept=".zip,application/zip"
		hidden
		disabled={busy || !!$writes}
		on:change={upload}
	/>
	{#if error}
		<p data-cy="ocu-skills-upload-error" role="alert" class="break-words text-sm text-red-500">
			{error}
		</p>
	{/if}
	<div class="flex items-center justify-end">
		<button
			type="button"
			class="focus-ring rounded-full bg-gray-900 px-4 py-2 text-sm text-white disabled:opacity-50 dark:bg-white dark:text-gray-900"
			disabled={busy || !!$writes}
			on:click={() => canChoose() && input.click()}
		>
			{$i18n.t('Choose ZIP file')}
		</button>
	</div>
{/snippet}

{#if allowed}
	{#if inline}
		{@render picker()}
	{:else}
		<button
			type="button"
			class="focus-ring shrink-0 rounded-lg px-2 py-1 text-sm hover:bg-gray-100 disabled:opacity-50 dark:hover:bg-gray-800"
			disabled={busy || !!$writes}
			on:click={() => {
				if (canChoose()) {
					error = '';
					show = true;
				}
			}}
		>
			{$i18n.t('Upload package')}
		</button>
		<Modal size="sm" bind:show>
			<div class="space-y-4 p-5">
				<div class="flex items-center justify-between font-medium">
					{$i18n.t('Upload package')}
					<button
						type="button"
						aria-label={$i18n.t('Close')}
						class="focus-ring rounded-lg p-1"
						on:click={() => (show = false)}
					>
						<XMark className="size-4" />
					</button>
				</div>
				{@render picker()}
			</div>
		</Modal>
	{/if}
{/if}
