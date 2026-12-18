// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mount, unmount } from 'svelte';
import { toast } from 'svelte-sonner';
import { goto } from '$app/navigation';
import { getModels } from '$lib/apis';
import { createNewModel } from '$lib/apis/models';
import { models } from '$lib/stores';
import { i18n } from '../../../../../../test/ocu-workspace-fixtures';
import { editors } from '../../../../../../test/ModelEditorDouble.svelte';
import Page from './+page.svelte';

vi.mock('svelte-sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('$app/navigation', () => ({ goto: vi.fn() }));
vi.mock('$lib/apis', () => ({ getModels: vi.fn() }));
vi.mock('$lib/apis/models', () => ({ createNewModel: vi.fn(), getModelById: vi.fn() }));
// The real editor runs the publish flow; the double hands the page's `onSubmit` to the test.
vi.mock(
	'$lib/components/workspace/Models/ModelEditor.svelte',
	() => import('../../../../../../test/ModelEditorDouble.svelte')
);

// A failed create (openspec/changes/archive/2026-12-18-webui-agent-center, task 39.1). `createNewModel` throws the
// body's `detail`, or the failure itself when there is none.
const info = { id: 'new-agent', name: 'Agent', meta: { description: 'd' }, params: {} };
let mounted: ReturnType<typeof mount> | undefined;

describe('the create page’s save', () => {
	beforeEach(async () => {
		models.set([]);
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
		vi.clearAllMocks();
	});

	it.each([
		['an object detail', { message: 'object text 7b3e' }, 'object text 7b3e'],
		['a network error', new TypeError('Failed to fetch'), 'Failed to fetch'],
		['a non-JSON answer', new SyntaxError('Unexpected token'), 'Unexpected token'],
		[
			'a 422',
			[
				{ loc: ['body', 'name'], msg: 'Field required', type: 'missing' },
				{ loc: ['body', 'meta'], msg: 'Input should be a valid string', type: 'string_type' }
			],
			'Field required; Input should be a valid string'
		]
	])('%s toasts its message', async (_case, error, message) => {
		vi.mocked(createNewModel).mockRejectedValue(error);
		await expect(editors[0](info)).resolves.toBeUndefined();
		expect(createNewModel).toHaveBeenCalledTimes(1);
		expect(toast.error).toHaveBeenCalledWith(message);
		expect(getModels).not.toHaveBeenCalled();
		expect(goto).not.toHaveBeenCalled();
	});

	it('the publish refusal reaches the publish flow as the same object', async () => {
		const refusal = {
			code: 'agent_publish_blocked',
			missing: [
				{ agent_id: 'new-agent', kind: 'knowledge', id: 'k1', reason: 'unpublished', owned: true }
			]
		};
		vi.mocked(createNewModel).mockRejectedValue(refusal);
		await expect(editors[0](info)).rejects.toBe(refusal);
		expect(toast.error).not.toHaveBeenCalled();
	});
});
