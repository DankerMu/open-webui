<script lang="ts">
	import { getContext, onDestroy } from 'svelte';
	import type { Writable } from 'svelte/store';
	import type { i18n as i18nType } from 'i18next';
	import { config, user, skills as cache } from '$lib/stores';
	import { getPrompts } from '$lib/apis/prompts';
	import { getNativeSkillMentions } from '$lib/apis/skill-center';
	import { workspaceFilesEnabled } from '$lib/apis/ocu';
	import type { OcuUserSkill } from '$lib/apis/ocu/skills';
	import { readOcuSkills } from '$lib/components/chat/ocu-skill-call';
	import Tooltip from '$lib/components/common/Tooltip.svelte';
	import ChatBubbleDotted from '$lib/components/icons/ChatBubbleDotted.svelte';
	import ChatBubbleDottedChecked from '$lib/components/icons/ChatBubbleDottedChecked.svelte';
	import Cube from '$lib/components/icons/Cube.svelte';
	import Knobs from '$lib/components/icons/Knobs.svelte';
	import Sparkles from '$lib/components/icons/Sparkles.svelte';

	const i18n: Writable<i18nType> = getContext('i18n');

	export let query = '';
	type Prompt = { command: string; name: string; content: string };
	type Native = Awaited<ReturnType<typeof getNativeSkillMentions>>[number];
	type Entry =
		| { type: 'command'; data: { id: string } }
		| { type: 'prompt'; data: Prompt }
		| { type: 'skill'; data: Native }
		| { type: 'ocu_skill'; data: OcuUserSkill };
	export let onSelect: (entry: Entry) => void;
	export let canCompact = false;
	export let compactDisabled = false;
	export let canStatus = false;
	export let canFork = false;
	export let forkDisabled = false;
	export let canTemporary = false;
	export let temporaryEnabled = false;
	export let contextPercent = 0;
	export let contextHasThreshold = false;

	export let filteredItems: Entry[] = [];
	const currentViewer = cache.bindViewer();
	const writes = cache.writes;
	let searchId = 0;
	let packageId = 0;
	let selected: Entry['data'] | undefined;
	let prompts: Prompt[] = [];
	let skills: Native[] = [];
	let userSkills: OcuUserSkill[] = [];
	let searchDebounceTimer: ReturnType<typeof setTimeout>;

	$: contextCirclePercent = contextHasThreshold
		? Math.min(Math.max(0, Math.round(contextPercent)), 100)
		: 0;
	$: contextCircleOffset = 50.27 * (1 - contextCirclePercent / 100);

	$: commandItems = [
		...(canTemporary && 'temporary'.startsWith(query.toLowerCase())
			? [{ type: 'command' as const, data: { id: 'temporary' } }]
			: []),
		...(canCompact && 'compact'.startsWith(query.toLowerCase())
			? [{ type: 'command' as const, data: { id: 'compact' } }]
			: []),
		...(canFork && 'fork'.startsWith(query.toLowerCase())
			? [{ type: 'command' as const, data: { id: 'fork' } }]
			: []),
		...(canStatus && 'status'.startsWith(query.toLowerCase())
			? [{ type: 'command' as const, data: { id: 'status' } }]
			: []),
		...('model'.startsWith(query.toLowerCase())
			? [{ type: 'command' as const, data: { id: 'model' } }]
			: []),
		...('settings'.startsWith(query.toLowerCase())
			? [{ type: 'command' as const, data: { id: 'settings' } }]
			: [])
	];

	$: filteredPrompts = prompts
		.filter((p) => p.command.toLowerCase().includes(query.toLowerCase()))
		.sort((a, b) => a.name.localeCompare(b.name));

	const shown = (s: OcuUserSkill) => s.display_name ?? s.name;
	$: ocuSkills = userSkills
		.filter(
			(s) =>
				s.enabled === true &&
				[s.name, shown(s)].some((n) => n.toLowerCase().includes(query.toLowerCase()))
		)
		.sort((a, b) => shown(a).localeCompare(shown(b)));

	$: filteredItems = [
		...commandItems,
		...filteredPrompts.map((data) => ({ type: 'prompt' as const, data })),
		...skills.map((data) => ({ type: 'skill' as const, data })),
		...ocuSkills.map((data) => ({ type: 'ocu_skill' as const, data }))
	];

	// Track the chosen row, not its offset. A native response can insert rows above a package.
	const position = (rows: Entry[], data: Entry['data'] | undefined) =>
		Math.max(
			0,
			rows.findIndex((row) => row.data === data)
		);
	$: selectedIdx = position(filteredItems, selected);
	$: search(query, !!$user && !$writes);
	$: loadPackages(!!$user && !$writes && workspaceFilesEnabled($config));

	function search(text: string, enabled: boolean) {
		const id = ++searchId;
		clearTimeout(searchDebounceTimer);
		selected = undefined;
		skills = [];
		prompts = [];
		if (!enabled || !currentViewer()) return;
		const current = () => id === searchId && currentViewer();
		searchDebounceTimer = setTimeout(async () => {
			if (!current()) return;
			// A slow or failed page must not block the other groups.
			getPrompts(localStorage.token)
				.catch(() => null)
				.then((templates) => {
					if (current() && Array.isArray(templates)) prompts = templates;
				});
			const native = await getNativeSkillMentions(localStorage.token, text).catch(() => []);
			if (current()) skills = native;
		}, 200);
	}

	// Filter the one readable listing locally across query changes. Tool rows need disabled names too.
	async function loadPackages(enabled: boolean) {
		const id = ++packageId;
		userSkills = [];
		if (!enabled || !currentViewer()) return;
		const rows = await readOcuSkills().catch(() => []);
		if (id === packageId && currentViewer()) userSkills = rows;
	}

	function retire() {
		search('', false);
		loadPackages(false);
	}

	onDestroy(retire);

	function move(step: number) {
		const index = position(filteredItems, selected);
		selected = filteredItems[index + step]?.data ?? filteredItems[index]?.data;
	}
	export const selectUp = () => move(-1);
	export const selectDown = () => move(1);

	export function select(item = filteredItems[position(filteredItems, selected)]) {
		if (!item || !filteredItems.some((row) => row.data === item.data)) return;
		if (item.type === 'command') {
			if (item.data.id === 'compact' && compactDisabled) return;
			if (item.data.id === 'fork' && forkDisabled) return;
		} else if (!currentViewer() || $writes) return;
		if (item.type === 'ocu_skill' && !workspaceFilesEnabled($config)) return;
		onSelect(item);
	}

	const escapeTooltipText = (value = '') =>
		String(value)
			.replaceAll('&', '&amp;')
			.replaceAll('<', '&lt;')
			.replaceAll('>', '&gt;')
			.replaceAll('"', '&quot;')
			.replaceAll("'", '&#39;');

	const getSkillTooltipContent = (skill: Native | OcuUserSkill) => {
		const name = escapeTooltipText(skill.name);
		const description = escapeTooltipText(skill.description ?? '');

		return `<div class="max-w-80 whitespace-normal text-left leading-snug">
			<span class="break-words font-normal">${name}</span>${description ? `: <span class="break-words opacity-80">${description}</span>` : ''}
		</div>`;
	};
</script>

<svelte:window on:storage={() => !currentViewer() && retire()} />

{#if commandItems.length > 0}
	<div class="app-muted mb-0.5 px-2 pt-1 pb-0.5 text-[0.625rem] leading-none">
		{$i18n.t('Commands')}
	</div>

	{#each commandItems as item, commandIdx}
		{#if item.data.id === 'temporary'}
			<Tooltip content="Toggle temporary chat for this new chat." placement="top">
				<button
					type="button"
					aria-label="Temporary: toggle temporary chat for this new chat."
					class="slash-command-row flex items-center gap-2 w-full h-6 px-2 rounded-xl text-xs text-left transition-colors duration-75
						{commandIdx === selectedIdx ? 'app-interactive-active' : ''}"
					on:mousedown={(e) => e.preventDefault()}
					on:click={() => {
						onSelect(item);
					}}
					on:mouseenter={() => {
						selected = item.data;
					}}
					on:focus={() => {}}
					data-selected={commandIdx === selectedIdx}
				>
					<span class="app-icon-muted flex items-center justify-center w-4 shrink-0">
						{#if temporaryEnabled}
							<ChatBubbleDottedChecked className="size-3.5" strokeWidth="1.6" />
						{:else}
							<ChatBubbleDotted className="size-3.5" strokeWidth="1.6" />
						{/if}
					</span>
					<span class="flex-1 min-w-0 flex items-baseline gap-1.5 overflow-hidden">
						<span class="truncate">Temporary</span>
						<span class="app-muted text-[0.625rem] truncate shrink-0">
							{temporaryEnabled ? 'On' : 'Off'}
						</span>
					</span>
				</button>
			</Tooltip>
		{:else if item.data.id === 'compact'}
			<Tooltip content="Shorten older messages so this chat can keep going." placement="top">
				<button
					type="button"
					aria-label="Compact: shorten older messages so this chat can keep going."
					class="slash-command-row flex items-center gap-2 w-full h-6 px-2 rounded-xl text-xs text-left transition-colors duration-75
						{commandIdx === selectedIdx ? 'app-interactive-active' : ''} disabled:opacity-50"
					disabled={compactDisabled}
					on:mousedown={(e) => e.preventDefault()}
					on:click={() => {
						if (!compactDisabled) {
							onSelect(item);
						}
					}}
					on:mouseenter={() => {
						selected = item.data;
					}}
					on:focus={() => {}}
					data-selected={commandIdx === selectedIdx}
				>
					<span class="app-icon-muted flex items-center justify-center w-4 shrink-0">
						{#if contextHasThreshold}
							<svg class="size-3.5 -rotate-90" viewBox="0 0 20 20" aria-hidden="true">
								<circle
									cx="10"
									cy="10"
									r="8"
									fill="none"
									stroke="currentColor"
									stroke-width="2"
									class="opacity-20"
								/>
								<circle
									cx="10"
									cy="10"
									r="8"
									fill="none"
									stroke="currentColor"
									stroke-width="2"
									stroke-linecap="round"
									stroke-dasharray="50.27"
									style={`stroke-dashoffset: ${contextCircleOffset};`}
								/>
							</svg>
						{/if}
					</span>
					<span class="flex-1 min-w-0 flex items-baseline gap-1.5 overflow-hidden">
						<span class="truncate">Compact</span>
						{#if contextHasThreshold}
							<span class="app-muted text-[0.625rem] truncate shrink-0">
								{contextCirclePercent}% full
							</span>
						{/if}
					</span>
				</button>
			</Tooltip>
		{:else if item.data.id === 'fork'}
			<Tooltip content="Fork the current chat branch into a new chat." placement="top">
				<button
					type="button"
					aria-label="Fork: fork the current chat branch into a new chat."
					class="slash-command-row flex items-center gap-2 w-full h-6 px-2 rounded-xl text-xs text-left transition-colors duration-75
						{commandIdx === selectedIdx ? 'app-interactive-active' : ''} disabled:opacity-50"
					disabled={forkDisabled}
					on:mousedown={(e) => e.preventDefault()}
					on:click={() => {
						if (!forkDisabled) {
							onSelect(item);
						}
					}}
					on:mouseenter={() => {
						selected = item.data;
					}}
					on:focus={() => {}}
					data-selected={commandIdx === selectedIdx}
				>
					<span class="app-icon-muted flex items-center justify-center w-4 shrink-0">
						<svg
							class="size-3.5"
							viewBox="0 0 24 24"
							fill="none"
							stroke="currentColor"
							stroke-width="1.8"
							stroke-linecap="round"
							stroke-linejoin="round"
							aria-hidden="true"
						>
							<path d="M4 12H9" />
							<path d="M9 12C12.5 12 12.5 7 16 7H20" />
							<path d="M17 4L20 7L17 10" />
							<path d="M9 12C12.5 12 12.5 17 16 17H20" />
							<path d="M17 14L20 17L17 20" />
						</svg>
					</span>
					<span class="flex-1 min-w-0 flex items-baseline gap-1.5 overflow-hidden">
						<span class="truncate">Fork</span>
						<span class="app-muted text-[0.625rem] truncate shrink-0">Current branch</span>
					</span>
				</button>
			</Tooltip>
		{:else if item.data.id === 'status'}
			<Tooltip content="Check what is running in this chat." placement="top">
				<button
					type="button"
					aria-label="Status: check what is running in this chat."
					class="slash-command-row flex items-center gap-2 w-full h-6 px-2 rounded-xl text-xs text-left transition-colors duration-75
						{commandIdx === selectedIdx ? 'app-interactive-active' : ''}"
					on:mousedown={(e) => e.preventDefault()}
					on:click={() => {
						onSelect(item);
					}}
					on:mouseenter={() => {
						selected = item.data;
					}}
					on:focus={() => {}}
					data-selected={commandIdx === selectedIdx}
				>
					<span class="app-icon-muted flex items-center justify-center w-4 shrink-0">
						<svg
							class="size-3.5"
							viewBox="0 0 24 24"
							fill="none"
							stroke="currentColor"
							stroke-width="1.75"
							stroke-linecap="round"
							stroke-linejoin="round"
							aria-hidden="true"
						>
							<path d="M12 14l4-4" />
							<path d="M3.34 19a10 10 0 1 1 17.32 0" />
						</svg>
					</span>
					<span class="flex-1 min-w-0 flex items-baseline gap-1.5 overflow-hidden">
						<span class="truncate">Status</span>
						<span class="app-muted text-[0.625rem] truncate shrink-0">
							Check what is running in this chat.
						</span>
					</span>
				</button>
			</Tooltip>
		{:else if item.data.id === 'model'}
			<Tooltip content="Show or switch the current model." placement="top">
				<button
					type="button"
					aria-label="Model: show or switch the current model."
					class="slash-command-row flex items-center gap-2 w-full h-6 px-2 rounded-xl text-xs text-left transition-colors duration-75
						{commandIdx === selectedIdx ? 'app-interactive-active' : ''}"
					on:mousedown={(e) => e.preventDefault()}
					on:click={() => {
						onSelect(item);
					}}
					on:mouseenter={() => {
						selected = item.data;
					}}
					on:focus={() => {}}
					data-selected={commandIdx === selectedIdx}
				>
					<span class="app-icon-muted flex items-center justify-center w-4 shrink-0">
						<Sparkles className="size-3.5" />
					</span>
					<span class="flex-1 min-w-0 flex items-baseline gap-1.5 overflow-hidden">
						<span class="truncate">Model</span>
						<span class="app-muted text-[0.625rem] truncate shrink-0">/model</span>
					</span>
				</button>
			</Tooltip>
		{:else if item.data.id === 'settings'}
			<Tooltip content="Open settings." placement="top">
				<button
					type="button"
					aria-label="Settings: open settings."
					class="slash-command-row flex items-center gap-2 w-full h-6 px-2 rounded-xl text-xs text-left transition-colors duration-75
						{commandIdx === selectedIdx ? 'app-interactive-active' : ''}"
					on:mousedown={(e) => e.preventDefault()}
					on:click={() => {
						onSelect(item);
					}}
					on:mouseenter={() => {
						selected = item.data;
					}}
					on:focus={() => {}}
					data-selected={commandIdx === selectedIdx}
				>
					<span class="app-icon-muted flex items-center justify-center w-4 shrink-0">
						<Knobs className="size-3.5" />
					</span>
					<span class="flex-1 min-w-0 flex items-baseline gap-1.5 overflow-hidden">
						<span class="truncate">Settings</span>
						<span class="app-muted text-[0.625rem] truncate shrink-0">/settings</span>
					</span>
				</button>
			</Tooltip>
		{/if}
	{/each}
{/if}

{#if filteredPrompts.length > 0}
	<div class="px-2 py-1 text-[0.6875rem] text-gray-500 dark:text-gray-400">
		{$i18n.t('Prompts')}
	</div>

	{#each filteredPrompts as promptItem, promptIdx}
		{@const itemIdx = commandItems.length + promptIdx}
		<Tooltip content={promptItem.name} placement="top-start">
			<button
				class="flex h-[1.6875rem] w-full items-center gap-1.5 rounded-xl px-2 text-left text-[0.8125rem] hover:bg-gray-50/40 dark:hover:bg-gray-800/40 {itemIdx ===
				selectedIdx
					? 'bg-gray-50/40 dark:bg-gray-800/40 selected-command-option-button'
					: ''}"
				type="button"
				on:click={() => {
					select({ type: 'prompt', data: promptItem });
				}}
				on:mousemove={() => {
					selected = promptItem;
				}}
				on:focus={() => {}}
				data-selected={itemIdx === selectedIdx}
			>
				<span class="shrink-0 font-normal text-black dark:text-gray-100">
					{promptItem.command}
				</span>

				<span class="min-w-0 truncate text-xs text-gray-500 dark:text-gray-400">
					{promptItem.name}
				</span>
			</button>
		</Tooltip>
	{/each}
{/if}

{#if skills.length > 0}
	<div class="px-2 py-1 text-[0.6875rem] text-gray-500 dark:text-gray-400">
		{$i18n.t('Skills')}
	</div>

	{#each skills as skill, skillIdx (skill.id)}
		{@const itemIdx = commandItems.length + filteredPrompts.length + skillIdx}
		<Tooltip
			content={getSkillTooltipContent(skill)}
			placement="top-start"
			tippyOptions={{ maxWidth: '20rem' }}
		>
			<button
				class="flex h-[1.6875rem] w-full items-center rounded-xl px-2 text-left text-[0.8125rem] hover:bg-gray-50/40 dark:hover:bg-gray-800/40 {itemIdx ===
				selectedIdx
					? 'bg-gray-50/40 dark:bg-gray-800/40 selected-command-option-button'
					: ''}"
				type="button"
				on:click={() => {
					select({ type: 'skill', data: skill });
				}}
				on:mousemove={() => {
					selected = skill;
				}}
				on:focus={() => {}}
				data-selected={itemIdx === selectedIdx}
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

{#if ocuSkills.length > 0}
	<div data-cy="ocu-skills-slash-group">
		<div class="px-2 py-1 text-[0.6875rem] text-gray-500 dark:text-gray-400">
			{$i18n.t('Workspace Skills')}
		</div>

		{#each ocuSkills as skill, ocuIdx (skill.name)}
			{@const itemIdx = commandItems.length + filteredPrompts.length + skills.length + ocuIdx}
			<Tooltip
				content={getSkillTooltipContent(skill)}
				placement="top-start"
				tippyOptions={{ maxWidth: '20rem' }}
			>
				<button
					data-cy="ocu-skills-slash-{skill.name}"
					class="flex h-[1.6875rem] w-full items-center gap-2 rounded-xl px-2 text-left text-[0.8125rem] text-black hover:bg-gray-50/40 dark:text-gray-100 dark:hover:bg-gray-800/40 {itemIdx ===
					selectedIdx
						? 'bg-gray-50/40 dark:bg-gray-800/40 selected-command-option-button'
						: ''}"
					type="button"
					on:click={() => select({ type: 'ocu_skill', data: skill })}
					on:mousemove={() => (selected = skill)}
					data-selected={itemIdx === selectedIdx}
				>
					<Cube className="size-3.5 shrink-0" />
					<span class="truncate">{shown(skill)}</span>
					{#if skill.display_name}
						<span
							data-cy="ocu-slash-skill-slug-{skill.name}"
							class="min-w-0 truncate text-xs text-gray-500 dark:text-gray-400"
						>
							{skill.name}
						</span>
					{/if}
				</button>
			</Tooltip>
		{/each}
	</div>
{/if}
