<script lang="ts">
	import { getContext, onDestroy, tick } from 'svelte';
	import type { Writable } from 'svelte/store';
	import type { i18n as i18nType } from 'i18next';

	import { getKnowledgeById, updateKnowledgeAccessGrants } from '$lib/apis/knowledge';
	import { setSkillPublication } from '$lib/apis/skill-center';
	import ConfirmDialog from '$lib/components/common/ConfirmDialog.svelte';
	import { skills, user } from '$lib/stores';
	import {
		dependentsOf,
		isPublished,
		missingOf,
		setPublished,
		type Dependent,
		type MissingEntry
	} from '$lib/utils/agent-publish';
	import PublishBlockedDialog from './PublishBlockedDialog.svelte';

	const i18n = getContext<Writable<i18nType>>('i18n');

	type Outcome = 'close' | 'retry' | 'agree' | 'decline';

	let missing: { entries: MissingEntry[]; current: () => boolean } | null = null;
	let names: Record<string, string> = {};
	let teams: Dependent[] | null = null;
	// The texts of the open confirmation: a delete's, else an unpublish's.
	let deleting = false;
	let settle: (outcome: Outcome) => void = () => {};

	// Ownership in the refusal belongs to the login that sent the original request.
	let disposed = false;
	onDestroy(() => {
		disposed = true;
		settle('close');
	});
	function checkLogin() {
		if (missing && !missing.current()) settle('close');
	}
	onDestroy(user.subscribe(checkLogin));

	// One step of 一并发布: fails unless the stored grants hold `user:*:read` afterwards, since the
	// grant filter removes the wildcard with status 200 from a caller who may not publish.
	async function publish(entry: MissingEntry) {
		if (!missing?.current() || disposed) return settle('close');
		const token = localStorage.token;
		if (entry.kind === 'skill' || entry.kind === 'uploaded_skill') {
			const kind = entry.kind === 'skill' ? 'native' : 'uploaded';
			return setSkillPublication(token, { kind, key: entry.id }, true);
		}
		if (entry.kind !== 'knowledge') throw new Error('Unsupported dependency');
		const row = await getKnowledgeById(token, entry.id);
		if (!row) throw new Error(`${entry.kind} ${entry.id}: no row`);
		const stored = await updateKnowledgeAccessGrants(
			token,
			entry.id,
			setPublished(row.access_grants ?? [], true)
		);
		if (!stored) throw new Error(`${entry.kind} ${entry.id}: no answer`);
		if (!isPublished(stored.access_grants ?? []))
			throw new Error(`${entry.kind} ${entry.id}: not public`);
	}

	// The items the server reads knowledge ids from (`_knowledge_ids`); an empty name falls back to
	// the id, as the server's own label does.
	function namesOf(knowledge: unknown) {
		const named: Record<string, string> = {};
		for (const item of Array.isArray(knowledge) ? knowledge : []) {
			if (typeof item !== 'object' || item === null) continue;
			const { id, name, type } = item as Record<string, unknown>;
			if (type === 'collection' && typeof id === 'string' && typeof name === 'string' && name)
				named[id] = name;
		}
		return named;
	}

	// One outcome per dialog instance: the first wins, a later call is a no-op.
	const ask = (open: () => void) =>
		new Promise<Outcome>((resolve) => {
			settle = resolve;
			open();
		});

	/**
	 * Runs a save; `request` gets the confirmation flag, false until the user agrees. A publish
	 * refusal opens its dialog: closed, it resolves undefined; 一并发布 repeats the request. A
	 * dependents refusal opens the confirmation: agreement repeats the request with true, a decline
	 * calls `declined` and resolves undefined. Any other error, a dependents refusal after agreement
	 * among them, is rethrown as the same object. `knowledge` is the agent's `meta.knowledge` as
	 * stored, null or any items: its collection items name the knowledge entries the refusal leaves
	 * without a name; a value that is not an array, and an item that is not an object, are skipped.
	 * `action` picks the confirmation's texts: an unpublish's or a delete's.
	 */
	export async function run<T>(
		request: (confirm: boolean) => Promise<T>,
		knowledge: unknown = [],
		declined: () => void = () => {},
		action: 'unpublish' | 'delete' = 'unpublish'
	): Promise<T | undefined> {
		const named = namesOf(knowledge);
		const current = skills.bindViewer();
		let confirm = false;
		try {
			for (;;) {
				let error: unknown;
				try {
					return await request(confirm);
				} catch (caught) {
					error = caught;
				}
				const entries = missingOf(error);
				const dependents = confirm ? null : dependentsOf(error);
				if (disposed) return undefined;
				if (entries) {
					if (!current()) return undefined;
					const outcome = await ask(() => {
						names = named;
						missing = { entries, current };
					});
					missing = null;
					if (outcome === 'close') return undefined;
				} else if (dependents) {
					const outcome = await ask(() => {
						teams = dependents;
						deleting = action === 'delete';
					});
					teams = null;
					// Fail closed: only agreement repeats the request.
					if (outcome !== 'agree') {
						declined();
						return undefined;
					}
					confirm = true;
				} else throw error;
				// The old instance is gone before a new refusal mounts the next one.
				await tick();
				if (disposed || (entries && !current())) return undefined;
			}
		} finally {
			names = {};
		}
	}
</script>

<svelte:window on:storage={checkLogin} />

{#if missing}
	<PublishBlockedDialog
		missing={missing.entries}
		{names}
		user={$user}
		onPublish={publish}
		onClose={() => settle('close')}
		onRetry={() => settle('retry')}
	/>
{/if}

{#if teams}
	<ConfirmDialog
		show={true}
		title={deleting ? $i18n.t('Delete this agent?') : $i18n.t('Unpublish this agent?')}
		confirmLabel={deleting ? $i18n.t('Delete') : $i18n.t('Unpublish')}
		cancelLabel={deleting ? $i18n.t('Keep') : $i18n.t('Keep published')}
		on:confirm={() => settle('agree')}
		on:cancel={() => settle('decline')}
	>
		<div class="text-sm text-gray-500">
			<p>{$i18n.t('These published teams list it as a member:')}</p>
			<ul data-cy="publish-dependents" class="mt-1">
				{#each teams as team}
					<li>{team.name}</li>
				{/each}
			</ul>
		</div>
	</ConfirmDialog>
{/if}
