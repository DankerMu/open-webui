// The browser owner's signed-in storage state, handed from the global setup (owner-sign-in.ts)
// to every worker in one environment variable: global setup runs in the runner process, and
// each worker is forked with its environment. No file holds the session token.
// Imports no Playwright runtime so the unit test needs no browser.
import type { BrowserContext } from '@playwright/test';

export type OwnerState = Awaited<ReturnType<BrowserContext['storageState']>>;

export const OWNER_STATE_VARIABLE = 'E2E_OWNER_STATE';

// Read inside a fixture body, never at import: `playwright test --list` loads the specs
// without running global setup.
export function readOwnerState(env: NodeJS.ProcessEnv = process.env): OwnerState {
	const value = env[OWNER_STATE_VARIABLE];
	if (!value)
		throw new Error(
			`${OWNER_STATE_VARIABLE} is not set: the owner sign-in global setup did not run`
		);
	try {
		return JSON.parse(value);
	} catch {
		// The parse error quotes the value, a session token; neither its message nor a cause leaves.
		throw new Error(`${OWNER_STATE_VARIABLE} does not hold a JSON storage state`);
	}
}
