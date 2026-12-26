import type { Readable } from 'svelte/store';
import { getSkillCenter } from '$lib/apis/skill-center';
import { canEnterWorkspace } from '$lib/utils/workspace-tabs';

type Viewer = { role: string } | null | undefined;

// Only the unfiltered first page may supply the tab count. The center can share
// that request, but its own search, view and pagination never write the count.
export function createSkillTotal(
	viewer: Readable<Viewer>,
	publish: (total: number | null) => void
) {
	let active = false;
	let pending: ReturnType<typeof getSkillCenter> | undefined;
	let shareable = false;
	let credential: string | undefined;

	function firstPage() {
		const token = localStorage.token;
		if (credential !== token) {
			credential = token;
			pending = undefined;
			publish(null);
		}
		if (pending && shareable) return pending;

		const request = getSkillCenter(token);
		pending = request;
		// Share only the layout and card reads of this render. Later navigation
		// back to All must be able to overtake a still-pending earlier request.
		shareable = true;
		queueMicrotask(() => {
			if (pending === request) shareable = false;
		});
		const settle = (total: number | null) => {
			if (!active || pending !== request) return;
			pending = undefined;
			publish(token === localStorage.token ? total : null);
		};
		request.then(
			(page) => settle(page.total),
			() => settle(null)
		);
		return request;
	}

	// A write may have committed despite a missing reply. Never join a pre-write read.
	function refresh() {
		if (!active) return;
		pending = undefined;
		firstPage();
	}

	function watch() {
		const stop = viewer.subscribe((user) => {
			pending = undefined;
			active = canEnterWorkspace(user);
			publish(null);
			refresh();
		});
		return () => {
			stop();
			active = false;
			pending = undefined;
			credential = undefined;
			publish(null);
		};
	}

	return { watch, refresh, firstPage };
}
