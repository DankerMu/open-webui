<script lang="ts">
	import { toast } from 'svelte-sonner';
	import { goto } from '$app/navigation';
	import { skills } from '$lib/stores';
	import { getContext, onDestroy } from 'svelte';

	const i18n = getContext('i18n');

	import { createNewSkill } from '$lib/apis/skills';
	import SkillEditor from '$lib/components/workspace/Skills/SkillEditor.svelte';

	let active = true;
	onDestroy(() => (active = false));

	const onSubmit = async (_skill) => {
		const finish = skills.beginWrite();
		const res = await createNewSkill(localStorage.token, _skill).catch((error) => {
			toast.error(`${error}`);
			return null;
		});

		if (finish() !== null && active && res) {
			toast.success($i18n.t('Skill created successfully'));
			const result = await skills.load();
			if (!active || result === 'stale') return;
			if (result === 'failed') toast.error($i18n.t('Something went wrong :/'));
			await goto('/workspace/skills');
		}
	};
</script>

<SkillEditor {onSubmit} />
