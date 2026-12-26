<script lang="ts">
	import { getContext, onDestroy } from 'svelte';
	import type { Writable } from 'svelte/store';
	import type { i18n as I18n } from 'i18next';

	import Switch from '$lib/components/common/Switch.svelte';
	import { toast } from 'svelte-sonner';
	import Tooltip from '$lib/components/common/Tooltip.svelte';
	import AccessButton from '$lib/components/common/AccessButton.svelte';
	import ChevronLeft from '$lib/components/icons/ChevronLeft.svelte';
	import AccessControlModal from '../common/AccessControlModal.svelte';
	import { user, skills, skillTotal } from '$lib/stores';
	import {
		mayManageNativeSkill,
		sameSkillGrants,
		skillSaveIntent,
		confirmedSkillGrants
	} from '$lib/utils/skill-management';
	import {
		mayPublish,
		isPublished,
		setPublished,
		type AccessGrant
	} from '$lib/utils/agent-publish';
	import { slugify, parseFrontmatter, formatSkillName } from '$lib/utils';
	import Spinner from '$lib/components/common/Spinner.svelte';
	import { createNewSkill, getSkillById, updateSkillById } from '$lib/apis/skills';
	import { goto } from '$app/navigation';

	export let skill: {
		id: string;
		user_id: string;
		name: string;
		description?: string;
		content: string;
		write_access?: boolean;
		access_grants: AccessGrant[];
	} | null = null;

	const i18n = getContext<Writable<I18n>>('i18n');
	const edit = skill !== null;
	let active = true;
	onDestroy(() => (active = false));
	let loading = false;
	let name = skill?.name ?? '';
	let id = skill?.id ?? '';
	let description = skill?.description ?? '';
	let content = skill?.content ?? '';

	let stored = skill?.access_grants ?? [];
	let draft = stored;
	let conflict: AccessGrant[] | null = null;
	let published = isPublished(stored);
	let unconfirmedPublication = false;
	let unconfirmedReplacement = false;
	const viewer = $user?.id;
	let writeAccess = skill ? skill.write_access : true;
	let retryAccess = false;
	let showAccessControlModal = false;
	$: disabled = viewer !== $user?.id || !mayManageNativeSkill($user, { write_access: writeAccess });
	$: admin = $user?.role === 'admin';
	$: collaborator = edit && !admin && skill?.user_id !== viewer;
	$: accessGrants = isPublished(draft) === published ? draft : setPublished(draft, published);
	const chooseAccess = (grants: AccessGrant[]) => {
		draft = grants;
		published = isPublished(grants);
	};
	// Only a verified baseline retires a pending choice. A dialog edit or an
	// authority-only retry does not establish what the server committed.
	const acceptStoredGrants = (grants: AccessGrant[]) => {
		stored = grants;
		chooseAccess(grants);
		unconfirmedPublication = false;
		unconfirmedReplacement = false;
		conflict = null;
	};

	$: if (!edit && name) {
		id = slugify(name);
	}

	const handleContentInput = () => {
		if (edit) return;
		const fm = parseFrontmatter(content);
		if (fm.name && !name) {
			name = formatSkillName(fm.name);
		}
		if (fm.description && !description) {
			description = fm.description;
		}
	};

	// An earlier replacement may have committed even if the draft now matches the
	// old baseline. Check for a conflict before sending any further write.
	const checkReplacement = async () => {
		conflict = null;
		if (!admin) throw new Error('Invalid skill grant replacement');
		const token = localStorage.token;
		const latest = await getSkillById(token, id);
		if (!active || !admin || viewer !== $user?.id || token !== localStorage.token) return false;
		const grants = confirmedSkillGrants(latest, id, {});
		conflict = sameSkillGrants(grants, stored) ? null : grants;
		return conflict === null;
	};

	// The save receipt has no effective write_access. Withdrawing public access
	// may leave a collaborator with group write, named read, or no access at all.
	const refreshWriter = async (saved: boolean) => {
		const token = localStorage.token;
		const current = await getSkillById(token, id).catch(() => null);
		if (!active) return false;
		writeAccess = false;
		if (viewer !== $user?.id || token !== localStorage.token) return false;
		if (current?.id !== id || typeof current.write_access !== 'boolean') {
			// Without a confirmed save, keep the local inputs and offer a read-only retry.
			if (saved) await goto('/workspace/skills');
			else retryAccess = true;
			return false;
		}
		retryAccess = false;
		if (saved) acceptStoredGrants(confirmedSkillGrants(current, id, {}));
		writeAccess = current.write_access;
		return true;
	};

	const submitHandler = async () => {
		if (loading || disabled || showAccessControlModal) return;
		if (
			published &&
			(unconfirmedPublication || !isPublished(stored)) &&
			!mayPublish($user, 'skill')
		) {
			toast.error($i18n.t('You do not have permission to make this public'));
			return;
		}
		loading = true;
		try {
			if (!edit) id = slugify(id);
			const intent = skillSaveIntent(stored, accessGrants, admin, unconfirmedPublication);
			if (edit && (intent.access_grants || unconfirmedReplacement) && !(await checkReplacement()))
				return;
			const form = { id, name, description, content, ...intent };
			if (edit && intent.access_grants) unconfirmedReplacement = true;
			if (edit && published !== isPublished(stored)) unconfirmedPublication = true;
			const finish = skills.beginWrite();
			const result = await (
				edit
					? updateSkillById(localStorage.token, id, form)
					: createNewSkill(localStorage.token, form)
			).catch((error) => ({ error }));
			if (finish() === null) return;
			skillTotal.refresh();
			if (!active) return;
			if (result?.error) throw result.error;
			const expected =
				!edit && !intent.published && !intent.access_grants ? { access_grants: [] } : intent;
			acceptStoredGrants(confirmedSkillGrants(result, id, expected));
			if (collaborator && !(await refreshWriter(true))) return;
			toast.success(
				edit ? $i18n.t('Skill updated successfully') : $i18n.t('Skill created successfully')
			);
			const refresh = await skills.load();
			if (!active || refresh === 'stale') return;
			if (refresh === 'failed') toast.error($i18n.t('Something went wrong :/'));
			if (!edit) await goto('/workspace/skills');
		} catch (error) {
			if (collaborator && unconfirmedPublication) await refreshWriter(false);
			if (!active || viewer !== $user?.id) return;
			const message =
				error && typeof error === 'object' && 'message' in error && !(error instanceof Error)
					? error.message
					: error;
			toast.error(typeof message === 'string' ? message : $i18n.t('Something went wrong :/'));
		} finally {
			loading = false;
		}
	};
</script>

{#if admin && !disabled}
	<AccessControlModal
		bind:show={showAccessControlModal}
		{accessGrants}
		accessRoles={['read', 'write']}
		onChange={chooseAccess}
	/>
{/if}

<div class="flex h-full w-full min-w-0 flex-col overflow-hidden">
	<form class="flex h-full min-h-0 min-w-0 flex-col" on:submit|preventDefault={submitHandler}>
		<button
			class="mb-1 flex h-6 w-fit items-center gap-1 rounded-md text-xs text-gray-400 transition-colors duration-75 hover:text-gray-700 dark:text-gray-600 dark:hover:text-gray-300"
			type="button"
			on:click={() => {
				goto('/workspace/skills');
			}}
		>
			<ChevronLeft className="size-3" strokeWidth="2" />
			<span>{$i18n.t('Back')}</span>
		</button>

		<div class="flex shrink-0 items-start gap-2 pb-2 px-1">
			<div class="min-w-0 flex-1">
				<Tooltip content={$i18n.t('e.g. Code Review Guidelines')} placement="top-start">
					<input
						class="w-full bg-transparent text-sm outline-hidden"
						type="text"
						placeholder={$i18n.t('Skill Name')}
						aria-label={$i18n.t('Skill Name')}
						bind:value={name}
						required
						disabled={disabled || loading}
					/>
				</Tooltip>

				<div class="mt-0.5 flex min-w-0 items-center gap-2 text-xs text-gray-500">
					{#if edit}
						<div class="shrink-0 truncate font-mono" title={id}>
							{id}
						</div>
					{:else}
						<Tooltip
							className="min-w-[8rem] flex-1"
							content={$i18n.t('e.g. code-review-guidelines')}
							placement="top-start"
						>
							<input
								class="w-full bg-transparent font-mono outline-hidden disabled:text-gray-500"
								type="text"
								placeholder={$i18n.t('Skill ID')}
								aria-label={$i18n.t('Skill ID')}
								bind:value={id}
								required
								disabled={edit || loading}
							/>
						</Tooltip>
					{/if}

					<Tooltip
						className="flex min-w-0 flex-1 items-center"
						content={$i18n.t('e.g. Step-by-step instructions for code reviews')}
						placement="top-start"
					>
						<input
							class="w-full bg-transparent outline-hidden"
							type="text"
							placeholder={$i18n.t('Skill Description')}
							aria-label={$i18n.t('Skill Description')}
							bind:value={description}
							disabled={disabled || loading}
						/>
					</Tooltip>
				</div>
			</div>

			<div class="flex shrink-0 items-center gap-1 pr-0.5">
				{#if !disabled}
					{#if published || mayPublish($user, 'skill')}
						<fieldset class="flex items-center gap-1.5 text-xs" disabled={loading}>
							<span>{$i18n.t('Publish')}</span>
							<Switch ariaLabel={$i18n.t('Publish')} bind:state={published} />
						</fieldset>
					{/if}
					{#if admin}
						<AccessButton disabled={loading} on:click={() => (showAccessControlModal = true)} />
					{/if}
				{:else if retryAccess && viewer === $user?.id}
					<button
						type="button"
						class="focus-ring rounded-lg px-2 py-1 text-xs"
						disabled={loading}
						on:click={async () => {
							loading = true;
							await refreshWriter(false);
							loading = false;
						}}>{$i18n.t('Retry')}</button
					>
				{:else}
					<span class="rounded-lg bg-gray-100 px-2 py-1 text-xs text-gray-500 dark:bg-gray-850">
						{$i18n.t('Read Only')}
					</span>
				{/if}
			</div>
		</div>

		<div class="min-h-0 flex-1 overflow-hidden rounded-lg bg-gray-50/60 dark:bg-white/[0.03]">
			{#if disabled}
				<div class="h-full overflow-y-auto px-3 py-2">
					<pre
						class="whitespace-pre-wrap font-mono text-[0.6875rem] leading-relaxed">{content}</pre>
				</div>
			{:else}
				<textarea
					class="h-full w-full resize-none bg-transparent px-3 py-2 font-mono text-[0.6875rem] leading-relaxed outline-hidden placeholder:text-gray-400 dark:placeholder:text-gray-600"
					bind:value={content}
					disabled={loading}
					on:input={handleContentInput}
					placeholder={$i18n.t('Enter skill instructions in markdown...')}
					aria-label={$i18n.t('Skill Instructions')}
					required
				></textarea>
			{/if}
		</div>

		{#if !disabled}
			<div class="flex shrink-0 items-center justify-end gap-3 py-2">
				{#if admin && conflict}
					<div role="alert" class="flex items-center gap-2 text-xs">
						{$i18n.t('Access updated')}
						<button
							type="button"
							class="focus-ring underline"
							disabled={loading}
							on:click={() => {
								if (!conflict) return;
								acceptStoredGrants(conflict);
								showAccessControlModal = true;
							}}>{$i18n.t('Access Control')} · {$i18n.t('Refresh')}</button
						>
					</div>
				{/if}
				<button
					class="flex h-7 items-center gap-1.5 rounded-lg bg-gray-900 px-2.5 text-xs text-white transition hover:bg-black disabled:opacity-60 dark:bg-gray-100 dark:text-gray-900 dark:hover:bg-white"
					type="submit"
					disabled={loading}
				>
					{$i18n.t(edit ? 'Save' : 'Save & Create')}
					{#if loading}
						<Spinner className="size-3" />
					{/if}
				</button>
			</div>
		{/if}
	</form>
</div>
