<script lang="ts">
	import { toast } from 'svelte-sonner';

	import { onDestroy, onMount, getContext, tick, type ComponentProps } from 'svelte';
	import type { Writable } from 'svelte/store';
	import type { i18n as i18nType } from 'i18next';
	import { goto } from '$app/navigation';
	const i18n = getContext<Writable<i18nType>>('i18n');

	import {
		WEBUI_NAME,
		config,
		models as _models,
		settings,
		workspaceActions,
		workspaceCounts
	} from '$lib/stores';
	import {
		deleteModelById,
		getModelItems as getWorkspaceModels,
		toggleModelById,
		updateModelAccessGrants
	} from '$lib/apis/models';
	import { getErrorMessage } from '$lib/apis/openai';
	import { setPublished } from '$lib/utils/agent-publish';

	import { getModels } from '$lib/apis';

	import ModelDeleteConfirmDialog from '../common/ConfirmDialog.svelte';
	import Search from '../icons/Search.svelte';
	import Spinner from '../common/Spinner.svelte';
	import XMark from '../icons/XMark.svelte';

	import Pagination from '../common/Pagination.svelte';
	import AgentCard from './Models/AgentCard.svelte';
	import AgentPublishFlow from './Models/AgentPublishFlow.svelte';

	let loaded = false;

	let showModelDeleteConfirm = false;

	let selectedModel = null;

	let query = '';
	let viewOption = '';

	let page = 1;
	let models: ComponentProps<typeof AgentCard>['model'][] | null = null;
	let total = null;

	let searchDebounceTimer: ReturnType<typeof setTimeout> | undefined;
	// Numbers the list requests: only the latest one's answer is applied (#1122).
	let listRequest = 0;
	// Counts the list answers applied: a failed toggle checks it against its click (#1170).
	let listApplied = 0;

	let publishFlow: AgentPublishFlow;
	// One flow instance holds one pending outcome: one toggle of the page at a time.
	let publishing = false;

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

	// The card shows 已禁用 and drops 召唤 at once; the list is not read again. The endpoint flips
	// the stored value, so a failure inverts the card: each one undoes its own pending click (#1135),
	// unless a list answer applied since the click already holds the stored value (#1170).
	const toggleAgent = async (model: { id: string }, isActive: boolean) => {
		const appliedAtClick = listApplied;
		if (models) models = models.map((m) => (m.id === model.id ? { ...m, is_active: isActive } : m));
		try {
			await toggleModelById(localStorage.token, model.id);
		} catch (error) {
			toast.error(getErrorMessage(error));
			if (models && listApplied === appliedAtClick)
				models = models.map((m) => (m.id === model.id ? { ...m, is_active: !m.is_active } : m));
		}
		_models.set(
			await getModels(
				localStorage.token,
				$config?.features?.enable_direct_connections && ($settings?.directConnections ?? null)
			)
		);
	};

	// Every end passes the row again: with the answer's grants (the server drops the wildcard of a
	// caller who may not publish, with 200), or unchanged, which returns the switch.
	const publishAgent = async (model: NonNullable<typeof models>[number], published: boolean) => {
		let stored: { access_grants?: typeof model.access_grants } | undefined;
		// A key on a focused switch passes the fieldset; a second run would overwrite the first.
		if (!publishing) {
			publishing = true;
			try {
				stored = await publishFlow.run(
					(confirm) =>
						updateModelAccessGrants(
							localStorage.token,
							model.id,
							model.name,
							setPublished(model.access_grants ?? [], published),
							confirm
						),
					model.meta?.knowledge
				);
			} catch (e) {
				// A refusal after agreement is rethrown as an object.
				toast.error(getErrorMessage(e));
			} finally {
				publishing = false;
			}
		}
		if (models)
			models = models.map((m) =>
				m.id === model.id ? { ...m, access_grants: stored?.access_grants ?? m.access_grants } : m
			);
	};

	const getModelList = async () => {
		if (!loaded) return;
		const sent = ++listRequest;
		// The request's own filters: `query` follows the input while the answer is on its way.
		const unfiltered = query === '' && viewOption === '';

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

			if (res && sent === listRequest) {
				listApplied++;
				models = res.items;
				total = res.total;
				// The tab counts the unfiltered list only (#1127).
				if (unfiltered) workspaceCounts.update((counts) => ({ ...counts, models: total }));
			}
		} catch (err) {
			console.error(err);
		}
	};

	// Assigned only in the script, the timer is a plain variable: the destroy hook reads it at once.
	const searchAfterPause = () => {
		clearTimeout(searchDebounceTimer);
		searchDebounceTimer = setTimeout(() => {
			page = 1;
			getModelList();
		}, 300);
	};

	// Through the flow under the switches' flag: a delete confirmed while a run is pending is dropped.
	const deleteModelHandler = async (model) => {
		let res;
		if (!publishing) {
			publishing = true;
			try {
				res = await publishFlow.run(
					(confirm) => deleteModelById(localStorage.token, model.id, confirm),
					[],
					undefined,
					'delete'
				);
			} catch (e) {
				toast.error(getErrorMessage(e));
			} finally {
				publishing = false;
			}
		}

		// A decline resolves undefined: the list stays as it is.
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

		await tick();
		loaded = true;
	});

	onDestroy(() => clearTimeout(searchDebounceTimer));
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
	<AgentPublishFlow bind:this={publishFlow} />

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
					on:input={searchAfterPause}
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
								class="group flex min-h-8 w-full items-center gap-2 overflow-hidden rounded-xl px-2 py-1 text-left"
								id="model-item-{model.id}"
							>
								<AgentCard
									{model}
									onEdit={() => openModel(model)}
									onDelete={() => {
										selectedModel = model;
										showModelDeleteConfirm = true;
									}}
									onActiveChange={(isActive) => toggleAgent(model, isActive)}
									publishBusy={publishing}
									onPublishChange={(published) => publishAgent(model, published)}
								/>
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
