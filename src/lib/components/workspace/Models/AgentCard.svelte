<script lang="ts">
	import dayjs from 'dayjs';
	import relativeTime from 'dayjs/plugin/relativeTime';
	import { getContext } from 'svelte';
	import type { Writable } from 'svelte/store';
	import type { i18n as i18nType } from 'i18next';

	import { WEBUI_API_BASE_URL } from '$lib/constants';
	import { capitalizeFirstLetter } from '$lib/utils';
	import type { AccessGrant } from '$lib/utils/agent-publish';
	import Badge from '$lib/components/common/Badge.svelte';
	import Tooltip from '$lib/components/common/Tooltip.svelte';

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
		meta: { description?: string | null; team?: { members?: string[] } };
	};
</script>

<!-- No root element: the page's entry is a flex row, and these blocks and the slot are its children. -->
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

<slot />
