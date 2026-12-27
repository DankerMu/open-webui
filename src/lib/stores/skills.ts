import { get, writable, type Readable } from 'svelte/store';
import { getUsableNativeSkills } from '$lib/apis/skill-center';
import { defaultSkillIds } from '$lib/utils/default-skill-ids';
import { NEW_CHAT_SETUP_WAIT_MS } from '$lib/components/chat/new-chat-setup';

type Skill = Awaited<ReturnType<typeof getUsableNativeSkills>>[number];
type ReadResult = 'ready' | 'stale' | 'failed';

// Chat shares the complete personal set. Editor reads and filtered searches stay separate.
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

	async function load(fresh = false): Promise<ReadResult> {
		const ownsRead = bindViewer();
		if (!credential || !ownsRead()) return 'stale';
		if (!fresh && pending) return pending;
		if (!fresh && get(rows) !== null) return 'ready';
		const requested = ++generation;
		const current = () => requested === generation && ownsRead();
		// Bound the whole paged read by the existing first-send setup budget.
		pending = getUsableNativeSkills(credential, '', AbortSignal.timeout(NEW_CHAT_SETUP_WAIT_MS))
			.then((items): ReadResult => {
				if (!current()) return 'stale';
				rows.set(items);
				return 'ready';
			})
			.catch((): ReadResult => {
				if (!current()) return 'stale';
				rows.set(null);
				return 'failed';
			})
			.finally(() => {
				if (generation === requested) pending = undefined;
			});
		return pending;
	}

	// A grant or personal addition may have changed in another tab since this draft was opened.
	async function forSend(ids: string[]): Promise<string[] | null> {
		if (!ids.length || get(writes)) return [];
		const current = bindViewer();
		const status = await load(true);
		if (!current() || status === 'stale' || get(writes)) return [];
		if (status === 'failed') return null;
		return defaultSkillIds(ids, get(rows));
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
		forSend,
		beginWrite,
		bindViewer,
		itemWrites: { subscribe: itemWrites.subscribe },
		writes: { subscribe: writes.subscribe }
	};
}
