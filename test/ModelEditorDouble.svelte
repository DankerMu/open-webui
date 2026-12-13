<script context="module" lang="ts">
	// The pages' handler: the edit page reads `confirm`, the create page ignores it.
	type Submit = (info: object, confirm?: boolean) => Promise<unknown>;
	// Every mounted instance's `onSubmit`, in mount order.
	export const editors: Submit[] = [];
</script>

<script lang="ts">
	// Stands in for ModelEditor, whose publish flow and forms are not under test on the pages.
	export let onSubmit: Submit;
	export let model = null;
	export let edit = false;
	editors.push(onSubmit);
</script>

<div data-model-editor-double data-edit={edit} data-model={model ? 'set' : ''}></div>
