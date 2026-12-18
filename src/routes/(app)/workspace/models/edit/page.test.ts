// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mount, unmount } from 'svelte';
import { get } from 'svelte/store';
import { toast } from 'svelte-sonner';
import { goto } from '$app/navigation';
import { getModels } from '$lib/apis';
import { getModelById, updateModelById } from '$lib/apis/models';
import { models } from '$lib/stores';
import { i18n } from '../../../../../../test/ocu-workspace-fixtures';
import { editors } from '../../../../../../test/ModelEditorDouble.svelte';
import Page from './+page.svelte';

vi.mock('svelte-sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('$app/navigation', () => ({ goto: vi.fn() }));
vi.mock('$app/stores', async () => {
	const { readable } = await import('svelte/store');
	return { page: readable({ url: new URL('http://webui.test/workspace/models/edit?id=a1') }) };
});
vi.mock('$lib/apis', () => ({ getModels: vi.fn() }));
vi.mock('$lib/apis/models', () => ({ getModelById: vi.fn(), updateModelById: vi.fn() }));
// The real editor runs the publish flow; the double hands the page's `onSubmit` to the test.
vi.mock(
	'$lib/components/workspace/Models/ModelEditor.svelte',
	() => import('../../../../../../test/ModelEditorDouble.svelte')
);

// A failed save on the edit page (openspec/changes/archive/2026-12-18-webui-agent-center, task 39.1).
const info = { id: 'a1', name: 'Agent', meta: {}, params: {} };
const blocked = {
	detail: {
		code: 'agent_publish_blocked',
		missing: [{ agent_id: 'a1', kind: 'knowledge', id: 'k1', reason: 'unpublished', owned: true }]
	}
};
// The server's HAS_DEPENDENTS_MESSAGE (backend/open_webui/utils/agent_publish.py).
const teamsMessage =
	'Published teams list this agent as a member. Confirm to unpublish or delete it anyway.';
const dependents = {
	detail: {
		code: 'agent_has_dependents',
		message: teamsMessage,
		dependents: [{ id: 't1', name: 'Team' }]
	}
};
const invalid = {
	detail: [
		{ loc: ['body', 'name'], msg: 'Field required', type: 'missing' },
		{ loc: ['body', 'meta'], msg: 'Input should be a valid string', type: 'string_type' }
	]
};
let mounted: ReturnType<typeof mount> | undefined;

const save = (confirm: boolean) => editors[0](info, confirm);

describe('the edit page’s save', () => {
	beforeEach(async () => {
		localStorage.token = 'tok';
		vi.mocked(getModelById).mockResolvedValue({ id: 'a1', write_access: true });
		vi.mocked(getModels).mockResolvedValue([{ id: 'a1' }]);
		mounted = mount(Page, {
			target: document.body,
			context: new Map<unknown, unknown>([['i18n', i18n]])
		});
		await vi.waitFor(() => expect(editors).toHaveLength(1));
	});

	afterEach(() => {
		if (mounted) unmount(mounted);
		mounted = undefined;
		editors.length = 0;
		models.set([]);
		vi.clearAllMocks();
	});

	it.each([
		['a string detail', { detail: 'text 4f2a' }, false, 'text 4f2a'],
		['a network error', new TypeError('Failed to fetch'), false, 'Failed to fetch'],
		['a non-JSON answer', new SyntaxError('Unexpected token'), false, 'Unexpected token'],
		['a 422', invalid, false, 'Field required; Input should be a valid string'],
		['the 409 after confirmation', dependents, true, teamsMessage]
	])('%s toasts its message and stays on the editor', async (_case, error, confirm, message) => {
		vi.mocked(updateModelById).mockRejectedValue(error);
		await expect(save(confirm)).resolves.toBeUndefined();
		expect(updateModelById).toHaveBeenCalledWith('tok', 'a1', info, confirm);
		expect(toast.error).toHaveBeenCalledWith(message);
		expect(getModels).not.toHaveBeenCalled();
		expect(toast.success).not.toHaveBeenCalled();
		expect(goto).not.toHaveBeenCalled();
	});

	it.each([
		['the publish refusal', blocked, false],
		['the publish refusal after confirmation', blocked, true],
		['the dependents refusal before confirmation', dependents, false]
	])('%s reaches the publish flow as the same object', async (_case, error, confirm) => {
		vi.mocked(updateModelById).mockRejectedValue(error);
		await expect(save(confirm)).rejects.toBe(error);
		expect(toast.error).not.toHaveBeenCalled();
		expect(goto).not.toHaveBeenCalled();
	});

	it('a saved agent refreshes the list, then toasts, then leaves the editor', async () => {
		vi.mocked(updateModelById).mockResolvedValue({ id: 'a1' });
		await expect(save(false)).resolves.toBeUndefined();
		expect(get(models)).toEqual([{ id: 'a1' }]);
		expect(toast.success).toHaveBeenCalledWith('Agent updated successfully');
		expect(goto).toHaveBeenCalledWith('/workspace/models');
		const [refreshed, toasted, left] = [getModels, toast.success, goto].map(
			(fn) => vi.mocked(fn).mock.invocationCallOrder[0]
		);
		expect(refreshed).toBeLessThan(toasted);
		expect(toasted).toBeLessThan(left);
		expect(toast.error).not.toHaveBeenCalled();
	});
});
