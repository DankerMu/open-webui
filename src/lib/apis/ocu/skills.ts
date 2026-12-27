import { WEBUI_API_BASE_URL } from '$lib/constants';
import { skillGrantFields } from '$lib/utils/skill-management';

// The shape GET /admin returns and POST /{name}/access accepts (read-only, never "anyone");
// AccessControl adds an optional id.
export type OcuSkillGrant = {
	principal_type: 'user' | 'group';
	principal_id: string;
	permission: 'read';
};

export type OcuAdminSkill = {
	name: string;
	description: string;
	// The administrator's label; null shows the English name.
	display_name: string | null;
	zip_sha256: string;
	size: number;
	created_by: string;
	updated_at: number;
	access_grants: OcuSkillGrant[];
};

// GET / and POST /{name}/toggle return the caller's effective availability.
export type OcuUserSkill = Pick<OcuAdminSkill, 'name' | 'description' | 'display_name'> & {
	enabled: boolean;
};

type OcuUploadedSkill = Pick<OcuAdminSkill, 'name' | 'description' | 'zip_sha256' | 'size'>;

const fetchSkills = async (
	token: string,
	method: 'GET' | 'POST' | 'DELETE',
	path: string,
	body?: { type: string; data: BodyInit }
) => {
	const response = await fetch(`${WEBUI_API_BASE_URL}/ocu/skills${path}`, {
		method,
		headers: {
			Authorization: `Bearer ${token}`,
			...(body ? { 'Content-Type': body.type } : {})
		},
		...(body ? { body: body.data } : {})
	});
	if (!response.ok) {
		let detail: unknown;
		try {
			detail = (await response.json())?.detail;
		} catch {
			// A non-JSON error body (a proxy page, an empty reply) carries no server reason.
		}
		// A string detail is the server's reason (400, 409, 413); a validation list (422) is not.
		throw new Error(typeof detail === 'string' ? detail : `HTTP ${response.status}`);
	}
	return response;
};

const requestSkills = async (...args: Parameters<typeof fetchSkills>) =>
	(await fetchSkills(...args)).json();

const validName = (name: string) =>
	typeof name === 'string' && /^[a-z0-9][a-z0-9-]{0,63}$/.test(name);

export async function downloadSkill(token: string, name: string): Promise<File> {
	// The upload key is both a single route segment and the attachment basename.
	if (!validName(name)) throw new Error('Invalid package name');
	const response = await fetchSkills(token, 'GET', `/${name}/download`);
	const filename = `${name}.zip`;
	if (
		response.status !== 200 ||
		response.headers.get('Content-Type') !== 'application/zip' ||
		response.headers.get('Content-Disposition') !== `attachment; filename="${filename}"`
	)
		throw new Error('Invalid package attachment');
	const zip = await response.blob();
	if (!zip.size) throw new Error('Empty package attachment');
	return new File([zip], filename, { type: zip.type });
}

export function packageGrants(grants: unknown): OcuSkillGrant[] {
	if (
		!Array.isArray(grants) ||
		!grants.every(
			(g) =>
				g &&
				['user', 'group'].includes(g.principal_type) &&
				typeof g.principal_id === 'string' &&
				g.principal_id &&
				g.permission === 'read'
		)
	)
		throw new Error('Invalid package access grants');
	return grants;
}

function checkPackageNames(rows: unknown) {
	if (
		!Array.isArray(rows) ||
		!rows.every((row) => validName(row?.name)) ||
		new Set(rows.map((row) => row.name)).size !== rows.length
	)
		throw new Error('Invalid package listing');
}

export async function getAdminSkills(token: string): Promise<OcuAdminSkill[]> {
	const rows = await requestSkills(token, 'GET', '/admin');
	checkPackageNames(rows);
	for (const row of rows) packageGrants(row.access_grants);
	return rows;
}

export async function publishSkill(token: string, name: string, published: boolean): Promise<void> {
	const stored = await requestSkills(token, 'POST', `/${encodeURIComponent(name)}/publish`, {
		type: 'application/json',
		data: JSON.stringify({ published })
	});
	if (stored?.name !== name || stored.published !== published)
		throw new Error('Invalid package publication receipt');
}

// The route reads the raw request stream with a running size cap, so the body is the ZIP itself.
export async function uploadSkill(token: string, file: Blob): Promise<OcuUploadedSkill> {
	const stored = await requestSkills(token, 'POST', '/upload', {
		type: 'application/zip',
		data: file
	});
	if (
		!validName(stored?.name) ||
		typeof stored.description !== 'string' ||
		stored.size !== file.size ||
		typeof stored.zip_sha256 !== 'string' ||
		!/^[a-f0-9]{64}$/.test(stored.zip_sha256)
	)
		throw new Error('Invalid package upload receipt');
	return stored;
}

export const updateSkillAccess = (
	token: string,
	name: string,
	accessGrants: OcuSkillGrant[]
): Promise<OcuAdminSkill> =>
	requestSkills(token, 'POST', `/${encodeURIComponent(name)}/access`, {
		type: 'application/json',
		data: JSON.stringify({ access_grants: skillGrantFields(accessGrants) })
	});

// Match str.strip() in the label receipt, including Unicode whitespace and ASCII separators.
function storedLabel(text: string) {
	const space = (c: string) => /\p{White_Space}/u.test(c) || ('\u001c' <= c && c <= '\u001f');
	let start = 0;
	let end = text.length;
	while (start < end && space(text[start])) start++;
	while (end > start && space(text[end - 1])) end--;
	return text.slice(start, end) || null;
}

// The server trims the value; an empty string or null clears the display name.
export async function updateSkillDisplayName(
	token: string,
	name: string,
	displayName: string | null
): Promise<OcuAdminSkill | OcuUserSkill> {
	const stored = await requestSkills(token, 'POST', `/${encodeURIComponent(name)}/display-name`, {
		type: 'application/json',
		data: JSON.stringify({ display_name: displayName })
	});
	// The admin and employee responses have different shapes but share the key and label.
	const expected = storedLabel(displayName ?? '');
	if (stored?.name !== name || stored.display_name !== expected)
		throw new Error('Invalid display name receipt');
	return stored;
}

export const deleteSkill = (token: string, name: string): Promise<boolean> =>
	requestSkills(token, 'DELETE', `/${encodeURIComponent(name)}`);

// The listing route is `/` itself, so the URL keeps its trailing slash.
export async function getUserSkills(token: string): Promise<OcuUserSkill[]> {
	const rows: OcuUserSkill[] = await requestSkills(token, 'GET', '/');
	checkPackageNames(rows);
	if (
		!rows.every(
			(row) =>
				typeof row.enabled === 'boolean' &&
				typeof row.description === 'string' &&
				(row.display_name === null || typeof row.display_name === 'string')
		)
	)
		throw new Error('Invalid package metadata');
	return rows;
}

export async function toggleSkill(
	token: string,
	name: string,
	enabled: boolean
): Promise<OcuUserSkill> {
	const stored = await requestSkills(token, 'POST', `/${encodeURIComponent(name)}/toggle`, {
		type: 'application/json',
		data: JSON.stringify({ enabled })
	});
	// A reader who still needs to add the package can turn the switch on and
	// receive enabled=false. Turning it off always makes the package unavailable.
	if (stored?.name !== name || typeof stored.enabled !== 'boolean' || (!enabled && stored.enabled))
		throw new Error('Invalid package preference receipt');
	return stored;
}
