import { describe, expect, it } from 'vitest';
import { WORKSPACE_TABS, visibleWorkspaceTabs, workspaceLanding } from './workspace-tabs';

// Expected order, addresses, visibility and landing:
// openspec/specs/webui-workspace-tabs/spec.md and openspec/changes/archive/2026-12-09-webui-agent-platform-foundation/tasks.md 5.1.
const ADMIN = { role: 'admin', permissions: {} };
const PLUGINS_ON = { features: { enable_plugins: true } };
const PLUGINS_OFF = { features: { enable_plugins: false } };

const member = (...granted: string[]) => ({
	role: 'user',
	permissions: { workspace: Object.fromEntries(granted.map((id) => [id, true])) }
});
const ids = (user: unknown, config: unknown) =>
	visibleWorkspaceTabs(user as never, config as never).map((tab) => tab.id);

describe('WORKSPACE_TABS', () => {
	it('lists agents, skills, knowledge, prompts, tools with their URL segments and addresses', () => {
		expect(WORKSPACE_TABS).toEqual([
			{ id: 'models', href: '/workspace/models' },
			{ id: 'skills', href: '/workspace/skills' },
			{ id: 'knowledge', href: '/workspace/knowledge' },
			{ id: 'prompts', href: '/workspace/prompts' },
			{ id: 'tools', href: '/workspace/tools' }
		]);
	});
});

describe('visibleWorkspaceTabs', () => {
	it('shows an administrator every tab with plugins on', () => {
		expect(ids(ADMIN, PLUGINS_ON)).toEqual(['models', 'skills', 'knowledge', 'prompts', 'tools']);
	});

	it('hides the tools tab from an administrator with plugins off', () => {
		expect(ids(ADMIN, PLUGINS_OFF)).toEqual(['models', 'skills', 'knowledge', 'prompts']);
	});

	it.each(['models', 'skills', 'knowledge', 'prompts', 'tools'])(
		'shows a user whose only permission is workspace.%s exactly that tab',
		(id) => {
			expect(ids(member(id), PLUGINS_ON)).toEqual([id]);
		}
	);

	it('shows the pair workspace.models and workspace.skills as exactly those two tabs, in order', () => {
		expect(ids(member('skills', 'models'), PLUGINS_ON)).toEqual(['models', 'skills']);
	});

	it('hides the tools tab from a user with workspace.tools when plugins are off', () => {
		expect(ids(member('tools'), PLUGINS_OFF)).toEqual([]);
	});

	it('shows a user without workspace permissions no tab', () => {
		expect(ids(member(), PLUGINS_ON)).toEqual([]);
		expect(ids({ role: 'user', permissions: {} }, PLUGINS_ON)).toEqual([]);
	});

	it('ignores a permission that is present but off', () => {
		expect(
			ids({ role: 'user', permissions: { workspace: { models: false } } }, PLUGINS_ON)
		).toEqual([]);
	});

	it('shows nothing before the user and config are loaded', () => {
		expect(ids(undefined, undefined)).toEqual([]);
		expect(ids(member('tools'), undefined)).toEqual([]);
		expect(ids(ADMIN, undefined)).toEqual(['models', 'skills', 'knowledge', 'prompts']);
	});
});

describe('workspaceLanding', () => {
	const land = (user: unknown, config: unknown) => workspaceLanding(user as never, config as never);

	it('sends an administrator to the agents tab, with plugins on or off', () => {
		expect(land(ADMIN, PLUGINS_ON)).toBe('/workspace/models');
		expect(land(ADMIN, PLUGINS_OFF)).toBe('/workspace/models');
	});

	it.each([
		['models', '/workspace/models'],
		['skills', '/workspace/skills'],
		['knowledge', '/workspace/knowledge'],
		['prompts', '/workspace/prompts'],
		['tools', '/workspace/tools']
	])('sends a user whose only permission is workspace.%s to %s', (id, href) => {
		expect(land(member(id), PLUGINS_ON)).toBe(href);
	});

	it('sends a user with workspace.models and workspace.skills to the agents tab', () => {
		expect(land(member('skills', 'models'), PLUGINS_ON)).toBe('/workspace/models');
	});

	it('sends a user with workspace.skills and workspace.knowledge to skills first', () => {
		expect(land(member('knowledge', 'skills'), PLUGINS_ON)).toBe('/workspace/skills');
	});

	it('sends a user with skills and every later tab to skills', () => {
		expect(land(member('tools', 'prompts', 'knowledge', 'skills'), PLUGINS_ON)).toBe(
			'/workspace/skills'
		);
	});

	it('sends a user whose only permission is workspace.tools to / when plugins are off', () => {
		expect(land(member('tools'), PLUGINS_OFF)).toBe('/');
	});

	it('sends a user without workspace permissions to /', () => {
		expect(land(member(), PLUGINS_ON)).toBe('/');
		expect(land(undefined, undefined)).toBe('/');
	});
});
