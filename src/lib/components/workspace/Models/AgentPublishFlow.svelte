<script lang="ts">
	import { missingOf, type MissingEntry } from '$lib/utils/agent-publish';
	import PublishBlockedDialog from './PublishBlockedDialog.svelte';

	let missing: MissingEntry[] | null = null;
	let names: Record<string, string> = {};
	let closed = () => {};

	/**
	 * Runs a save. A publish refusal opens the dialog and resolves undefined once it is closed;
	 * any other error is rethrown as the same object. `knowledge` is the agent's `meta.knowledge`:
	 * its collection items name the knowledge entries the refusal leaves without a name.
	 */
	export async function run<T>(
		request: () => Promise<T>,
		knowledge: Array<Record<string, unknown>> = []
	): Promise<T | undefined> {
		try {
			return await request();
		} catch (error) {
			const entries = missingOf(error);
			if (!entries) throw error;
			const named: Record<string, string> = {};
			// The items the server reads knowledge ids from (`_knowledge_ids`); an empty name falls
			// back to the id, as the server's own label does.
			for (const { id, name, type } of knowledge)
				if (type === 'collection' && typeof id === 'string' && typeof name === 'string' && name)
					named[id] = name;
			await new Promise<void>((resolve) => {
				closed = resolve;
				names = named;
				missing = entries;
			});
			missing = null;
			names = {};
			return undefined;
		}
	}
</script>

{#if missing}
	<PublishBlockedDialog {missing} {names} onClose={() => closed()} />
{/if}
