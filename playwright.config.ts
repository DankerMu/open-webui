import { defineConfig } from '@playwright/test';

// UI smoke baseline (docs/agents/verification-matrix.md, linked from
// AGENTS.md ## Verification Matrix). The dev servers are
// started by `make dev-bg` (scripts/dev-bg.sh) — Playwright reuses them.
export default defineConfig({
	testDir: './e2e',
	// *.e2e.ts keeps Playwright specs out of Vitest's default **/*.spec.ts glob.
	testMatch: '**/*.e2e.ts',
	testIgnore: '**/ocu-*.e2e.ts',
	// Every shard starts on a cold dev server; warm it once instead of relying on spec order.
	// Then sign the owner in once for the specs that use ./ocu-auth (#1189).
	globalSetup: ['./e2e/dev-warm-up.ts', './e2e/owner-sign-in.ts'],
	timeout: 30_000,
	// First navigation compiles the route in Vite dev; on a cold CI runner that exceeds
	// Playwright's 5s default expect timeout (observed: /auth locator not found at 5.9s).
	expect: { timeout: 20_000 },
	retries: 0,
	reporter: [['list']],
	use: {
		baseURL: process.env.BASE_URL ?? 'http://localhost:5173',
		screenshot: 'only-on-failure',
		trace: 'retain-on-failure'
	},
	webServer: {
		command: 'bash scripts/dev-bg.sh start',
		url: 'http://localhost:5173/',
		reuseExistingServer: true,
		timeout: 180_000
	}
});
