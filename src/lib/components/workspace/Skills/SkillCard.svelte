<script lang="ts">
	import dayjs from 'dayjs';
	import relativeTime from 'dayjs/plugin/relativeTime';
	import { createEventDispatcher, getContext } from 'svelte';
	import type { Writable } from 'svelte/store';
	import type { i18n as I18n } from 'i18next';
	import type { SkillItem, SkillView } from '$lib/apis/skill-center';
	import BookOpen from '$lib/components/icons/BookOpen.svelte';
	import Terminal from '$lib/components/icons/Terminal.svelte';

	dayjs.extend(relativeTime);
	const i18n = getContext<Writable<I18n>>('i18n');
	export let item: SkillItem;
	export let view: SkillView;
	export let saving = false;
	const dispatch = createEventDispatcher<{ choice: void }>();

	$: label = item.display_name?.trim() || item.name;
	$: author = item.owner?.name || $i18n.t('Deleted User');
	$: description = item.description?.trim() || $i18n.t('No description');
	$: timestamp = dayjs(item.updated_at * 1000);
</script>

<div
	id="skill-item-{item.kind}-{item.key}"
	role="group"
	aria-label={label}
	class="flex min-w-0 flex-col gap-3 rounded-2xl border border-gray-200/80 bg-white p-4 text-sm dark:border-gray-800 dark:bg-gray-900"
>
	<div class="flex min-w-0 items-center gap-2.5">
		<div
			class="flex size-9 shrink-0 items-center justify-center rounded-xl {item.kind === 'native'
				? 'bg-indigo-50 text-indigo-600 dark:bg-indigo-500/15 dark:text-indigo-300'
				: 'bg-teal-50 text-teal-700 dark:bg-teal-500/15 dark:text-teal-300'}"
		>
			{#if item.kind === 'native'}
				<BookOpen className="size-5" strokeWidth="1.6" />
			{:else}
				<Terminal className="size-5" />
			{/if}
		</div>
		<div class="min-w-0 flex-1">
			<div class="truncate font-medium text-gray-900 dark:text-gray-100" title={label}>{label}</div>
			{#if item.kind === 'native' || item.display_name}
				<div class="truncate text-xs text-gray-500 dark:text-gray-400" title={item.key}>
					/{item.key}
				</div>
			{/if}
		</div>
		<span
			class="shrink-0 rounded-md bg-gray-100 px-1.5 py-0.5 text-xs text-gray-600 dark:bg-gray-800 dark:text-gray-300"
		>
			{item.kind === 'native' ? $i18n.t('Instruction skill') : $i18n.t('Script package')}
		</span>
	</div>
	<div class="min-h-10 flex-1 text-[0.8125rem] leading-5 text-gray-600 dark:text-gray-300">
		<p class="line-clamp-2 break-words" title={description}>{description}</p>
	</div>
	<div class="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-gray-500 dark:text-gray-400">
		<span class="max-w-[55%] truncate" title={author}>{author}</span>
		<span title={timestamp.format('LLLL')}>{timestamp.fromNow()}</span>
		{#if view === 'mine'}
			{#if item.owned}<span class="text-indigo-600 dark:text-indigo-300"
					>{$i18n.t('Created by me')}</span
				>{/if}
			{#if item.added}<span class="text-indigo-600 dark:text-indigo-300"
					>{$i18n.t('Added by me')}</span
				>{/if}
		{/if}
	</div>
	<div
		class="flex flex-wrap items-center justify-between gap-2 border-t border-gray-100 pt-3 dark:border-gray-800"
	>
		<div class="flex min-h-6 flex-wrap items-center gap-2 text-xs text-gray-500 dark:text-gray-400">
			<span
				class="inline-flex items-center gap-1.5 {item.enabled
					? 'text-emerald-700 dark:text-emerald-400'
					: ''}"
			>
				<span class="size-1.5 rounded-full {item.enabled ? 'bg-emerald-500' : 'bg-gray-400'}"
				></span>
				{item.enabled ? $i18n.t('Available') : $i18n.t('Unavailable')}
			</span>
			<span>{item.published ? $i18n.t('Published') : $i18n.t('Unpublished')}</span>
			{#if item.default_enabled && !item.owned}<span>{$i18n.t('Default')}</span>{/if}
			{#if item.kind === 'uploaded' && item.disabled}<span>{$i18n.t('Disabled')}</span>{/if}
			{#if item.kind === 'native' && !item.is_active}<span>{$i18n.t('Inactive')}</span>{/if}
			{#if !item.write_access}<span>{$i18n.t('Read Only')}</span>{/if}
		</div>
		<div class="ml-auto flex flex-wrap items-center justify-end gap-2">
			{#if item.added || !item.default_enabled}
				<button
					type="button"
					class="focus-ring rounded-lg px-3 py-1 text-xs font-medium transition disabled:opacity-50 {item.added
						? 'bg-gray-100 text-gray-700 hover:bg-gray-200 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-gray-700'
						: 'bg-gray-900 text-white hover:bg-gray-700 dark:bg-white dark:text-gray-900 dark:hover:bg-gray-200'}"
					disabled={saving}
					on:click={() => dispatch('choice')}
				>
					{item.added ? $i18n.t('Remove') : $i18n.t('Add')}
				</button>
			{/if}
			<slot />
		</div>
	</div>
</div>
