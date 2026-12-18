import { WEBUI_API_BASE_URL } from '$lib/constants';

export const getErrorDetail = (err: unknown) => {
	const detail =
		typeof err === 'object' && err !== null && 'detail' in err ? err.detail : undefined;
	if (Array.isArray(detail)) {
		return detail.map((e: { msg?: string }) => e.msg || JSON.stringify(e)).join(', ');
	}

	return detail ?? err;
};

// One implementation for both exports. `quietNotFound` answers a 404 with null before its body is
// read: the automatic saves race a chat deleted after the ownership check (#1179), and the server
// also answers 404 for a write it swallowed, so the 404 means "nothing saved", not "deleted".
const postChatUpdate = async (
	token: string,
	id: string,
	chat: object,
	variables: object | null,
	quietNotFound: boolean
) => {
	let error = null;

	const res = await fetch(`${WEBUI_API_BASE_URL}/chats/${id}`, {
		method: 'POST',
		headers: {
			Accept: 'application/json',
			'Content-Type': 'application/json',
			...(token && { authorization: `Bearer ${token}` })
		},
		body: JSON.stringify({
			chat: chat,
			...(variables !== null ? { variables } : {})
		})
	})
		.then(async (res) => {
			if (quietNotFound && res.status === 404) return null;
			if (!res.ok) throw await res.json();
			return res.json();
		})
		.catch((err) => {
			error = getErrorDetail(err);

			console.error(err);
			return null;
		});

	if (error) {
		throw error;
	}

	return res;
};

export const updateChatById = (
	token: string,
	id: string,
	chat: object,
	variables: object | null = null
) => postChatUpdate(token, id, chat, variables, false);

// The automatic saves of the chat page: a 404 returns null, unlogged; every other answer as above.
export const saveChatById = (token: string, id: string, chat: object) =>
	postChatUpdate(token, id, chat, null, true);
