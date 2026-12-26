<script lang="ts">
	import dayjs from 'dayjs';
	import relativeTime from 'dayjs/plugin/relativeTime';
	import { toast } from 'svelte-sonner';
	import { mayManageNativeSkill } from '$lib/utils/skill-management';

	dayjs.extend(relativeTime);

	import { onMount, getContext, tick, onDestroy } from 'svelte';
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
	import { getSkills, getSkillItems, deleteSkillById, toggleSkillById } from '$lib/apis/skills';
	import { capitalizeFirstLetter } from '$lib/utils';
	import TagInput from '$lib/components/common/Tags/TagInput.svelte';

	import Tooltip from '../common/Tooltip.svelte';
	import DeleteConfirmDialog from '$lib/components/common/ConfirmDialog.svelte';
	import Pencil from '../icons/Pencil.svelte';
	import GarbageBin from '../icons/GarbageBin.svelte';
	import Search from '../icons/Search.svelte';
	import XMark from '../icons/XMark.svelte';
	import Spinner from '../common/Spinner.svelte';
	import ViewSelector from './common/ViewSelector.svelte';
	import Badge from '$lib/components/common/Badge.svelte';
	import Switch from '../common/Switch.svelte';
	import Pagination from '../common/Pagination.svelte';
	import ChevronDown from '../icons/ChevronDown.svelte';
	import ChevronUp from '../icons/ChevronUp.svelte';

	let saving = false;
	let loaded = false;

	let query = '';
	let searchDebounceTimer: ReturnType<typeof setTimeout> | undefined;
	let readSequence = 0;

	type Skill = {
		id: string;
		name: string;
		description?: string;
		user?: { name: string; email: string };
		is_active: boolean;
		write_access?: boolean;
		updated_at: number;
		created_at: number;
	};
	let selectedSkill: Skill | null = null;
	let showDeleteConfirm = false;

	let filteredItems: Skill[] | null = null;
	let total = 0;
	let loading = true;

	let tagsContainerElement: HTMLDivElement;
	let viewOption = '';
	let sortKey = 'updated_at';
	let sortDirection = 'desc';
	const perPage = 30;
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
			const res = await getSkillItems(
				localStorage.token,
				query,
				viewOption,
				page,
				sortKey,
				sortDirection
			);
			if (sequence !== readSequence) return;
			if (!Array.isArray(res?.items) || !Number.isSafeInteger(res.total) || res.total < 0) {
				throw new Error('Invalid skill list');
			}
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

	// Immediate response to page/filter changes
	$: if (
		loaded &&
		page &&
		viewOption !== undefined &&
		sortKey !== undefined &&
		sortDirection !== undefined
	) {
		loadSkillItems();
	}

	const setSortKey = (key: string) => {
		if (sortKey === key) {
			sortDirection = sortDirection === 'asc' ? 'desc' : 'asc';
		} else {
			sortKey = key;
			sortDirection = key === 'updated_at' ? 'desc' : 'asc';
		}
	};

	const reportFailure = (error: unknown) => {
		const message =
			error && typeof error === 'object' && 'message' in error ? error.message : error;
		toast.error(typeof message === 'string' ? message : $i18n.t('Something went wrong :/'));
	};

	const refreshAfterWrite = async () => {
		// Even a lost reply can mean a commit. Invalidate before the page read so chat
		// can recover independently if either read fails or the user navigates away.
		const warm = $_skills !== null;
		_skills.set(null);
		await loadSkillItems();
		if (!warm || !loaded || $_skills !== null) return;
		const current = await getSkills(localStorage.token);
		if (!loaded || $_skills !== null) return;
		if (current) _skills.set(current);
		else toast.error($i18n.t('Something went wrong :/'));
	};

	const manage = async (skill: Skill | null, action: 'toggle' | 'delete') => {
		if (
			!skill ||
			saving ||
			loading ||
			!filteredItems?.includes(skill) ||
			!mayManageNativeSkill($user, skill)
		)
			return;
		saving = true;
		try {
			if (action === 'toggle') {
				const updated = await toggleSkillById(localStorage.token, skill.id);
				if (updated?.id !== skill.id || typeof updated.is_active !== 'boolean') {
					throw new Error($i18n.t('Something went wrong :/'));
				}
			} else {
				if ((await deleteSkillById(localStorage.token, skill.id)) !== true) {
					throw new Error($i18n.t('Something went wrong :/'));
				}
				toast.success($i18n.t('Skill deleted successfully'));
			}
		} catch (error) {
			reportFailure(error);
		} finally {
			try {
				await refreshAfterWrite();
			} catch (error) {
				if (loaded && $_skills === null) reportFailure(error);
			} finally {
				saving = false;
			}
		}
	};

	onMount(() => {
		viewOption = localStorage?.workspaceViewOption || '';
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
		{$i18n.t('Skills')} / {$WEBUI_NAME}
	</title>
</svelte:head>

{#if loaded}
	<div class="space-y-1">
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
				class="flex max-w-[55%] shrink-0 overflow-x-auto scrollbar-none"
				bind:this={tagsContainerElement}
				on:wheel={(e) => {
					if (e.deltaY !== 0) {
						e.preventDefault();
						e.currentTarget.scrollLeft += e.deltaY;
					}
				}}
			>
				<div
					class="flex w-fit gap-0.5 text-center text-sm rounded-full bg-transparent whitespace-nowrap"
				>
					<ViewSelector
						bind:value={viewOption}
						align="end"
						onChange={async (value) => {
							localStorage.workspaceViewOption = value;
							page = 1;
							await tick();
						}}
					/>
				</div>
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
			<div class="my-1">
				<div
					class="flex w-full items-center gap-2 px-1.5 pb-0.5 text-xs text-gray-400 dark:text-gray-600"
				>
					<button
						class="flex min-w-0 flex-1 items-center gap-1 py-0.5 text-left"
						type="button"
						on:click={() => setSortKey('name')}
					>
						{$i18n.t('Title')}
						{#if sortKey === 'name'}
							{#if sortDirection === 'asc'}
								<ChevronUp className="size-2" />
							{:else}
								<ChevronDown className="size-2" />
							{/if}
						{/if}
					</button>

					<div class="hidden w-44 shrink-0 md:block"></div>

					<button
						class="flex w-36 shrink-0 items-center justify-end gap-1 py-0.5 text-right"
						type="button"
						on:click={() => setSortKey('updated_at')}
					>
						{$i18n.t('Updated at')}
						{#if sortKey === 'updated_at'}
							{#if sortDirection === 'asc'}
								<ChevronUp className="size-2" />
							{:else}
								<ChevronDown className="size-2" />
							{/if}
						{/if}
					</button>
				</div>

				<div class="grid gap-y-0.5">
					{#each filteredItems as skill (skill.id)}
						{@const writable = mayManageNativeSkill($user, skill)}
						<div
							id="skill-item-{skill.id}"
							class="flex min-h-8 w-full items-center gap-2 overflow-hidden rounded-xl px-2 py-1 text-left"
							role="group"
							aria-label={skill.name}
						>
							<div class="flex min-w-0 flex-1 items-center gap-1 overflow-hidden">
								<div class="flex min-w-0 flex-1 flex-col overflow-hidden">
									<div class="flex min-w-0 items-center gap-2 overflow-hidden">
										<div class="flex min-w-0 flex-1 items-center gap-2 overflow-hidden">
											<Tooltip content={skill.id} className="min-w-0" placement="top-start">
												<div
													class="truncate text-[0.8125rem] leading-5 text-gray-800 dark:text-gray-200"
												>
													{skill.name}
												</div>
											</Tooltip>

											<div
												class="min-w-0 max-w-[40%] shrink-0 truncate text-[0.6875rem] leading-5 text-gray-500"
											>
												/{skill.id}
											</div>

											<Tooltip
												content={dayjs((skill.updated_at ?? skill.created_at) * 1000).format(
													'LLLL'
												)}
											>
												<div
													class="shrink-0 truncate text-[0.6875rem] leading-5 text-gray-400 dark:text-gray-600"
												>
													{dayjs((skill.updated_at ?? skill.created_at) * 1000).fromNow()}
												</div>
											</Tooltip>

											{#if !skill.is_active}
												<Badge type="muted" content={$i18n.t('Inactive')} />
											{/if}

											{#if !writable}
												<Badge type="muted" content={$i18n.t('Read Only')} />
											{/if}
										</div>
									</div>

									{#if skill.description}
										<Tooltip content={skill.description} className="min-w-0" placement="top-start">
											<div
												class="mt-0.5 truncate text-[0.6875rem] leading-4 text-gray-400 dark:text-gray-600"
											>
												{skill.description}
											</div>
										</Tooltip>
									{/if}
								</div>
							</div>

							<div
								class="hidden max-w-44 shrink-0 self-center truncate text-right text-[0.6875rem] leading-5 text-gray-500 dark:text-gray-500 md:block"
							>
								<Tooltip
									content={skill?.user?.email ?? $i18n.t('Deleted User')}
									className="min-w-0"
									placement="top-start"
								>
									<div class="truncate">
										{capitalizeFirstLetter(
											skill?.user?.name ?? skill?.user?.email ?? $i18n.t('Deleted User')
										)}
									</div>
								</Tooltip>
							</div>

							{#if writable}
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
												goto(`/workspace/skills/edit?id=${encodeURIComponent(skill.id)}`)}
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
						</div>
					{/each}
				</div>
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
					<div class="text-center text-xs leading-5 text-gray-500">
						{$i18n.t('Try adjusting your search or filter to find what you are looking for.')}
					</div>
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
