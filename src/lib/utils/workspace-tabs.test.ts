import { describe, expect, it } from 'vitest';
import {
	WORKSPACE_TABS,
	visibleWorkspaceTabs,
	workspaceLanding,
	canOpenWorkspaceRoute,
	canEnterWorkspace
} from './workspace-tabs';

// Expected order, addresses, visibility and landing:
// openspec/changes/webui-skill-center/specs/webui-workspace-tabs/spec.md.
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

	it.each([
		['models', ['models', 'skills']],
		['skills', ['skills']],
		['knowledge', ['skills', 'knowledge']],
		['prompts', ['skills', 'prompts']],
		['tools', ['skills', 'tools']]
	] as const)('includes skills for a user with workspace.%s alone', (id, expected) => {
		expect(ids(member(id), PLUGINS_ON)).toEqual(expected);
	});

	it('shows the pair workspace.models and workspace.skills as exactly those two tabs, in order', () => {
		expect(ids(member('skills', 'models'), PLUGINS_ON)).toEqual(['models', 'skills']);
	});

	it('hides the tools tab from a user with workspace.tools when plugins are off', () => {
		expect(ids(member('tools'), PLUGINS_OFF)).toEqual(['skills']);
	});

	it('shows a user without workspace permissions only skills', () => {
		expect(ids(member(), PLUGINS_ON)).toEqual(['skills']);
		expect(ids({ role: 'user', permissions: {} }, PLUGINS_ON)).toEqual(['skills']);
	});

	it('ignores a permission that is present but off', () => {
		expect(
			ids({ role: 'user', permissions: { workspace: { models: false } } }, PLUGINS_ON)
		).toEqual(['skills']);
	});

	it('needs a verified user, and a loaded plugin flag only for tools', () => {
		expect(ids(undefined, undefined)).toEqual([]);
		expect(ids(member('tools'), undefined)).toEqual(['skills']);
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
		['knowledge', '/workspace/skills'],
		['prompts', '/workspace/skills'],
		['tools', '/workspace/skills']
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

	it('sends a user with only tools permission to skills when plugins are off', () => {
		expect(land(member('tools'), PLUGINS_OFF)).toBe('/workspace/skills');
	});

	it('sends a verified user without workspace permissions to skills', () => {
		expect(land(member(), PLUGINS_ON)).toBe('/workspace/skills');
		expect(land(undefined, undefined)).toBe('/');
	});
});

describe('workspace entry and subpage guards', () => {
	const route = (section: string) => '/(app)/workspace/' + section;

	it.each([undefined, null, { ...member('models', 'skills'), role: 'pending' }, {}])(
		'keeps unverified viewers outside both menus, the tabs and the center',
		(user) => {
			expect(canEnterWorkspace(user)).toBe(false);
			expect(ids(user, PLUGINS_ON)).toEqual([]);
			expect(canOpenWorkspaceRoute(user, PLUGINS_ON, route('skills'))).toBe(false);
			expect(workspaceLanding(user, PLUGINS_ON)).toBe('/');
		}
	);

	it.each(['skills/create', 'skills/edit'])('protects %s separately from reading', (page) => {
		const consumer = member('skills_import', 'models');
		expect(canEnterWorkspace(consumer)).toBe(true);
		expect(canEnterWorkspace(member())).toBe(true);
		expect(canOpenWorkspaceRoute(consumer, PLUGINS_OFF, route('skills'))).toBe(true);
		expect(canOpenWorkspaceRoute(consumer, PLUGINS_OFF, route(page))).toBe(false);
		expect(canOpenWorkspaceRoute(member('skills'), PLUGINS_OFF, route(page))).toBe(true);
		expect(canOpenWorkspaceRoute(ADMIN, PLUGINS_OFF, route(page))).toBe(true);
	});

	it.each(['models', 'knowledge', 'prompts', 'tools'])('keeps the %s guard', (id) => {
		expect(canOpenWorkspaceRoute(member(), PLUGINS_ON, route(id))).toBe(false);
		expect(canOpenWorkspaceRoute(member(id), PLUGINS_ON, route(id + '/create'))).toBe(true);
		expect(canOpenWorkspaceRoute(member(id), PLUGINS_OFF, route(id))).toBe(id !== 'tools');
	});
});
