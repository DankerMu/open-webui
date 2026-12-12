<script lang="ts">
	import dayjs from 'dayjs';
	import relativeTime from 'dayjs/plugin/relativeTime';
	import { getContext } from 'svelte';
	import type { Writable } from 'svelte/store';
	import type { i18n as i18nType } from 'i18next';

	import { WEBUI_API_BASE_URL } from '$lib/constants';
	import { capitalizeFirstLetter } from '$lib/utils';
	import { modelKind } from '$lib/utils/agent-kind';
	import { isPublished, type AccessGrant } from '$lib/utils/agent-publish';
	import { user } from '$lib/stores';
	import PublishSwitch from './PublishSwitch.svelte';
	import Badge from '$lib/components/common/Badge.svelte';
	import Switch from '$lib/components/common/Switch.svelte';
	import Tooltip from '$lib/components/common/Tooltip.svelte';
	import GarbageBin from '$lib/components/icons/GarbageBin.svelte';
	import Pencil from '$lib/components/icons/Pencil.svelte';

	const i18n = getContext<Writable<i18nType>>('i18n');
	dayjs.extend(relativeTime);

	// One entry of GET /api/v1/models/list, as the agent center lists it.
	export let model: {
		id: string;
		name: string;
		is_active: boolean;
		write_access: boolean;
		updated_at: number;
		base_model_id: string | null;
		user: { name: string; email: string } | null;
		access_grants: AccessGrant[];
		meta: { description?: string | null; team?: { members?: string[] }; knowledge?: unknown };
	};
	// The page acts on the agent; the card writes nothing into `model`.
	export let onEdit: () => void;
	export let onDelete: () => void;
	export let onActiveChange: (isActive: boolean) => void;
	export let onPublishChange: (published: boolean) => void;
	// The page's toggle is under way: the fieldset stops a pointer, not a key on a focused switch.
	export let publishBusy = false;

	// The chat selector's kind badge (ModelItem.svelte), worn by the badge and both marks.
	const markClass =
		'shrink-0 rounded-sm bg-gray-500/20 px-1 text-[0.6875rem] font-normal text-gray-700 dark:text-gray-200';
	$: kind = modelKind({ preset: true, info: model });
	$: members = model.meta?.team?.members ?? [];
	// The switch writes this copy; the row passed again resets it, so a report is made once.
	$: grants = model.access_grants ?? [];
	$: if (isPublished(grants) !== isPublished(model.access_grants ?? []))
		onPublishChange(isPublished(grants));
</script>

<!-- No root element: the page's entry is a flex row, and these four blocks are its children. -->
<div class="mr-1 shrink-0 self-center">
	<div class="{model.is_active ? '' : 'opacity-50 dark:opacity-50'} bg-transparent">
		<img
			src={`${WEBUI_API_BASE_URL}/models/model/profile/image?id=${model.id}&lang=${$i18n.language}`}
			alt=""
			class="size-7 rounded-lg object-cover"
			loading="lazy"
			decoding="async"
			on:error={(e) => {
				// LICENSE covers this Open WebUI fallback logo.
				// Do not alter, remove, obscure, or replace it except as LICENSE permits:
				// https://docs.openwebui.com/license.
				e.target.src = '/favicon.png';
			}}
		/>
	</div>
</div>

<div class="flex min-w-0 flex-1 items-center gap-1 overflow-hidden">
	<div class="flex min-w-0 flex-1 flex-col overflow-hidden">
		<div class="flex min-w-0 items-center gap-2 overflow-hidden">
			<div class="flex min-w-0 flex-1 items-center gap-2 overflow-hidden">
				<Tooltip content={model.name} className="min-w-0" placement="top-start">
					<div class="block truncate text-[0.8125rem] leading-5 text-gray-800 dark:text-gray-200">
						{model.name}
					</div>
				</Tooltip>

				<span data-cy="model-kind-badge" class={markClass}>
					{kind === 'team' ? $i18n.t('Team') : $i18n.t('Agent')}
				</span>
				{#if !isPublished(model.access_grants ?? [])}
					<span data-cy="agent-card-unpublished" class={markClass}>{$i18n.t('Unpublished')}</span>
				{/if}
				{#if !model.is_active}
					<span data-cy="agent-card-disabled" class={markClass}>{$i18n.t('Disabled')}</span>
				{/if}
				{#if kind === 'team'}
					<!-- Stored ids may repeat: the each block has no key. -->
					<div data-cy="agent-card-members" class="flex shrink-0 items-center -space-x-1">
						{#each members.slice(0, 5) as member}
							<img
								data-cy="agent-card-member"
								src={`${WEBUI_API_BASE_URL}/models/model/profile/image?id=${encodeURIComponent(member)}&lang=${$i18n.language}`}
								alt=""
								class="size-4 rounded-full object-cover ring-1 ring-white dark:ring-gray-900"
								loading="lazy"
								decoding="async"
							/>
						{/each}
					</div>
					{#if members.length > 5}
						<span data-cy="agent-card-members-rest" class="shrink-0 text-[0.6875rem] text-gray-500">
							+{members.length - 5}
						</span>
					{/if}
				{/if}

				<div
					class="hidden min-w-0 max-w-[40%] shrink-0 truncate text-[0.6875rem] leading-5 text-gray-500 sm:block"
				>
					{model.id}
				</div>

				<Tooltip content={dayjs(model.updated_at * 1000).format('LLLL')}>
					<div
						class="shrink-0 truncate text-[0.6875rem] leading-5 text-gray-400 dark:text-gray-600"
					>
						{dayjs(model.updated_at * 1000).fromNow()}
					</div>
				</Tooltip>

				{#if !model.write_access}
					<Badge type="muted" content={$i18n.t('Read Only')} />
				{/if}
			</div>
		</div>

		<Tooltip
			content={(model?.meta?.description ?? '').trim() || $i18n.t('No description')}
			className="min-w-0"
			placement="top-start"
		>
			<div class="truncate text-[0.6875rem] leading-4 text-gray-400 dark:text-gray-600">
				{(model?.meta?.description ?? '').trim() || $i18n.t('No description')}
			</div>
		</Tooltip>
	</div>
</div>

<div
	class="hidden max-w-44 shrink-0 self-center truncate text-right text-[0.6875rem] leading-5 text-gray-500 dark:text-gray-500 md:block"
>
	<Tooltip
		content={model?.user?.email ?? $i18n.t('Deleted User')}
		className="min-w-0"
		placement="top-start"
	>
		<div class="truncate">
			{capitalizeFirstLetter(model?.user?.name ?? model?.user?.email ?? $i18n.t('Deleted User'))}
		</div>
	</Tooltip>
</div>

<div class="ml-2 flex shrink-0 items-center gap-1.5 self-center">
	{#if model.is_active}
		<a
			href={`/?models=${encodeURIComponent(model.id)}`}
			class="shrink-0 text-[0.6875rem] leading-5 text-gray-500 hover:underline"
			>{$i18n.t('Summon')}</a
		>
	{/if}
	{#if model.write_access}
		<Tooltip content={$i18n.t('Edit')}>
			<button
				class="flex size-6 items-center justify-center rounded-lg text-gray-400 transition dark:text-gray-500"
				type="button"
				aria-label={$i18n.t('Edit')}
				on:click={onEdit}
			>
				<Pencil className="size-4" />
			</button>
		</Tooltip>

		<Tooltip content={$i18n.t('Delete')}>
			<button
				class="flex size-6 items-center justify-center rounded-lg text-gray-400 transition dark:text-gray-500"
				type="button"
				aria-label={$i18n.t('Delete')}
				on:click={onDelete}
			>
				<GarbageBin className="size-4" />
			</button>
		</Tooltip>

		<fieldset disabled={publishBusy} class="contents">
			<PublishSwitch bind:grants user={$user} note={false} />
		</fieldset>

		<Tooltip content={model.is_active ? $i18n.t('Enabled') : $i18n.t('Disabled')}>
			<Switch state={model.is_active} on:change={(e) => onActiveChange(e.detail)} />
		</Tooltip>
	{/if}
</div>
