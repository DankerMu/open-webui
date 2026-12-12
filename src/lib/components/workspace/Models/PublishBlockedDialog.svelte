<script lang="ts">
	import { getContext } from 'svelte';
	import type { Writable } from 'svelte/store';
	import type { i18n as i18nType } from 'i18next';

	import Modal from '$lib/components/common/Modal.svelte';
	import type { MissingEntry } from '$lib/utils/agent-publish';

	const i18n = getContext<Writable<i18nType>>('i18n');

	// The refusal's entries, in the server's order; the server's message is not shown.
	export let missing: MissingEntry[];
	export let onClose: () => void;
	// Names from the agent's own data, by id, for an entry the refusal leaves without a name.
	export let names: Record<string, string> = {};
	// Own keys only: an id such as `constructor` would otherwise read Object.prototype.
	$: named = (id: string) => (Object.hasOwn(names, id) ? names[id] : undefined);

	// Modal reports Escape and a backdrop mousedown only by setting the bound show to false.
	let show = true;
	$: if (!show) onClose();

	// Literal keys: the i18n parser reads literal arguments only.
	$: kinds = {
		llm: $i18n.t('LLM'),
		agent: $i18n.t('Agent'),
		skill: $i18n.t('Skill'),
		uploaded_skill: $i18n.t('Uploaded Skill'),
		knowledge: $i18n.t('Knowledge')
	};
	$: reasons = {
		unpublished: $i18n.t('Unpublished'),
		not_found: $i18n.t('Not found'),
		self: $i18n.t('Lists itself as a member')
	};
</script>

<Modal size="sm" bind:show>
	<div class="flex flex-col px-5 py-5">
		<div class="mb-2.5 text-base font-medium dark:text-gray-200">
			{$i18n.t('These must be public before this agent can be published')}
		</div>
		<ul data-cy="publish-blocked-list" class="flex flex-col gap-1.5 text-sm">
			{#each missing as entry}
				<li data-cy="publish-blocked-entry" class="flex items-center gap-2">
					<span data-cy="publish-blocked-kind" class="shrink-0 text-xs text-gray-500">
						{kinds[entry.kind]}
					</span>
					<span
						data-cy="publish-blocked-name"
						class="min-w-0 flex-1 break-words dark:text-gray-200"
					>
						{entry.name ?? named(entry.id) ?? entry.id}
					</span>
					<span data-cy="publish-blocked-reason" class="shrink-0 text-xs text-gray-500">
						{reasons[entry.reason]}
					</span>
				</li>
			{/each}
		</ul>
		<div class="mt-5 flex justify-end">
			<button
				data-cy="publish-blocked-close"
				type="button"
				class="rounded-full bg-gray-900 px-4 py-1.5 text-sm text-gray-100 transition hover:bg-gray-900/90 dark:bg-gray-100 dark:text-gray-800 dark:hover:bg-gray-100/90"
				on:click={() => (show = false)}
			>
				{$i18n.t('Close')}
			</button>
		</div>
	</div>
</Modal>
