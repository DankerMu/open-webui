import { test as base, expect, type APIRequestContext, type Page } from '@playwright/test';
import { readOwnerState, type OwnerState } from './owner-state';

// The owner signed in once in global setup (owner-sign-in.ts); each context gets its own copy.
export const test = base.extend<Record<string, never>, { ownerState: OwnerState }>({
	ownerState: [
		// eslint-disable-next-line no-empty-pattern -- Playwright requires a destructured first argument
		async ({}, use) => {
			await use(readOwnerState());
		},
		{ scope: 'worker' }
	],
	storageState: async ({ ownerState }, use) => {
		await use(ownerState);
	}
});

export async function openAuthenticatedPage(page: Page, path = '/') {
	await page.goto(path);
	await expect(page.locator('button[aria-label="Controls"]')).toBeVisible();
	await finishOnboarding(page);
}

export async function finishOnboarding(page: Page) {
	const changelog = page.getByRole('dialog').filter({
		has: page.getByRole('heading', { name: /^What's New in / })
	});
	if (await changelog.isVisible()) {
		await changelog.getByRole('button', { name: "Okay, Let's Go!" }).click();
		// Explicit: global setup (owner-sign-in.ts) ignores the config expect timeout.
		await expect(changelog).toBeHidden({ timeout: 20_000 });
	}
}

/** The signed-in owner (the harness admin) as an API caller, for admin config set-up and restore. */
export type Admin = { request: APIRequestContext; headers: { Authorization: string } };

export async function admin(page: Page): Promise<Admin> {
	const token = await page.evaluate(() => localStorage.token);
	return { request: page.request, headers: { Authorization: `Bearer ${token}` } };
}

export async function post(api: Admin, path: string, data?: unknown) {
	const response = await api.request.post(path, { headers: api.headers, data });
	expect(response.status(), path).toBe(200);
	return response.json();
}

export function ownerCredentials() {
	const email = process.env.OCU_E2E_EMAIL ?? process.env.SEED_EMAIL;
	const password = process.env.OCU_E2E_PASSWORD ?? process.env.SEED_PASSWORD;
	if (!email || !password) throw new Error('Browser owner credentials are required');
	return { email, password };
}
