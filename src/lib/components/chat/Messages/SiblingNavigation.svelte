<script lang="ts">
	import { getContext, tick } from 'svelte';
	import type { Writable } from 'svelte/store';
	import type { i18n as i18nType } from 'i18next';

	const i18n: Writable<i18nType> = getContext('i18n');

	type Message = { id: string };
	type Show = (message: Message) => void;

	export let message: Message;
	export let siblings: string[];

	export let gotoMessage: (message: Message, index: number) => void;
	export let showPreviousMessage: Show;
	export let showNextMessage: Show;

	let messageIndexEdit = false;

	const goto = (e: Event & { currentTarget: HTMLInputElement }) => {
		gotoMessage(message, Number(e.currentTarget.value) - 1);
		messageIndexEdit = false;
	};
</script>

{#snippet navButton(label: string, show: Show, path: string)}
	<button
		aria-label={label}
		class="self-center p-1 hover:bg-black/5 dark:hover:bg-white/5 dark:hover:text-white hover:text-black rounded-md transition"
		on:click={() => {
			show(message);
		}}
	>
		<svg
			xmlns="http://www.w3.org/2000/svg"
			fill="none"
			viewBox="0 0 24 24"
			stroke="currentColor"
			stroke-width="2.5"
			class="size-3.5"
		>
			<path stroke-linecap="round" stroke-linejoin="round" d={path} />
		</svg>
	</button>
{/snippet}

{#if siblings.length > 1}
	<div class="flex self-center" dir="ltr">
		{@render navButton(
			$i18n.t('Previous message'),
			showPreviousMessage,
			'M15.75 19.5 8.25 12l7.5-7.5'
		)}

		{#if messageIndexEdit}
			<div class="text-sm flex justify-center font-normal self-center dark:text-gray-100 min-w-fit">
				<input
					id="message-index-input-{message.id}"
					type="number"
					value={siblings.indexOf(message.id) + 1}
					min="1"
					max={siblings.length}
					on:focus={(e) => {
						e.currentTarget.select();
					}}
					on:blur={goto}
					on:keydown={(e) => {
						if (e.key === 'Enter') {
							goto(e);
						}
					}}
					class="bg-transparent font-normal self-center dark:text-gray-100 min-w-fit outline-hidden"
				/>/{siblings.length}
			</div>
		{:else}
			<!-- svelte-ignore a11y-no-static-element-interactions -->
			<div
				class="text-sm tracking-widest font-normal self-center dark:text-gray-100 min-w-fit"
				on:dblclick={async () => {
					messageIndexEdit = true;

					await tick();
					const input = document.getElementById(
						`message-index-input-${message.id}`
					) as HTMLInputElement | null;
					if (input) {
						input.focus();
						input.select();
					}
				}}
			>
				{siblings.indexOf(message.id) + 1}/{siblings.length}
			</div>
		{/if}

		{@render navButton($i18n.t('Next message'), showNextMessage, 'm8.25 4.5 7.5 7.5-7.5 7.5')}
	</div>
{/if}
