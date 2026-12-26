<script lang="ts">
	import { toast } from 'svelte-sonner';
	import { readNativeSkillFile } from '$lib/utils/skill-markdown';
	import {
		mayChangeSkillPublication,
		mayManageNativeSkill,
		mayManagePackage,
		mayManageSkills
	} from '$lib/utils/skill-management';

	import { onMount, getContext, onDestroy } from 'svelte';
	import type { Writable } from 'svelte/store';
	import type { i18n as I18n } from 'i18next';
	const i18n = getContext<Writable<I18n>>('i18n');

	import {
		WEBUI_NAME,
		config,
		user,
		skills as _skills,
		workspaceActions,
		skillTotal
	} from '$lib/stores';
	import { workspaceFilesEnabled } from '$lib/apis/ocu';
	import { goto } from '$app/navigation';
	import { deleteSkillById, toggleSkillById } from '$lib/apis/skills';
	import { downloadSkill } from '$lib/apis/ocu/skills';
	import {
		getSkillCenter,
		setSkillAddition,
		setSkillPublication,
		SKILLS_PER_PAGE,
		type SkillItem,
		type SkillView
	} from '$lib/apis/skill-center';

	import Tooltip from '../common/Tooltip.svelte';
	import DeleteConfirmDialog from '$lib/components/common/ConfirmDialog.svelte';
	import Pencil from '../icons/Pencil.svelte';
	import Download from '../icons/Download.svelte';
	import GarbageBin from '../icons/GarbageBin.svelte';
	import Search from '../icons/Search.svelte';
	import XMark from '../icons/XMark.svelte';
	import Spinner from '../common/Spinner.svelte';
	import SkillDisplayName from './Skills/SkillDisplayName.svelte';
	import Modal from '../common/Modal.svelte';
	import SkillCard from './Skills/SkillCard.svelte';
	import SkillUpload from './Skills/SkillUpload.svelte';
	import SkillAccess from './Skills/SkillAccess.svelte';
	import AccessButton from '../common/AccessButton.svelte';
	import Switch from '../common/Switch.svelte';
	import Pagination from '../common/Pagination.svelte';

	let editingLabel = false;
	let labelTarget: SkillItem;
	const labelWrites = _skills.labelWrites;
	let saving = false;
	let access: SkillAccess;
	$: admin = $user?.role === 'admin';
	$: packageAccess = admin && workspaceFilesEnabled($config);
	let downloading = false;
	let loaded = false;
	let retired = false;
	const currentViewer = _skills.bindViewer();
	const token = localStorage.token;

	let query = '';
	let searchDebounceTimer: ReturnType<typeof setTimeout> | undefined;
	let readSequence = 0;
	$: viewer = $user?.id;

	const views: SkillView[] = ['all', 'mine'];
	let view: SkillView = 'all';
	let selectedSkill: SkillItem | null = null;
	let showDeleteConfirm = false;

	let filteredItems: SkillItem[] | null = null;
	let total = 0;
	let loading = true;

	const perPage = SKILLS_PER_PAGE;
	let page = 1;

	// A storage notification can arrive after a queued click. Check at the
	// action boundary too, then let the existing login bootstrap verify the new session.
	const verifyViewer = () => {
		if (retired) return false;
		if (currentViewer()) return true;
		retired = true;
		loaded = false;
		readSequence++;
		clearTimeout(searchDebounceTimer);
		filteredItems = selectedSkill = null;
		showDeleteConfirm = false;
		workspaceActions.set([]);
		window.location.reload();
		return false;
	};

	$: if (loaded && verifyViewer()) {
		workspaceActions.set([
			{
				id: 'skills-new',
				label: $i18n.t('Create'),
				onClick: () => {
					if (verifyViewer()) return goto('/workspace/skills/create');
				},
				visible: mayManageSkills($user)
			}
		]);
	}

	const loadSkillItems = async () => {
		if (!loaded || !verifyViewer() || searchDebounceTimer !== undefined) return;

		const sequence = ++readSequence;
		loading = true;
		try {
			const res = await (view === 'all' && !query && page === 1
				? skillTotal.firstPage()
				: getSkillCenter(token, { view, query, page }));
			if (sequence !== readSequence || !verifyViewer()) return;
			// Even if the DELETE response never arrived, the new total identifies the last page.
			const lastPage = Math.max(1, Math.ceil(res.total / perPage));
			if (page > lastPage) {
				page = lastPage;
				return; // The reactive page change starts a new read. Keep old controls hidden.
			}
			filteredItems = res.items;
			total = res.total;
		} catch {
			if (sequence !== readSequence || !verifyViewer()) return;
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

	$: if (loaded && viewer && page && view) {
		loadSkillItems();
	}

	// A successful upload must not be hidden by the previous search or page.
	const showUploaded = () => {
		if (!verifyViewer()) return;
		clearTimeout(searchDebounceTimer);
		searchDebounceTimer = undefined;
		query = '';
		view = 'all';
		page = 1;
	};

	const reportFailure = (error: unknown) => {
		const message =
			error && typeof error === 'object' && 'message' in error ? error.message : error;
		toast.error(typeof message === 'string' ? message : $i18n.t('Something went wrong :/'));
	};

	const download = async (skill: SkillItem) => {
		if (!verifyViewer() || downloading || loading || saving || !filteredItems?.includes(skill))
			return;
		downloading = true;
		try {
			const file = await (skill.kind === 'uploaded'
				? downloadSkill(token, skill.key)
				: readNativeSkillFile(token, skill.key));
			if (!verifyViewer()) return;
			const link = document.createElement('a');
			link.href = URL.createObjectURL(file);
			try {
				link.download = file instanceof File ? file.name : 'SKILL.md';
				link.click();
			} finally {
				URL.revokeObjectURL(link.href);
			}
		} catch {
			if (verifyViewer()) toast.error($i18n.t('Download failed'));
		} finally {
			downloading = false;
		}
	};

	const manage = async (
		skill: SkillItem | null,
		action: 'toggle' | 'delete' | 'choice' | 'publish'
	) => {
		if (
			!skill ||
			!loaded ||
			!verifyViewer() ||
			saving ||
			loading ||
			!filteredItems?.includes(skill)
		)
			return;
		if (action === 'publish') {
			if (!mayChangeSkillPublication($user, skill)) return;
		} else if (
			action !== 'choice' &&
			(skill.kind !== 'native' || !skill.write_access || !mayManageNativeSkill($user, skill))
		)
			return;
		saving = true;
		const finish = _skills.beginWrite();
		try {
			if (action === 'publish') {
				await setSkillPublication(token, skill, !skill.published);
			} else if (action === 'choice') {
				await setSkillAddition(token, skill, !skill.added);
			} else if (action === 'toggle') {
				const updated = await toggleSkillById(token, skill.key);
				if (updated?.id !== skill.key || typeof updated.is_active !== 'boolean') {
					throw new Error($i18n.t('Something went wrong :/'));
				}
			} else {
				if ((await deleteSkillById(token, skill.key)) !== true) {
					throw new Error($i18n.t('Something went wrong :/'));
				}
				if (verifyViewer()) toast.success($i18n.t('Skill deleted successfully'));
			}
		} catch (error) {
			if (verifyViewer()) reportFailure(action === 'choice' || action === 'publish' ? null : error);
		} finally {
			const warm = finish();
			if (warm !== null) {
				skillTotal.refresh();
				await loadSkillItems();
				if (warm && verifyViewer()) {
					const status = await _skills.load();
					if (status === 'failed' && verifyViewer())
						toast.error($i18n.t('Something went wrong :/'));
				}
			}
			saving = false;
		}
	};

	// A write can finish after remounting, or in a settings overlay over this page.
	// Local writes start their own read synchronously after finish(). Otherwise
	// join the tab count's refresh, even when an access dialog is busy reading.
	onMount(() =>
		_skills.writes.subscribe((count) => {
			if (!verifyViewer() || count) return;
			if (!loaded) loaded = true;
			else {
				// Retire the card snapshot before the deferred read can expose a stale editor.
				loading = true;
				const before = readSequence;
				queueMicrotask(() => {
					if (before === readSequence) loadSkillItems();
				});
			}
		})
	);

	onDestroy(() => {
		retired = true;
		loaded = false;
		readSequence++;
		clearTimeout(searchDebounceTimer);
	});
</script>

<svelte:window on:storage={verifyViewer} on:focus={verifyViewer} on:pageshow={verifyViewer} />

<svelte:head>
	<!-- LICENSE covers this Open WebUI browser-title identifier.
	Do not alter, remove, obscure, or replace it except as LICENSE permits:
	https://docs.openwebui.com/license. -->
	<title>
		{$i18n.t('Skill Center')} / {$WEBUI_NAME}
	</title>
</svelte:head>

{#if loaded}
	{#if editingLabel && workspaceFilesEnabled($config) && mayManagePackage($user, labelTarget.owned)}
		<Modal size="sm" bind:show={editingLabel}>
			<div class="p-5">
				<div class="mb-4 flex items-center justify-between gap-2 text-sm font-medium">
					<span class="break-all">{$i18n.t('Display name')} · /{labelTarget.key}</span>
					<button
						type="button"
						aria-label={$i18n.t('Close')}
						on:click={() => (editingLabel = false)}><XMark className="size-4" /></button
					>
				</div>
				<SkillDisplayName
					name={labelTarget.key}
					displayName={labelTarget.display_name}
					owned={labelTarget.owned}
					saved={() => (editingLabel = false)}
				/>
			</div>
		</Modal>
	{/if}
	<SkillAccess bind:this={access} bind:busy={saving} refresh={loadSkillItems} />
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
			<SkillUpload bind:busy={saving} uploaded={showUploaded} />
			{#if packageAccess}
				<button
					type="button"
					class="focus-ring mr-3 shrink-0 rounded-lg px-2 py-1 text-sm hover:bg-gray-100 dark:hover:bg-gray-800"
					disabled={saving || !!$labelWrites}
					on:click={() => access.open()}
				>
					{$i18n.t('Manage')} · {$i18n.t('Script package')}
				</button>
			{/if}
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
					<SkillCard item={skill} {view} {saving} on:choice={() => manage(skill, 'choice')}>
						{#if admin && (skill.kind === 'native' || packageAccess)}
							<AccessButton
								disabled={saving}
								on:click={() =>
									access.open(skill, () => !loading && !!filteredItems?.includes(skill))}
							/>
						{/if}
						{#if mayChangeSkillPublication($user, skill)}
							<fieldset
								disabled={saving}
								class="flex items-center gap-1.5 text-xs disabled:opacity-60"
							>
								<span>{$i18n.t('Publish')}</span>
								<Switch
									ariaLabel={$i18n.t('Publish')}
									state={skill.published}
									on:change={() => manage(skill, 'publish')}
								/>
							</fieldset>
						{/if}
						<Tooltip content={$i18n.t('Download')}>
							<button
								type="button"
								class="focus-ring flex size-6 items-center justify-center rounded-lg text-gray-500 hover:bg-gray-100 disabled:opacity-50 dark:hover:bg-gray-800"
								aria-label={$i18n.t('Download')}
								disabled={saving || downloading}
								on:click={() => download(skill)}
							>
								<Download />
							</button>
						</Tooltip>
						{#if skill.kind === 'uploaded' && skill.write_access && workspaceFilesEnabled($config) && mayManagePackage($user, skill.owned)}
							<Tooltip content={$i18n.t('Display name')}>
								<button
									type="button"
									aria-label={$i18n.t('Display name')}
									disabled={saving || !!$labelWrites}
									class="focus-ring flex size-6 items-center justify-center rounded-lg text-gray-500 hover:bg-gray-100 disabled:opacity-50 dark:hover:bg-gray-800"
									on:click={() => {
										if (
											!verifyViewer() ||
											saving ||
											$labelWrites ||
											loading ||
											!filteredItems?.includes(skill)
										)
											return;
										labelTarget = skill;
										editingLabel = true;
									}}
								>
									<Pencil className="size-4" />
								</button>
							</Tooltip>
						{/if}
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
										on:click={() => {
											if (verifyViewer())
												goto(`/workspace/skills/edit?id=${encodeURIComponent(skill.key)}`);
										}}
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
											if (!verifyViewer()) return;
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
