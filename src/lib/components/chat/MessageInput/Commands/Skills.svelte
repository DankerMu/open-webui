<script lang="ts">
	import { getContext, onDestroy } from 'svelte';
	import { toast } from 'svelte-sonner';
	import { getUsableNativeSkills } from '$lib/apis/skill-center';
	import { skills, user } from '$lib/stores';
	import type { Writable } from 'svelte/store';
	import type { i18n as I18n } from 'i18next';
	import Tooltip from '$lib/components/common/Tooltip.svelte';
	import Cube from '$lib/components/icons/Cube.svelte';

	const i18n = getContext<Writable<I18n>>('i18n');
	const currentViewer = skills.bindViewer();
	const writes = skills.writes;
	type Mention = { id: string; name: string; description: string | null };

	export let query = '';
	export let onSelect: (event: { type: 'skill'; data: Mention }) => void;

	let selectedIdx = 0;
	export let filteredItems: Mention[] = [];

	let searchDebounceTimer: ReturnType<typeof setTimeout>;
	let requestId = 0;

	$: search(query, !!$user && !$writes);

	function clear() {
		requestId++;
		clearTimeout(searchDebounceTimer);
		filteredItems = [];
		selectedIdx = 0;
	}

	function search(text: string, enabled: boolean) {
		// Retire rows immediately, before the debounce interval can accept a stale Enter.
		clear();
		if (!enabled || !currentViewer()) return;
		const id = requestId;
		const current = () => id === requestId && currentViewer();
		searchDebounceTimer = setTimeout(async () => {
			if (!current()) return;
			try {
				const rows = await getUsableNativeSkills(localStorage.token, text.trim());
				if (current())
					filteredItems = rows.map(({ key, name, description }) => ({
						id: key,
						name,
						description
					}));
			} catch {
				if (current()) toast.error($i18n.t('Something went wrong :/'));
			}
		}, 200);
	}

	onDestroy(clear);

	export const selectUp = () => {
		selectedIdx = Math.max(0, selectedIdx - 1);
	};

	export const selectDown = () => {
		if (selectedIdx + 1 < filteredItems.length) selectedIdx++;
	};

	export const select = (skill = filteredItems[selectedIdx]) => {
		if ($writes || !currentViewer() || !filteredItems.includes(skill)) return;
		onSelect({ type: 'skill', data: skill });
	};

	const escapeTooltipText = (value = '') =>
		String(value)
			.replaceAll('&', '&amp;')
			.replaceAll('<', '&lt;')
			.replaceAll('>', '&gt;')
			.replaceAll('"', '&quot;')
			.replaceAll("'", '&#39;');

	const getTooltipContent = (skill: Mention) => {
		const name = escapeTooltipText(skill.name);
		const description = escapeTooltipText(skill.description ?? '');

		return `<div class="max-w-80 whitespace-normal text-left leading-snug">
			<span class="break-words font-normal">${name}</span>${description ? `: <span class="break-words opacity-80">${description}</span>` : ''}
		</div>`;
	};
</script>

<svelte:window on:storage={() => !currentViewer() && clear()} />

<div class="px-2 py-1 text-[0.6875rem] text-gray-500 dark:text-gray-400">
	{$i18n.t('Skills')}
</div>

{#if filteredItems.length > 0}
	{#each filteredItems as skill, skillIdx (skill.id)}
		<Tooltip
			content={getTooltipContent(skill)}
			placement="top-start"
			tippyOptions={{ maxWidth: '20rem' }}
		>
			<button
				class="flex h-[1.6875rem] w-full items-center rounded-xl px-2 text-left text-[0.8125rem] hover:bg-gray-50/40 dark:hover:bg-gray-800/40 {skillIdx ===
				selectedIdx
					? 'bg-gray-50/40 dark:bg-gray-800/40 selected-command-option-button'
					: ''}"
				type="button"
				on:click={() => select(skill)}
				on:mousemove={() => {
					selectedIdx = skillIdx;
				}}
				on:focus={() => {}}
				data-selected={skillIdx === selectedIdx}
			>
				<div class="flex w-full min-w-0 items-center text-black dark:text-gray-100">
					<div class="mr-2 flex size-4.5 shrink-0 items-center justify-center">
						<Cube className="size-3.5" />
					</div>
					<div class="truncate min-w-0 flex-1">
						{skill.name}
					</div>
					<div class="ml-2 max-w-24 shrink-0 truncate text-xs text-gray-500 dark:text-gray-400">
						{skill.id}
					</div>
				</div>
			</button>
		</Tooltip>
	{/each}
{/if}
