<script lang="ts">
	import { missingOf, type MissingEntry } from '$lib/utils/agent-publish';
	import PublishBlockedDialog from './PublishBlockedDialog.svelte';

	let missing: MissingEntry[] | null = null;
	let closed = () => {};

	/**
	 * Runs a save. A publish refusal opens the dialog and resolves undefined once it is closed;
	 * any other error is rethrown as the same object.
	 */
	export async function run<T>(request: () => Promise<T>): Promise<T | undefined> {
		try {
			return await request();
		} catch (error) {
			const entries = missingOf(error);
			if (!entries) throw error;
			await new Promise<void>((resolve) => {
				closed = resolve;
				missing = entries;
			});
			missing = null;
			return undefined;
		}
	}
</script>

{#if missing}
	<PublishBlockedDialog {missing} onClose={() => closed()} />
{/if}
