import { get, writable, type Readable } from 'svelte/store';
import { getUsableNativeSkills } from '$lib/apis/skill-center';
import { defaultSkillIds, skillCandidates } from '$lib/utils/default-skill-ids';
import { NEW_CHAT_SETUP_WAIT_MS } from '$lib/components/chat/new-chat-setup';

type Skill = Awaited<ReturnType<typeof getUsableNativeSkills>>[number];
type ReadResult = 'ready' | 'stale' | 'failed';

// Chat shares the complete personal set. Editor reads and filtered searches stay separate.
export function createSkillCache(user: Readable<{ id: string } | null | undefined>) {
	const rows = writable<Skill[] | null>(null);
	const failed = writable(false);
	const writes = writable(0);
	// Management can read during a grant change, but must wait for renames and deletions.
	const itemWrites = writable(0);
	function startRead(ownsRead: () => boolean) {
		const { promise, resolve } = Promise.withResolvers<ReadResult>();
		const signal = AbortSignal.timeout(NEW_CHAT_SETUP_WAIT_MS);
		const finish = (items: Skill[] | null) => {
			if (pending !== read) return;
			pending = undefined;
			if (!ownsRead()) return resolve('stale');
			failed.set(items === null);
			rows.set(items);
			resolve(items ? 'ready' : 'failed');
		};
		// The global fetch wrapper may still be confirming a 401 on another
		// request. End this read without interfering with session verification.
		const timeout = () => finish(null);
		const read = { promise, resolve, signal, finish };
		signal.addEventListener('abort', timeout);
		void promise.then(() => signal.removeEventListener('abort', timeout));
		return read;
	}
	let pending: ReturnType<typeof startRead> | undefined;
	let generation = 0;
	let session = 0;
	let credential: string | undefined;

	const inUse = () => pending !== undefined || get(rows) !== null || get(failed);

	function invalidate() {
		const warm = inUse();
		generation++;
		pending?.resolve('stale');
		pending = undefined;
		failed.set(false);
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
		if (!sameSession) return retireSession();
		if (get(writes) || !inUse()) {
			invalidate();
			return;
		}
		// Keep waiting readers, but confirm access again before showing choices.
		rows.set(null);
		void load(true);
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
		if (!fresh && pending) return pending.promise;
		if (!fresh && get(rows) !== null) return 'ready';

		// A newer full read answers all concurrent readers, within the original
		// deadline. Only a write or a viewer change retires the whole group.
		const read = (pending ??= startRead(ownsRead));
		const requested = ++generation;
		const finish = (items: Skill[] | null) => {
			if (requested === generation) read.finish(items);
		};
		getUsableNativeSkills(credential, '', read.signal).then(finish, () => finish(null));
		return read.promise;
	}

	// A new draft or model supplies candidates, never authority. Hide the old
	// snapshot synchronously so the composer cannot trim new ids against it.
	function restore(value: unknown) {
		const ids = skillCandidates(value);
		// With no selection an existing menu refreshes when opened. Recheck a
		// confirmed empty list too, since the menu itself may be hidden.
		const fresh = ids.length > 0 || get(rows)?.length === 0;
		if (fresh) rows.set(null);
		void load(fresh);
		return ids;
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
		restore,
		failed: { subscribe: failed.subscribe },
		forSend,
		beginWrite,
		bindViewer,
		itemWrites: { subscribe: itemWrites.subscribe },
		writes: { subscribe: writes.subscribe }
	};
}
