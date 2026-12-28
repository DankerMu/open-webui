<script lang="ts">
	import { getContext, onDestroy } from 'svelte';
	import type { Writable } from 'svelte/store';
	import type { i18n as i18nType } from 'i18next';

	import { config, type SessionUser } from '$lib/stores';
	import { workspaceFilesEnabled } from '$lib/apis/ocu';
	import Checkbox from '$lib/components/common/Checkbox.svelte';
	import Modal from '$lib/components/common/Modal.svelte';
	import { mayPublish, type MissingEntry } from '$lib/utils/agent-publish';
	import { mayManageSkills } from '$lib/utils/skill-management';

	const i18n = getContext<Writable<i18nType>>('i18n');

	// The refusal's entries, in the server's order; the server's message is not shown.
	export let missing: MissingEntry[];
	export let onClose: () => void;
	export let user: SessionUser | undefined;
	// Publishes one entry; throws when the entry is not public afterwards.
	export let onPublish: (entry: MissingEntry) => Promise<void>;
	// Repeats the refused request; called once, after every selected entry is public.
	export let onRetry: () => void;
	// Collection names belong only to knowledge entries, even if a package shares their key.
	export let names: Record<string, string> = {};
	// Own keys only: an id such as `constructor` would otherwise read Object.prototype.
	$: named = (id: string) => (Object.hasOwn(names, id) ? names[id] : undefined);
	$: shown = (entry: MissingEntry) => {
		if (entry.kind === 'uploaded_skill' && entry.name && entry.name !== entry.id)
			return entry.name + ' · ' + entry.id;
		return entry.name ?? (entry.kind === 'knowledge' ? named(entry.id) : undefined) ?? entry.id;
	};
	// A checkbox and the failure alert are read without the row's kind column.
	$: actionName = (entry: MissingEntry) =>
		entry.kind === 'uploaded_skill' ? kinds[entry.kind] + ' · ' + shown(entry) : shown(entry);

	// Modal reports Escape and a backdrop mousedown only by setting the bound show to false.
	let show = true;
	$: if (!show) onClose();
	onDestroy(() => (show = false));

	$: selectable = (entry: MissingEntry) => {
		if (entry.owned !== true || entry.reason !== 'unpublished') return false;
		if (entry.kind === 'knowledge') return mayPublish(user, 'knowledge');
		const skill =
			entry.kind === 'skill' || (entry.kind === 'uploaded_skill' && workspaceFilesEnabled($config));
		return skill && mayManageSkills(user) && mayPublish(user, 'skill');
	};
	$: offered = missing.some(selectable);
	const key = (entry: MissingEntry) => `${entry.kind}:${entry.id}`;
	let selected = new Set<string>();
	let running = false;
	let failed: string | undefined;

	// A permission change while awaiting another step cancels the run. Regaining
	// permission later cannot restore a hidden selection or trigger a retry.
	$: {
		const revoked = missing.filter((entry) => selected.has(key(entry)) && !selectable(entry));
		if (revoked.length) {
			if (running) failed = actionName(revoked[0]);
			selected = new Set(selected);
			for (const entry of revoked) selected.delete(key(entry));
		}
	}

	function select(entry: MissingEntry, on: boolean) {
		if (running || !selectable(entry)) return;
		selected = new Set(selected);
		if (on) selected.add(key(entry));
		else selected.delete(key(entry));
	}

	// A close during a run cannot be refused (Modal): the step under way finishes, nothing follows.
	async function publishTogether() {
		if (!show || running) return;
		const chosen = missing.filter((entry) => selectable(entry) && selected.has(key(entry)));
		if (!chosen.length) return;
		failed = undefined;
		running = true;
		try {
			for (const entry of chosen) {
				if (!show || failed) return;
				try {
					await onPublish(entry);
				} catch {
					// The server's text is not shown: the alert names the entry alone.
					failed = actionName(entry);
					return;
				}
			}
			if (show && !failed) onRetry();
		} finally {
			running = false;
		}
	}

	// Literal keys: the i18n parser reads literal arguments only.
	$: kinds = {
		llm: $i18n.t('LLM'),
		agent: $i18n.t('Agent'),
		skill: $i18n.t('Skill'),
		uploaded_skill: $i18n.t('Uploaded Skill'),
		knowledge: $i18n.t('Knowledge')
	};
	$: reasons = {
		unpublished: $i18n.t('Unpublished'),
		not_found: $i18n.t('Not found'),
		self: $i18n.t('Lists itself as a member')
	};
</script>

<Modal size="sm" bind:show>
	<div class="flex flex-col px-5 py-5">
		<div class="mb-2.5 text-base font-medium dark:text-gray-200">
			{$i18n.t('These must be public before this agent can be published')}
		</div>
		<ul data-cy="publish-blocked-list" class="flex flex-col gap-1.5 text-sm">
			{#each missing as entry}
				<li data-cy="publish-blocked-entry" class="flex items-center gap-2">
					{#if selectable(entry)}
						<Checkbox
							state={selected.has(key(entry)) ? 'checked' : 'unchecked'}
							ariaLabel={actionName(entry)}
							disabled={running}
							on:change={(e) => select(entry, e.detail === 'checked')}
						/>
					{:else if offered}
						<!-- The checkbox's outer size (common/Checkbox.svelte): the columns line up. -->
						<span
							data-cy="publish-blocked-spacer"
							aria-hidden="true"
							class="inline-block h-3.5 w-3.5"
						></span>
					{/if}
					<span data-cy="publish-blocked-kind" class="shrink-0 text-xs text-gray-500">
						{kinds[entry.kind]}
					</span>
					<span
						data-cy="publish-blocked-name"
						class="min-w-0 flex-1 break-words dark:text-gray-200"
					>
						{shown(entry)}
					</span>
					<span data-cy="publish-blocked-reason" class="shrink-0 text-xs text-gray-500">
						{reasons[entry.reason]}
					</span>
				</li>
			{/each}
		</ul>
		{#if failed}
			<p data-cy="publish-blocked-error" role="alert" class="mt-2.5 text-sm text-red-500">
				{$i18n.t('Could not make {{name}} public', { name: failed })}
			</p>
		{/if}
		<div class="mt-5 flex justify-end gap-2">
			{#if offered}
				<button
					data-cy="publish-blocked-together"
					type="button"
					class="rounded-full bg-gray-100 px-4 py-1.5 text-sm text-gray-800 transition hover:bg-gray-200 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-gray-850 dark:text-gray-200 dark:hover:bg-gray-800"
					disabled={running || selected.size === 0}
					on:click={publishTogether}
				>
					{$i18n.t('Publish together')}
				</button>
			{/if}
			<button
				data-cy="publish-blocked-close"
				type="button"
				class="rounded-full bg-gray-900 px-4 py-1.5 text-sm text-gray-100 transition hover:bg-gray-900/90 dark:bg-gray-100 dark:text-gray-800 dark:hover:bg-gray-100/90"
				on:click={() => (show = false)}
			>
				{$i18n.t('Close')}
			</button>
		</div>
	</div>
</Modal>
