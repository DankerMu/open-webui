<script lang="ts">
	import { getContext } from 'svelte';
	import type { Writable } from 'svelte/store';
	import type { i18n as i18nType } from 'i18next';

	import type { SessionUser } from '$lib/stores';
	import Switch from '$lib/components/common/Switch.svelte';
	import {
		isPublished,
		keepsPublished,
		mayPublish,
		setPublished,
		type AccessGrant
	} from '$lib/utils/agent-publish';

	const i18n = getContext<Writable<i18nType>>('i18n');

	// The switch's only way to write: the editor binds these grants and saves them.
	export let grants: AccessGrant[];
	export let user: SessionUser | undefined;
	// The sentence about saving; a card, which has no save, passes false.
	export let note = true;

	$: on = isPublished(grants);
</script>

<!-- A caller who may not publish sees the switch only while it is on: once off, it is gone. -->
{#if on || mayPublish(user, 'model')}
	<div class="flex shrink-0 flex-col items-end gap-0.5">
		<div class="flex items-center gap-1.5 text-xs text-gray-700 dark:text-gray-300">
			<span>{$i18n.t('Publish')}</span>
			<Switch
				ariaLabel={$i18n.t('Publish')}
				state={on}
				on:change={(e) => (grants = setPublished(grants, e.detail))}
			/>
		</div>
		<!-- The server removes the wildcard grant from whatever such a caller saves. -->
		{#if note && !keepsPublished(user, 'model')}
			<p class="max-w-40 text-right text-[0.6875rem] leading-tight text-gray-500">
				{$i18n.t('You may not publish agents. Saving will unpublish this agent.')}
			</p>
		{/if}
	</div>
{/if}
