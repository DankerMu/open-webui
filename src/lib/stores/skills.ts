import { get, writable, type Readable } from 'svelte/store';
import { getSkills } from '$lib/apis/skills';

type Skill = { id: string; name: string; description?: string; is_active: boolean };
type ReadResult = 'ready' | 'stale' | 'failed';

// Only unfiltered reads are shared. Search results belong to their requesting component.
export function createSkillCache(user: Readable<{ id: string } | null | undefined>) {
	const rows = writable<Skill[] | null>(null);
	const writes = writable(0);
	// Management can read during a grant change, but must wait for renames and deletions.
	const itemWrites = writable(0);
	let pending: Promise<ReadResult> | undefined;
	let generation = 0;
	let session = 0;
	let credential: string | undefined;

	function invalidate() {
		const warm = pending !== undefined || get(rows) !== null;
		generation++;
		pending = undefined;
		rows.set(null);
		return warm;
	}

	function retireSession() {
		session++;
		itemWrites.set(0);
		writes.set(0);
		credential = undefined;
		invalidate();
	}

	// Profile refreshes can change access, so retire reads. A write in the same
	// session still owns its completion and must refresh the post-commit state.
	let viewerId: string | undefined;
	user.subscribe((viewer) => {
		const sameSession =
			viewer &&
			viewer.id === viewerId &&
			credential !== undefined &&
			credential === localStorage.token;
		viewerId = viewer?.id;
		if (sameSession) invalidate();
		else retireSession();
	});

	function signedIn() {
		if (!get(user)) return false;
		if (credential !== localStorage.token) {
			retireSession();
			credential = localStorage.token;
		}
		return true;
	}

	// A mounted center belongs to one login, not whichever login is in shared
	// browser storage when the user next clicks. Profile refreshes keep this lease.
	function bindViewer() {
		const owner = signedIn() ? session : null;
		return () => {
			const viewer = get(user);
			return Boolean(
				viewer &&
				owner === session &&
				credential &&
				credential === localStorage.token &&
				(!('token' in viewer) || viewer.token === credential)
			);
		};
	}

	async function load(): Promise<ReadResult> {
		if (!signedIn()) return 'stale';
		if (get(rows) !== null) return 'ready';
		if (pending) return pending;
		const requested = generation;
		const current = () => requested === generation && credential === localStorage.token;
		pending = getSkills(credential)
			.then((items): ReadResult => {
				if (!current()) return 'stale';
				if (!Array.isArray(items)) return 'failed';
				rows.set(items);
				return 'ready';
			})
			.catch((): ReadResult => (current() ? 'failed' : 'stale'))
			.finally(() => {
				if (generation === requested) pending = undefined;
			});
		return pending;
	}

	// Retire both a read already underway and one that raced the write before its commit.
	// A lost reply may also mean a commit. A retired session must not evict its successor.
	function beginWrite(kind?: 'label' | 'delete') {
		const owner = signedIn() ? session : null;
		const warm = invalidate();
		if (owner !== null && kind !== undefined) itemWrites.update((count) => count + 1);
		if (owner !== null) writes.update((count) => count + 1);
		let finished = false;
		return () => {
			if (finished || !signedIn() || session !== owner) return null;
			finished = true;
			if (kind !== undefined) itemWrites.update((count) => count - 1);
			writes.update((count) => count - 1);
			return invalidate() || warm;
		};
	}

	return {
		subscribe: rows.subscribe,
		load,
		beginWrite,
		bindViewer,
		itemWrites: { subscribe: itemWrites.subscribe },
		writes: { subscribe: writes.subscribe }
	};
}
