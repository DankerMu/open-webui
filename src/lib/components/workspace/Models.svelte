<script lang="ts">
	import { toast } from 'svelte-sonner';
	import Sortable from 'sortablejs';

	import { onMount, getContext, tick } from 'svelte';
	import type { Writable } from 'svelte/store';
	import type { i18n as i18nType } from 'i18next';
	import { goto } from '$app/navigation';
	const i18n = getContext<Writable<i18nType>>('i18n');

	import {
		WEBUI_NAME,
		config,
		mobile,
		models as _models,
		settings,
		workspaceActions,
		workspaceCounts
	} from '$lib/stores';
	import {
		deleteModelById,
		getModelItems as getWorkspaceModels,
		toggleModelById
	} from '$lib/apis/models';

	import { getModels } from '$lib/apis';
	import { getGroups } from '$lib/apis/groups';

	import GarbageBin from '../icons/GarbageBin.svelte';
	import Pencil from '../icons/Pencil.svelte';
	import ModelDeleteConfirmDialog from '../common/ConfirmDialog.svelte';
	import Tooltip from '../common/Tooltip.svelte';
	import Search from '../icons/Search.svelte';
	import Switch from '../common/Switch.svelte';
	import Spinner from '../common/Spinner.svelte';
	import XMark from '../icons/XMark.svelte';

	import Pagination from '../common/Pagination.svelte';
	import AgentCard from './Models/AgentCard.svelte';

	let loaded = false;

	let showModelDeleteConfirm = false;

	let selectedModel = null;

	let groupIds = [];

	let query = '';
	let viewOption = '';

	let page = 1;
	let models = null;
	let total = null;

	let searchDebounceTimer;

	$: if (loaded) {
		workspaceActions.set([
			{
				id: 'models-new',
				label: $i18n.t('Create'),
				href: '/workspace/models/create'
			}
		]);
	}

	$: if (loaded && page !== undefined && viewOption !== undefined) {
		getModelList();
	}

	const openModel = (model) => {
		if (model.write_access) {
			goto(`/workspace/models/edit?id=${encodeURIComponent(model.id)}`);
		}
	};

	const shouldIgnoreRowClick = (target: EventTarget | null) => {
		return target instanceof Element && !!target.closest('button, a, input, [role="menu"]');
	};

	const getModelList = async () => {
		if (!loaded) return;

		try {
			const res = await getWorkspaceModels(
				localStorage.token,
				query,
				viewOption,
				null,
				'updated_at',
				'desc',
				page
			).catch((error) => {
				toast.error(`${error}`);
				return null;
			});

			if (res) {
				models = res.items;
				total = res.total;
				workspaceCounts.update((counts) => ({ ...counts, models: total }));
			}
		} catch (err) {
			console.error(err);
		}
	};

	const deleteModelHandler = async (model) => {
		const res = await deleteModelById(localStorage.token, model.id).catch((e) => {
			toast.error(`${e}`);
			return null;
		});

		if (res) {
			toast.success($i18n.t(`Deleted {{name}}`, { name: model.id }));

			page = 1;
			getModelList();
		}

		await _models.set(
			await getModels(
				localStorage.token,
				$config?.features?.enable_direct_connections && ($settings?.directConnections ?? null)
			)
		);
	};

	onMount(async () => {
		page = 1;

		let groups = await getGroups(localStorage.token);
		groupIds = groups.map((group) => group.id);

		await tick();
		loaded = true;
	});
</script>

<svelte:head>
	<!-- LICENSE covers this Open WebUI browser-title identifier.
	Do not alter, remove, obscure, or replace it except as LICENSE permits:
	https://docs.openwebui.com/license. -->
	<title>
		{$i18n.t('Agent Center')} / {$WEBUI_NAME}
	</title>
</svelte:head>

{#if loaded}
	<ModelDeleteConfirmDialog
		bind:show={showModelDeleteConfirm}
		on:confirm={() => {
			deleteModelHandler(selectedModel);
		}}
	/>

	<div class="space-y-1">
		<div class="flex h-8 flex-1 items-center w-full gap-2">
			<div class="flex min-w-0 flex-1 items-center">
				<div class=" self-center ml-1 mr-3">
					<Search className="size-3.5" />
				</div>
				<input
					class=" w-full text-sm py-1 rounded-r-xl outline-hidden bg-transparent"
					bind:value={query}
					aria-label={$i18n.t('Search Agents')}
					placeholder={$i18n.t('Search Agents')}
					maxlength="500"
					on:input={() => {
						clearTimeout(searchDebounceTimer);
						searchDebounceTimer = setTimeout(() => {
							page = 1;
							getModelList();
						}, 300);
					}}
				/>

				{#if query}
					<div class="self-center pl-1.5 translate-y-[0.5px] rounded-l-xl bg-transparent">
						<button
							class="p-0.5 rounded-full hover:bg-gray-100 dark:hover:bg-gray-900 transition"
							aria-label={$i18n.t('Clear search')}
							on:click={() => {
								query = '';
								page = 1;
								getModelList();
							}}
						>
							<XMark className="size-3" strokeWidth="2" />
						</button>
					</div>
				{/if}
			</div>

			<div
				class="flex max-w-[60%] shrink-0 items-center gap-1 overflow-x-auto scrollbar-none"
				on:wheel={(e) => {
					if (e.deltaY !== 0) {
						e.preventDefault();
						e.currentTarget.scrollLeft += e.deltaY;
					}
				}}
			>
				<div
					class="flex w-fit gap-0.5 text-center text-sm rounded-full bg-transparent whitespace-nowrap"
					role="tablist"
				>
					{#each [['', $i18n.t('All')], ['created', $i18n.t('Mine')]] as [value, label]}
						<button
							type="button"
							role="tab"
							aria-selected={viewOption === value}
							class="rounded-full px-2.5 py-1 {viewOption === value
								? 'bg-gray-100 text-gray-900 dark:bg-gray-850 dark:text-gray-100'
								: 'text-gray-500 hover:text-gray-900 dark:hover:text-gray-100'}"
							on:click={() => ([viewOption, page] = [value, 1])}>{label}</button
						>
					{/each}
				</div>
			</div>
		</div>

		{#if models !== null}
			{#if (models ?? []).length !== 0}
				<div class="my-1" id="model-list">
					<div class="grid gap-y-0.5">
						{#each models as model (model.id)}
							<div
								class="group flex min-h-8 w-full items-center gap-2 overflow-hidden rounded-xl px-2 py-1 text-left {model.write_access
									? 'cursor-pointer'
									: ''}"
								id="model-item-{model.id}"
								role="button"
								tabindex={model.write_access ? 0 : -1}
								on:click={(e) => {
									if (shouldIgnoreRowClick(e.target)) return;
									openModel(model);
								}}
								on:keydown={(e) => {
									if (e.currentTarget !== e.target) return;
									if (e.key === 'Enter' || e.key === ' ') {
										e.preventDefault();
										openModel(model);
									}
								}}
							>
								<AgentCard {model}>
									<div class="ml-2 flex shrink-0 flex-row items-center self-center">
										<div class="flex shrink-0 flex-row items-center gap-1.5 self-center">
											{#if model.write_access}
												<Tooltip content={$i18n.t('Edit')}>
													<button
														class="flex size-6 items-center justify-center rounded-lg text-gray-400 transition dark:text-gray-500"
														type="button"
														aria-label={$i18n.t('Edit')}
														on:click={(e) => {
															e.preventDefault();
															e.stopPropagation();
															openModel(model);
														}}
													>
														<Pencil className="size-4" />
													</button>
												</Tooltip>

												<Tooltip content={$i18n.t('Delete')}>
													<button
														class="flex size-6 items-center justify-center rounded-lg text-gray-400 transition dark:text-gray-500"
														type="button"
														aria-label={$i18n.t('Delete')}
														on:click={(e) => {
															e.preventDefault();
															e.stopPropagation();
															selectedModel = model;
															showModelDeleteConfirm = true;
														}}
													>
														<GarbageBin className="size-4" />
													</button>
												</Tooltip>

												<button
													class="flex h-6 items-center"
													type="button"
													on:click={(e) => {
														e.stopPropagation();
														e.preventDefault();
													}}
												>
													<Tooltip
														content={model.is_active ? $i18n.t('Enabled') : $i18n.t('Disabled')}
													>
														<Switch
															bind:state={model.is_active}
															on:change={async () => {
																toggleModelById(localStorage.token, model.id);
																_models.set(
																	await getModels(
																		localStorage.token,
																		$config?.features?.enable_direct_connections &&
																			($settings?.directConnections ?? null)
																	)
																);
															}}
														/>
													</Tooltip>
												</button>
											{/if}
										</div>
									</div>
								</AgentCard>
							</div>
						{/each}
					</div>
				</div>

				{#if total > 30}
					<Pagination bind:page count={total} perPage={30} />
				{/if}
			{:else}
				<div class="flex w-full flex-col items-center justify-center py-16 pb-24">
					<div class="max-w-sm text-center text-gray-900 dark:text-gray-100">
						<div class="mb-1.5 text-sm">{$i18n.t('No agents found')}</div>
						<div class="text-center text-xs leading-5 text-gray-500">
							{$i18n.t('Try adjusting your search or filter to find what you are looking for.')}
						</div>
					</div>
				</div>
			{/if}
		{:else}
			<div class="w-full h-full flex justify-center items-center py-10">
				<Spinner className="size-4" />
			</div>
		{/if}
	</div>
{:else}
	<div class="w-full h-full flex justify-center items-center">
		<Spinner className="size-5" />
	</div>
{/if}
