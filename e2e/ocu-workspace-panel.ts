import { expect, type Page } from '@playwright/test';
import type { OcuWorkspaceState } from '../src/lib/stores/ocu';

function workspaceOpen(page: Page, target: string) {
	return page.evaluate(async (id) => {
		// Import in the page to read the live Vite store instances.
		const storesPath = '/src/lib/stores/index.ts';
		const workspacePath = '/src/lib/stores/ocu.ts';
		const { chatId } = await import(/* @vite-ignore */ storesPath);
		const { ocuWorkspaces } = await import(/* @vite-ignore */ workspacePath);
		let current: string | undefined;
		let workspace: OcuWorkspaceState | undefined;
		chatId.subscribe((value: string) => (current = value))();
		ocuWorkspaces.subscribe(
			(states: Record<string, OcuWorkspaceState>) => (workspace = states[id])
		)();
		return current === id && workspace && workspace.phase !== 'loading'
			? workspace.open
			: undefined;
	}, target);
}

export async function workspaceFilesPanel(page: Page, chatId: string, label = 'Workspace Files') {
	await expect(page).toHaveURL(`/c/${chatId}`);
	await expect(page.locator('#chat-pane')).toBeVisible();
	const panel = page.getByRole('region', { name: label });
	const closedEntry = page.getByRole('button', { name: label, exact: true, pressed: false });
	// A nonempty first listing can open the panel after the chat pane appears.
	await expect
		.poll(
			async () => {
				const open = await workspaceOpen(page, chatId);
				if (open === undefined) return false;
				return open ? panel.isVisible() : closedEntry.isVisible();
			},
			{ message: 'The current workspace has settled and its controls reflect it' }
		)
		.toBe(true);
	if (!(await panel.isVisible())) await closedEntry.click();
	await expect(panel).toBeVisible();
	return panel;
}

export async function openWorkspacePanel(page: Page, chatId: string, label?: string) {
	await page.goto(`/c/${chatId}`);
	return workspaceFilesPanel(page, chatId, label);
}
