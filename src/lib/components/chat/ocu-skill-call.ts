import { decode } from 'html-entities';
import { get, writable, type Readable } from 'svelte/store';
import { user, skills } from '$lib/stores';
import { workspaceFilesEnabled } from '$lib/apis/ocu';
import { getUserSkills, type OcuUserSkill } from '$lib/apis/ocu/skills';

// The OCU wrapper's `view` tool reading an uploaded skill's mount (skill_manager.py), with the
// skill name in the upload-name grammar. Built-in skills live under /mnt/skills/public/.
const UPLOADED_SKILL_MD = /^\/mnt\/skills\/user\/([a-z0-9][a-z0-9-]{0,63})\/SKILL\.md$/;

/**
 * The uploaded skill whose SKILL.md a tool call reads, or null. Reads the raw `arguments`
 * attribute: raw JSON on the structured path, and entity-encoded JSON inside a JSON string in
 * legacy <details> content. The row's own decoded `args` stay empty while it is closed. Never throws.
 */
export function uploadedSkillName(
	toolName: string | undefined,
	encodedArguments: string | undefined
): string | null {
	if (toolName !== 'view') return null;
	let args: unknown = decode(encodedArguments ?? '');
	while (typeof args === 'string') {
		try {
			args = JSON.parse(args);
		} catch {
			// Not JSON (yet): a call still streaming its arguments, or a malformed one, is no match.
			return null;
		}
	}
	const path =
		typeof args === 'object' && args !== null ? (args as Record<string, unknown>).path : null;
	return typeof path === 'string' ? (UPLOADED_SKILL_MD.exec(path)?.[1] ?? null) : null;
}

// A tool row may outlive the request, the current skill name or even the login.
let sequence = 0;
let revision = 0;
let loadAttempted = false;
let credential: string | undefined;
let viewer: string | undefined;
const displayNames = writable<Map<string, string | null>>(new Map(), () => {
	if (typeof window === 'undefined') return;
	window.addEventListener('storage', syncCredential);
	return () => window.removeEventListener('storage', syncCredential);
});
function invalidateNames() {
	revision++;
	loadAttempted = false;
	displayNames.set(new Map());
}

function syncCredential() {
	if (credential === localStorage.token) return;
	credential = localStorage.token;
	invalidateNames();
}

user.subscribe((current) => {
	if (viewer !== current?.id) invalidateNames();
	viewer = current?.id;
});

export const ocuSkillDisplayNames: Readable<Map<string, string | null>> = {
	subscribe(run) {
		if (typeof window !== 'undefined') syncCredential();
		return displayNames.subscribe(run);
	}
};

/** The name a user sees: the display name when one is known, else the English name. */
export const shownSkillName = (names: Map<string, string | null>, name: string): string =>
	names.get(name) ?? name;

/** Replaces the map with a fresh GET / result; returns it, so it chains into the menu's list. */
export function rememberOcuSkills(skills: OcuUserSkill[]): OcuUserSkill[] {
	syncCredential();
	sequence++;
	loadAttempted = true;
	displayNames.set(new Map(skills.map((skill) => [skill.name, skill.display_name])));
	return skills;
}

// The slash menu and tool rows share ordering, including reads started before a rename.
export async function readOcuSkills(): Promise<OcuUserSkill[]> {
	syncCredential();
	const current = get(user) && skills.bindViewer();
	if (current && !current()) return [];
	const requested = ++sequence;
	const before = revision;
	const rows = await getUserSkills(localStorage.token);
	syncCredential();
	if (before !== revision || (current && !current())) return [];
	// An independent tool read may supersede this cache write, not the open menu's result.
	if (requested === sequence) rememberOcuSkills(rows);
	return rows;
}

/** Load once per login, and again after a display-name write. Never source labels from /admin. */
export function loadOcuSkillDisplayNames(config: unknown, refresh = false): void {
	if (typeof window === 'undefined') return;
	syncCredential();
	if (refresh) invalidateNames();
	if (loadAttempted || !workspaceFilesEnabled(config)) return;
	loadAttempted = true;
	readOcuSkills().catch((error: unknown) =>
		console.warn('Uploaded skill display names could not be loaded', error)
	);
}
