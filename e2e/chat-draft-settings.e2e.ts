import { expect } from '@playwright/test';
import { openNewChat, sendLog, stubSend, uiSettings } from './chat-send-fixtures';
import { test } from './ocu-auth';

// Opening a chat page with a saved draft must not write the shared user settings (#1259). The draft
// carries `toolApprovalMode`; restoring it must set the page's mode only. uiSettings answers any
// settings write the page makes, so a regression cannot store a patched `ui` for the shared admin.

// Same seeded owner defaults as smoke.e2e.ts; owner-sign-in.ts signs in once per run.
process.env.SEED_EMAIL ??= 'admin@harness.local';
process.env.SEED_PASSWORD ??= 'harness-admin-pw';

const DRAFT = 'draft kept for the settings write check';

test.beforeEach(async ({ page }) => {
	await stubSend(page);
});

test.afterEach(({ page }, testInfo) => sendLog(page, testInfo));

test('opening a chat page with a saved draft sends no settings write', async ({ page }) => {
	const writes = await uiSettings(page, {});
	await page.evaluate(
		(draft) =>
			sessionStorage.setItem(
				'chat-input',
				JSON.stringify({ prompt: draft, toolApprovalMode: 'ask' })
			),
		DRAFT
	);
	await openNewChat(page);
	await expect(page.locator('#chat-input')).toContainText(DRAFT);
	await page.waitForLoadState('networkidle');
	expect(writes, 'the shared settings are not written on open').toEqual([]);
});
