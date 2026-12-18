// Side-effect-free DOM structure sampler for a streaming reply (#1132). It counts elements and never
// reads text, so its output holds no message content. Importing it needs no OCU context.
import type { Page } from '@playwright/test';

type Counts = {
	group: number;
	expanded: (string | null)[];
	placeholder: number;
	toolRow: number;
	reasoning: number;
	shimmer: number;
	image: number;
	stop: boolean;
};

export type Sample = { t: number } & (Counts | { error: string });

type Range = { first: number; last: number; samples: number } & (Counts | { error: string });

const INTERVAL_MS = 250;

/** Consecutive samples equal in every field but `t` become one range with its first and last `t`. */
export function collapseSamples(samples: Sample[]): Range[] {
	const ranges: Range[] = [];
	let key = '';
	for (const { t, ...rest } of samples) {
		const next = JSON.stringify(rest);
		const last = ranges.at(-1);
		if (last && next === key) {
			last.last = t;
			last.samples += 1;
		} else {
			ranges.push({ first: t, last: t, samples: 1, ...rest });
			key = next;
		}
	}
	return ranges;
}

/** Runs in the page: Playwright serializes it, so it may use nothing from this module. */
function countMessages(): Counts {
	const all = (selector: string) => document.querySelectorAll(`#messages-container ${selector}`);
	// ConsecutiveDetailsGroup.svelte:206-213: the group header is a div with role and aria-expanded.
	const groups = [...all('div[role="button"][aria-expanded]')];
	return {
		group: groups.length,
		expanded: groups.map((group) => group.getAttribute('aria-expanded')),
		// ImageGenerationPlaceholder.svelte:80, rendered by ConsecutiveDetailsGroup.svelte:335 and ToolCallDisplay.svelte:391.
		placeholder: all('[data-cy="image-generation-placeholder"]').length,
		// ToolCallDisplay.svelte:213-218: the lone tool-call row has role but no aria-expanded.
		toolRow: all('div[role="button"]:not([aria-expanded])').length,
		// Collapsible.svelte:74-77: the reasoning toggle is a <button> with aria-expanded and no
		// aria-label; StatusHistory and Citations label theirs, UserMessage's sits outside the reply.
		reasoning: all('#response-content-container button[aria-expanded]:not([aria-label])').length,
		// ToolCallDisplay.svelte:221 (isActive), ConsecutiveDetailsGroup.svelte:250 (hasActiveToolCalls).
		shimmer: all('.shimmer').length,
		// Image.svelte:78, the image ocu-image-placeholder.e2e.ts asserts.
		image: all('[data-cy="image"]').length,
		// MessageInput.svelte:2550-2554: the page's stop button, outside #messages-container, exists
		// only while it is shown.
		stop: document.querySelector('button[aria-label="停止"]') !== null
	};
}

const firstLine = (error: unknown) =>
	(error instanceof Error ? error.message : String(error)).split('\n')[0].slice(0, 200);

/**
 * Samples the reply's structure every 250 ms from now: evaluate, wait, evaluate again, so two
 * evaluations never overlap. stop() ends the loop, awaits the evaluation in flight and resolves,
 * every time it is called, to the start time (epoch ms) and the collapsed samples.
 */
export function sampleMessages(page: Pick<Page, 'evaluate'>) {
	const startedAt = Date.now();
	const samples: Sample[] = [];
	let running = true;
	let wake = () => {};
	const loop = (async () => {
		while (running) {
			const t = Date.now() - startedAt;
			try {
				samples.push({ t, ...(await page.evaluate(countMessages)) });
			} catch (error) {
				// A closed or navigating page: record it and keep sampling until stop().
				samples.push({ t, error: firstLine(error) });
			}
			if (!running) break;
			await new Promise<void>((resolve) => {
				const timer = setTimeout(resolve, INTERVAL_MS);
				wake = () => {
					clearTimeout(timer);
					resolve();
				};
			});
		}
	})();
	let stopped: Promise<{ startedAt: number; ranges: Range[] }> | undefined;
	return {
		stop() {
			running = false;
			wake();
			stopped ??= loop.then(() => ({ startedAt, ranges: collapseSamples(samples) }));
			return stopped;
		}
	};
}
