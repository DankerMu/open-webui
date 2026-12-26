<script lang="ts">
	import { toast } from 'svelte-sonner';
	import { mayManageNativeSkill } from '$lib/utils/skill-management';

	import { onMount, getContext, onDestroy } from 'svelte';
	import type { Writable } from 'svelte/store';
	import type { i18n as I18n } from 'i18next';
	const i18n = getContext<Writable<I18n>>('i18n');

	import {
		WEBUI_NAME,
		user,
		skills as _skills,
		workspaceActions,
		workspaceCounts
	} from '$lib/stores';
	import { goto } from '$app/navigation';
	import { deleteSkillById, toggleSkillById } from '$lib/apis/skills';
	import {
		getSkillCenter,
		SKILLS_PER_PAGE,
		type SkillItem,
		type SkillView
	} from '$lib/apis/skill-center';

	import Tooltip from '../common/Tooltip.svelte';
	import DeleteConfirmDialog from '$lib/components/common/ConfirmDialog.svelte';
	import Pencil from '../icons/Pencil.svelte';
	import GarbageBin from '../icons/GarbageBin.svelte';
	import Search from '../icons/Search.svelte';
	import XMark from '../icons/XMark.svelte';
	import Spinner from '../common/Spinner.svelte';
	import SkillCard from './Skills/SkillCard.svelte';
	import Switch from '../common/Switch.svelte';
	import Pagination from '../common/Pagination.svelte';

	let saving = false;
	let loaded = false;

	let query = '';
	let searchDebounceTimer: ReturnType<typeof setTimeout> | undefined;
	let readSequence = 0;

	const views: SkillView[] = ['all', 'mine'];
	let view: SkillView = 'all';
	let selectedSkill: SkillItem | null = null;
	let showDeleteConfirm = false;

	let filteredItems: SkillItem[] | null = null;
	let total = 0;
	let loading = true;

	const perPage = SKILLS_PER_PAGE;
	let page = 1;

	$: if (loaded) {
		workspaceActions.set([
			{
				id: 'skills-new',
				label: $i18n.t('Create'),
				href: '/workspace/skills/create',
				visible: $user?.role === 'admin' || $user?.permissions?.workspace?.skills
			}
		]);
	}

	const loadSkillItems = async () => {
		if (!loaded || searchDebounceTimer !== undefined) return;

		const sequence = ++readSequence;
		loading = true;
		try {
			const res = await getSkillCenter(localStorage.token, { view, query, page });
			if (sequence !== readSequence) return;
			// Even if the DELETE response never arrived, the new total identifies the last page.
			const lastPage = Math.max(1, Math.ceil(res.total / perPage));
			if (page > lastPage) {
				page = lastPage;
				return; // The reactive page change starts a new read. Keep old controls hidden.
			}
			filteredItems = res.items;
			total = res.total;
			workspaceCounts.update((counts) => ({ ...counts, skills: total }));
		} catch {
			if (sequence !== readSequence) return;
			// A failed read must never re-enable an old switch: the endpoint inverts stored state.
			filteredItems = null;
		}
		loading = false;
	};

	const handleSearchInput = () => {
		// Invalidate in-flight reads now, not after the debounce window.
		readSequence++;
		loading = true;
		clearTimeout(searchDebounceTimer);
		searchDebounceTimer = setTimeout(() => {
			searchDebounceTimer = undefined;
			if (page !== 1) {
				page = 1;
			} else {
				loadSkillItems();
			}
		}, 300);
	};

	const selectView = (next: SkillView) => {
		if (view === next) return;
		readSequence++;
		clearTimeout(searchDebounceTimer);
		searchDebounceTimer = undefined;
		view = next;
		page = 1;
	};

	$: if (loaded && page && view) {
		loadSkillItems();
	}

	const reportFailure = (error: unknown) => {
		const message =
			error && typeof error === 'object' && 'message' in error ? error.message : error;
		toast.error(typeof message === 'string' ? message : $i18n.t('Something went wrong :/'));
	};

	const manage = async (skill: SkillItem | null, action: 'toggle' | 'delete') => {
		if (
			skill?.kind !== 'native' ||
			!skill.write_access ||
			saving ||
			loading ||
			!filteredItems?.includes(skill) ||
			!mayManageNativeSkill($user, skill)
		)
			return;
		saving = true;
		const finish = _skills.beginWrite();
		try {
			if (action === 'toggle') {
				const updated = await toggleSkillById(localStorage.token, skill.key);
				if (updated?.id !== skill.key || typeof updated.is_active !== 'boolean') {
					throw new Error($i18n.t('Something went wrong :/'));
				}
			} else {
				if ((await deleteSkillById(localStorage.token, skill.key)) !== true) {
					throw new Error($i18n.t('Something went wrong :/'));
				}
				toast.success($i18n.t('Skill deleted successfully'));
			}
		} catch (error) {
			reportFailure(error);
		} finally {
			const warm = finish();
			if (warm !== null) {
				await loadSkillItems();
				if (warm && loaded) {
					const status = await _skills.load();
					if (status === 'failed' && loaded) toast.error($i18n.t('Something went wrong :/'));
				}
			}
			saving = false;
		}
	};

	onMount(() => {
		loaded = true;
	});

	onDestroy(() => {
		loaded = false;
		readSequence++;
		clearTimeout(searchDebounceTimer);
	});
</script>

<svelte:head>
	<!-- LICENSE covers this Open WebUI browser-title identifier.
	Do not alter, remove, obscure, or replace it except as LICENSE permits:
	https://docs.openwebui.com/license. -->
	<title>
		{$i18n.t('Skill Center')} / {$WEBUI_NAME}
	</title>
</svelte:head>

{#if loaded}
	<div class="space-y-3 pb-4">
		<div class="flex h-8 w-full items-center gap-2">
			<div class="flex min-w-0 flex-1">
				<div class=" self-center ml-1 mr-3">
					<Search className="size-3.5" />
				</div>
				<input
					class=" w-full text-sm pr-4 py-1 rounded-r-xl outline-hidden bg-transparent"
					bind:value={query}
					on:input={handleSearchInput}
					aria-label={$i18n.t('Search Skills')}
					placeholder={$i18n.t('Search Skills')}
				/>
				{#if query}
					<div class="self-center pl-1.5 translate-y-[0.5px] rounded-l-xl bg-transparent">
						<button
							class="p-0.5 rounded-full hover:bg-gray-100 dark:hover:bg-gray-900 transition"
							aria-label={$i18n.t('Clear search')}
							on:click={() => {
								query = '';
								handleSearchInput();
							}}
						>
							<XMark className="size-3" strokeWidth="2" />
						</button>
					</div>
				{/if}
			</div>
			<div
				role="tablist"
				aria-label={$i18n.t('Skill Center')}
				class="flex shrink-0 gap-0.5 rounded-full bg-gray-100 p-0.5 text-sm dark:bg-gray-850"
			>
				{#each views as value}
					<button
						type="button"
						role="tab"
						aria-selected={view === value}
						class="focus-ring rounded-full px-3 py-1 transition {view === value
							? 'bg-white text-gray-900 shadow-sm dark:bg-gray-700 dark:text-gray-100'
							: 'text-gray-500 hover:text-gray-900 dark:text-gray-400 dark:hover:text-gray-100'}"
						on:click={() => selectView(value)}
						>{value === 'all' ? $i18n.t('All') : $i18n.t('Mine')}</button
					>
				{/each}
			</div>
		</div>

		{#if loading}
			<div class="w-full h-full flex justify-center items-center my-16 mb-24">
				<Spinner className="size-5" />
			</div>
		{:else if filteredItems === null}
			<div class="flex items-center justify-center gap-3 py-16 text-sm" role="alert">
				{$i18n.t('Something went wrong :/')}
				<button
					type="button"
					class="focus-ring rounded-lg bg-gray-100 px-3 py-1.5 hover:bg-gray-200 dark:bg-gray-850 dark:hover:bg-gray-800"
					on:click={loadSkillItems}
				>
					{$i18n.t('Retry')}
				</button>
			</div>
		{:else if filteredItems.length !== 0}
			<div class="grid grid-cols-[repeat(auto-fill,minmax(min(100%,22rem),1fr))] gap-3">
				{#each filteredItems as skill (skill.kind + ':' + skill.key)}
					<SkillCard item={skill} {view}>
						{#if skill.kind === 'native' && skill.write_access && mayManageNativeSkill($user, skill)}
							<fieldset
								disabled={saving}
								class="ml-2 flex shrink-0 items-center gap-1.5 disabled:opacity-60"
							>
								<Tooltip content={$i18n.t('Edit')}>
									<button
										class="focus-ring flex size-6 items-center justify-center rounded-lg text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-800"
										type="button"
										aria-label={$i18n.t('Edit')}
										on:click={() =>
											goto(`/workspace/skills/edit?id=${encodeURIComponent(skill.key)}`)}
									>
										<Pencil className="size-4" />
									</button>
								</Tooltip>
								<Tooltip content={$i18n.t('Delete')}>
									<button
										class="focus-ring flex size-6 items-center justify-center rounded-lg text-gray-500 hover:bg-red-50 hover:text-red-600 dark:hover:bg-gray-800"
										type="button"
										aria-label={$i18n.t('Delete')}
										on:click={() => {
											selectedSkill = skill;
											showDeleteConfirm = true;
										}}
									>
										<GarbageBin className="size-4" />
									</button>
								</Tooltip>
								<Switch
									state={skill.is_active}
									ariaLabel={$i18n.t('Enabled')}
									tooltip
									on:change={() => manage(skill, 'toggle')}
								/>
							</fieldset>
						{/if}
					</SkillCard>
				{/each}
			</div>

			{#if total > perPage}
				<div class="flex justify-center mt-4 mb-2">
					<Pagination bind:page count={total} {perPage} />
				</div>
			{/if}
		{:else}
			<div class="flex w-full flex-col items-center justify-center py-16 pb-24">
				<div class="max-w-sm text-center text-gray-900 dark:text-gray-100">
					<div class="mb-1.5 text-sm">{$i18n.t('No skills found')}</div>
				</div>
			</div>
		{/if}
	</div>

	<DeleteConfirmDialog
		bind:show={showDeleteConfirm}
		title={$i18n.t('Delete skill?')}
		on:confirm={() => manage(selectedSkill, 'delete')}
	>
		<div class=" text-sm text-gray-500 truncate">
			{$i18n.t('This will delete')} <span class="font-normal">{selectedSkill?.name}</span>.
		</div>
	</DeleteConfirmDialog>
{:else}
	<div class="w-full h-full flex justify-center items-center">
		<Spinner className="size-5" />
	</div>
{/if}
