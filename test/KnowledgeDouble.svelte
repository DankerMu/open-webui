<script lang="ts">
	// Stands in for Knowledge, which imports the file viewers and fetches on mount.
	export let selectedItems: Array<{ id: string; name?: string }> = [];
</script>

{#each selectedItems as item (item.id)}
	<button
		type="button"
		data-knowledge-double={item.id}
		on:click={() => (selectedItems = selectedItems.filter((other) => other.id !== item.id))}
		>{item.name}</button
	>
{/each}
