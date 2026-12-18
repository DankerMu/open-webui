// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { collapseSamples, sampleMessages, type Sample } from './ocu-dom-samples';

const counts = {
	group: 1,
	expanded: ['false'],
	placeholder: 1,
	toolRow: 0,
	reasoning: 0,
	shimmer: 1,
	image: 0,
	stop: true
};

describe('collapseSamples', () => {
	it('gives no ranges for no samples', () => {
		expect(collapseSamples([])).toEqual([]);
	});

	it('merges consecutive identical samples into one range with its first and last time', () => {
		const samples: Sample[] = [
			{ t: 0, ...counts },
			{ t: 250, ...counts },
			{ t: 500, ...counts }
		];
		expect(collapseSamples(samples)).toEqual([{ first: 0, last: 500, samples: 3, ...counts }]);
	});

	it.each([
		['group', { group: 2 }],
		['expanded', { expanded: ['true'] }],
		['placeholder', { placeholder: 0 }],
		['toolRow', { toolRow: 1 }],
		['reasoning', { reasoning: 1 }],
		['shimmer', { shimmer: 0 }],
		['image', { image: 1 }],
		['stop', { stop: false }]
	])('starts a new range when %s changes', (_field, change) => {
		const samples: Sample[] = [
			{ t: 0, ...counts },
			{ t: 250, ...counts, ...change },
			{ t: 500, ...counts, ...change },
			{ t: 750, ...counts }
		];
		expect(collapseSamples(samples)).toEqual([
			{ first: 0, last: 0, samples: 1, ...counts },
			{ first: 250, last: 500, samples: 2, ...counts, ...change },
			{ first: 750, last: 750, samples: 1, ...counts }
		]);
	});

	it('keeps an error sample as its own range and merges repeated errors', () => {
		const samples: Sample[] = [
			{ t: 0, ...counts },
			{ t: 250, error: 'Target page closed' },
			{ t: 500, error: 'Target page closed' },
			{ t: 750, error: 'other' }
		];
		expect(collapseSamples(samples)).toEqual([
			{ first: 0, last: 0, samples: 1, ...counts },
			{ first: 250, last: 500, samples: 2, error: 'Target page closed' },
			{ first: 750, last: 750, samples: 1, error: 'other' }
		]);
	});
});

// The markup the sampler reads, copied from the components it cites.
const REPLY = `
	<div id="messages-container">
		<div>
			<button aria-expanded="false">user message toggle</button>
		</div>
		<div id="response-content-container">
			<button aria-label="Status" aria-expanded="false">status history</button>
			<button aria-label="Sources" aria-expanded="false">citations</button>
			<div role="button" tabindex="0" aria-label="Toggle details" aria-expanded="true">
				<span class="shimmer">Exploring</span>
			</div>
			<div class="mb-1">
				<button type="button" aria-expanded="false">Thought for 1 seconds</button>
				<div role="button" tabindex="0"><div class="shimmer">generate_image</div></div>
			</div>
			<div data-cy="image-generation-placeholder"></div>
			<img data-cy="image" />
		</div>
	</div>
`;

describe('sampleMessages', () => {
	// Runs the page function in jsdom: the fake stands in for Playwright's page boundary only.
	const page = { evaluate: vi.fn(async (run: () => unknown) => run()) };

	beforeEach(() => {
		vi.useFakeTimers();
		vi.setSystemTime(1_000_000);
		page.evaluate.mockReset();
		page.evaluate.mockImplementation(async (run: () => unknown) => run());
	});

	afterEach(() => {
		vi.useRealTimers();
		document.body.innerHTML = '';
	});

	it('counts the reply structure every 250 ms from its start', async () => {
		document.body.innerHTML = `${REPLY}<button aria-label="停止">stop</button>`;
		const sampler = sampleMessages(page as never);
		await vi.advanceTimersByTimeAsync(500);
		const result = await sampler.stop();
		expect(result).toEqual({
			startedAt: 1_000_000,
			ranges: [
				{
					first: 0,
					last: 500,
					samples: 3,
					group: 1,
					expanded: ['true'],
					placeholder: 1,
					toolRow: 1,
					reasoning: 1,
					shimmer: 2,
					image: 1,
					stop: true
				}
			]
		});
	});

	it('counts zero and no stop button on an empty page', async () => {
		const sampler = sampleMessages(page as never);
		const result = await sampler.stop();
		expect(result.ranges).toEqual([
			{
				first: 0,
				last: 0,
				samples: 1,
				group: 0,
				expanded: [],
				placeholder: 0,
				toolRow: 0,
				reasoning: 0,
				shimmer: 0,
				image: 0,
				stop: false
			}
		]);
	});

	it('records a throwing sample as the first line of its message, at most 200 characters, and goes on', async () => {
		page.evaluate.mockRejectedValueOnce(new Error(`${'x'.repeat(250)}\nsecond line`));
		page.evaluate.mockRejectedValueOnce('Target page closed');
		const sampler = sampleMessages(page as never);
		await vi.advanceTimersByTimeAsync(500);
		const { ranges } = await sampler.stop();
		expect(ranges.map(({ first, last, samples, ...rest }) => [first, last, samples, rest])).toEqual(
			[
				[0, 0, 1, { error: 'x'.repeat(200) }],
				[250, 250, 1, { error: 'Target page closed' }],
				[500, 500, 1, expect.objectContaining({ group: 0 })]
			]
		);
	});

	it('never overlaps evaluations, and stop awaits the one in flight', async () => {
		let release: (value: unknown) => void = () => {};
		page.evaluate.mockImplementationOnce(() => new Promise((resolve) => (release = resolve)));
		const sampler = sampleMessages(page as never);
		await vi.advanceTimersByTimeAsync(2_000);
		expect(page.evaluate).toHaveBeenCalledTimes(1);
		let stopped = false;
		const result = sampler.stop().then((value) => {
			stopped = true;
			return value;
		});
		await vi.advanceTimersByTimeAsync(0);
		expect(stopped).toBe(false);
		release({ ...counts });
		expect((await result).ranges).toEqual([{ first: 0, last: 0, samples: 1, ...counts }]);
		expect(page.evaluate).toHaveBeenCalledTimes(1);
	});

	it('resolves every stop call to the same samples', async () => {
		const sampler = sampleMessages(page as never);
		const first = sampler.stop();
		const second = sampler.stop();
		expect(await second).toBe(await first);
		expect(page.evaluate).toHaveBeenCalledTimes(1);
	});
});
