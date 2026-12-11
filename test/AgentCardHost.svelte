<script lang="ts">
	// Fills the card's default slot, as the agent center page fills it with its controls.
	import type { ComponentProps } from 'svelte';
	import AgentCard from '$lib/components/workspace/Models/AgentCard.svelte';

	export let model: ComponentProps<typeof AgentCard>['model'];
</script>

<AgentCard {model}><button type="button">slot control</button></AgentCard>
