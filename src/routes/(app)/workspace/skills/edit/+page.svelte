<script lang="ts">
	import { toast } from 'svelte-sonner';
	import { goto } from '$app/navigation';
	import { getSkillById } from '$lib/apis/skills';
	import { page } from '$app/stores';
	import { onDestroy } from 'svelte';
	import SkillEditor from '$lib/components/workspace/Skills/SkillEditor.svelte';

	let active = true;
	onDestroy(() => (active = false));

	async function readSkill(id: string | null) {
		const skill =
			id &&
			(await getSkillById(localStorage.token, id).catch((error) => {
				toast.error(String(error));
				return null;
			}));
		if (skill && skill.id === id) return skill;
		if (active && id === skillId) await goto('/workspace/skills');
		return null;
	}

	$: skillId = $page.url.searchParams.get('id');
	$: request = readSkill(skillId);
</script>

{#await request then skill}
	{#if skill}
		<SkillEditor {skill} />
	{/if}
{/await}
