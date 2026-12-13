<script lang="ts">
	import { getContext } from 'svelte';
	import type { Writable } from 'svelte/store';
	import type { i18n as i18nType } from 'i18next';

	const i18n = getContext<Writable<i18nType>>('i18n');

	// The kind of a model-list entry (modelKind, $lib/utils/agent-kind); an LLM wears no badge.
	export let kind: 'agent' | 'team' | 'llm' | null;
</script>

{#if kind === 'agent' || kind === 'team'}
	<span
		data-cy="model-kind-badge"
		class="shrink-0 rounded-sm bg-gray-500/20 px-1 text-[0.6875rem] font-normal text-gray-700 dark:text-gray-200"
		>{kind === 'team' ? $i18n.t('Team') : $i18n.t('Agent')}</span
	>
{/if}
