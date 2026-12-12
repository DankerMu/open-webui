<script lang="ts">
	import { tick } from 'svelte';

	import { getKnowledgeById, updateKnowledgeAccessGrants } from '$lib/apis/knowledge';
	import { getSkillById, updateSkillAccessGrants } from '$lib/apis/skills';
	import { user } from '$lib/stores';
	import {
		isPublished,
		missingOf,
		setPublished,
		type MissingEntry
	} from '$lib/utils/agent-publish';
	import PublishBlockedDialog from './PublishBlockedDialog.svelte';

	type Outcome = 'close' | 'retry';

	let missing: MissingEntry[] | null = null;
	let names: Record<string, string> = {};
	let settle: (outcome: Outcome) => void = () => {};

	// Per kind: the read and the access update; each throws the server's detail, or resolves null.
	const CLIENTS = {
		knowledge: [getKnowledgeById, updateKnowledgeAccessGrants],
		skill: [getSkillById, updateSkillAccessGrants]
	} as const;

	// One step of 一并发布: fails unless the stored grants hold `user:*:read` afterwards, since the
	// grant filter removes the wildcard with status 200 from a caller who may not publish.
	async function publish(entry: MissingEntry) {
		// The dialog offers only these two kinds.
		const [read, update] = CLIENTS[entry.kind as keyof typeof CLIENTS];
		const token = localStorage.token;
		const row = await read(token, entry.id);
		if (!row) throw new Error(`${entry.kind} ${entry.id}: no row`);
		const stored = await update(token, entry.id, setPublished(row.access_grants ?? [], true));
		if (!stored) throw new Error(`${entry.kind} ${entry.id}: no answer`);
		if (!isPublished(stored.access_grants ?? []))
			throw new Error(`${entry.kind} ${entry.id}: not public`);
	}

	/**
	 * Runs a save. A publish refusal opens the dialog; closed, it resolves undefined. 一并发布 repeats
	 * the request: its result is returned, a refusal opens a new dialog, and any other error is
	 * rethrown as the same object. `knowledge` is the agent's `meta.knowledge`: its collection items
	 * name the knowledge entries the refusal leaves without a name.
	 */
	export async function run<T>(
		request: () => Promise<T>,
		knowledge: Array<Record<string, unknown>> = []
	): Promise<T | undefined> {
		let entries: MissingEntry[] | null;
		try {
			return await request();
		} catch (error) {
			entries = missingOf(error);
			if (!entries) throw error;
		}
		const named: Record<string, string> = {};
		// The items the server reads knowledge ids from (`_knowledge_ids`); an empty name falls
		// back to the id, as the server's own label does.
		for (const { id, name, type } of knowledge)
			if (type === 'collection' && typeof id === 'string' && typeof name === 'string' && name)
				named[id] = name;
		try {
			for (;;) {
				// One outcome per dialog instance: the first wins, a later call is a no-op.
				const outcome = await new Promise<Outcome>((resolve) => {
					settle = resolve;
					names = named;
					missing = entries;
				});
				missing = null;
				if (outcome === 'close') return undefined;
				// The old instance is gone before a new refusal mounts the next one.
				await tick();
				try {
					return await request();
				} catch (error) {
					entries = missingOf(error);
					if (!entries) throw error;
				}
			}
		} finally {
			names = {};
		}
	}
</script>

{#if missing}
	<PublishBlockedDialog
		{missing}
		{names}
		user={$user}
		onPublish={publish}
		onClose={() => settle('close')}
		onRetry={() => settle('retry')}
	/>
{/if}
