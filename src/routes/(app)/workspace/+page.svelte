<script lang="ts">
	import { goto } from '$app/navigation';
	import { config, user } from '$lib/stores';
	import { workspaceLanding } from '$lib/utils/workspace-tabs';
	import { onMount } from 'svelte';

	onMount(() => {
		goto(workspaceLanding($user, $config), { replaceState: true });
	});
</script>
