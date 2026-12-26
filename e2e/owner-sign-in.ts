import { chromium, expect, type FullConfig, type Page } from '@playwright/test';
import { finishOnboarding, ownerCredentials } from './ocu-auth';
import { OWNER_STATE_VARIABLE } from './owner-state';

// Global setup outside a test ignores the config's expect timeout and waits 5 s; the first
// load of / on a cold Vite dev server takes longer, as the 20 s config timeout records.
const UI_TIMEOUT = 20_000;

// The owner signs in once per run: each --repeat-each repetition and each restart after a
// failure starts a new worker, and per-worker sign-ins exceed the backend's 15 per 3 min
// limiter (#1189). Workers read the state through owner-state.ts.
export default async function ownerSignIn(config: FullConfig): Promise<void> {
	const baseURL = config.projects[0]?.use.baseURL;
	if (!baseURL) throw new Error('owner sign-in: the Playwright config has no baseURL');
	const browser = await chromium.launch();
	try {
		const context = await browser.newContext({ baseURL });
		const page = await context.newPage();
		await page.goto('/auth');
		await submitSignIn(page, ownerCredentials());
		process.env[OWNER_STATE_VARIABLE] = JSON.stringify(await context.storageState());
	} finally {
		await browser.close();
	}
}

export async function submitSignIn(page: Page, account: { email: string; password: string }) {
	await expect(page.locator('input[type="email"], input[name="email"]').first()).toBeVisible({
		timeout: UI_TIMEOUT
	});
	// Native input events preserve bindings without credential-bearing locator.fill call logs.
	await page.evaluate(({ email, password }) => {
		for (const [selector, value] of [
			['input[type="email"], input[name="email"]', email],
			['input[type="password"]', password]
		]) {
			const input = document.querySelector<HTMLInputElement>(selector);
			if (!input) throw new Error('Login input is unavailable');
			const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
			if (!setter) throw new Error('Login input value setter is unavailable');
			setter.call(input, value);
			input.dispatchEvent(new Event('input', { bubbles: true }));
		}
	}, account);
	await page.locator('button[type="submit"]').first().click();
	await page.waitForURL(/\/$|\/c\//, { timeout: 20_000 });
	await expect(page.locator('button[aria-label="Controls"]')).toBeVisible({ timeout: UI_TIMEOUT });
	await finishOnboarding(page);
}
