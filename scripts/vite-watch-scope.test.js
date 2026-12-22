// A write outside app source must not reach a page connected to a Vite dev server of
// this checkout (#1247). The oracle is the dev server's own log: Vite writes the reload
// line in the same step as the message to the page.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import { loadConfigFromFile } from 'vite';
import { afterAll, describe, expect, it } from 'vitest';

const root = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
// N = max(2 × the slowest latency in unit-red.log, 1000 ms). The latencies there are
// below 0.2 s on macOS, so N = 1000 ms.
const QUIET_MS = 1000;
const READY_MS = 60_000;
const LINE_MS = 15_000;
const FETCH_MS = 30_000;
// Tracked files outside app source that Tailwind's source scan makes dependencies of
// src/tailwind.css. A non-.py backend file: an mtime bump on a .py file would restart a
// `make dev` backend that runs with --reload.
const TRACKED = [
	'docs/office-editing.md',
	'openspec/glossary.md',
	'e2e/smoke.e2e.ts',
	'backend/dev.sh',
	'AGENTS.md'
];
// The control: in a live page its change is a CSS hot update with identical CSS.
const CONTROL = 'src/tailwind.css';
const RELOAD = /page reload|full-reload|changed tsconfig file|hmr update/;
const ANSI = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, 'g');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const bump = (file) => fs.utimesSync(file, new Date(), new Date());
const digest = (rel) =>
	createHash('sha256')
		.update(fs.readFileSync(path.join(root, rel)))
		.digest('hex');

async function freePort() {
	const server = net.createServer().listen(0, '127.0.0.1');
	await once(server, 'listening');
	const { port } = server.address();
	server.close();
	await once(server, 'close');
	return port;
}

// The child is Node running Vite itself, with no wrapper process. It stays in the test
// run's process group, so an interrupt of the run (the terminal's SIGINT, a group kill)
// reaches it directly. Nothing in the test can stop it then: a terminated Vitest worker
// thread runs no exit hook and no afterAll.
function startVite(port, env) {
	const vite = path.join(root, 'node_modules/.bin/vite');
	const args = [vite, 'dev', '--port', String(port), '--strictPort', '--host', '127.0.0.1'];
	const child = spawn(process.execPath, args, { cwd: root, env });
	const lines = [];
	for (const stream of [child.stdout, child.stderr]) {
		readline.createInterface({ input: stream }).on('line', (line) => {
			lines.push({ at: Date.now(), text: line.replace(ANSI, '') });
		});
	}
	return { child, lines };
}

// SIGKILL at once: after the generated module is loaded, a SIGTERM to Vite alone did not
// end it within 5 s (measured; the cause is not established). Its esbuild child exits by
// itself when Vite's end closes its stdin. The server is disposable and its scratch
// directory is removed right after.
async function stopVite({ child }) {
	if (child.exitCode !== null || child.signalCode !== null) return;
	const exited = once(child, 'exit');
	child.kill('SIGKILL');
	await exited;
}

async function waitForLine(vite, from, test, ms) {
	for (const end = Date.now() + ms; Date.now() < end; await sleep(50)) {
		const hit = vite.lines.slice(from).find((line) => test(line.text));
		if (hit) return hit;
		if (vite.child.exitCode !== null) break;
	}
	return undefined;
}

function printLatencies(writes, lines) {
	const t0 = writes[0].at;
	for (const write of writes) {
		const line = lines.find((entry) => entry.text.includes(write.path));
		const arrival = line
			? `line +${line.at - t0} ms (latency ${line.at - write.at} ms)`
			: 'no line';
		console.log(`write +${write.at - t0} ms ${write.path}: ${arrival}`);
	}
	for (const line of lines) console.log(`+${line.at - t0} ms ${line.text}`);
}

describe('Vite dev server watch scope', () => {
	const hashes = () => Object.fromEntries([...TRACKED, CONTROL].map((rel) => [rel, digest(rel)]));
	let scratch;
	let before;
	let vite;

	afterAll(async () => {
		if (vite) await stopVite(vite);
		if (!scratch) return;
		fs.rmSync(scratch, { recursive: true, force: true });
		expect(
			hashes(),
			'bumped tracked files keep their content (a concurrent edit to one of them in this checkout also fails this)'
		).toEqual(before);
		expect(fs.existsSync(scratch), 'the scratch directory is removed').toBe(false);
	}, 20_000);

	// Vitest's 5 s default cannot cover the server start and Tailwind's source scan.
	it('reloads a connected page only for app source writes', { timeout: 180_000 }, async () => {
		before = hashes();
		fs.mkdirSync(path.join(root, '.run'), { recursive: true });
		scratch = fs.mkdtempSync(path.join(root, '.run', 'vite-watch-scope-'));
		const outDir = path.join(scratch, 'svelte-kit');
		fs.mkdirSync(path.join(scratch, 'x', 'svelte-kit'), { recursive: true });
		const port = await freePort();
		vite = startVite(port, {
			PATH: process.env.PATH,
			HOME: process.env.HOME,
			...(process.env.TMPDIR ? { TMPDIR: process.env.TMPDIR } : {}),
			OCU_UI_PROXY_HARNESS: 'true',
			OCU_UI_SVELTEKIT_OUT_DIR: outDir,
			OCU_UI_VITE_CACHE_DIR: path.join(scratch, 'vite-cache')
		});
		const ready = await waitForLine(vite, 0, (text) => text.includes('Local:'), READY_MS);
		expect(ready, `vite dev is ready:\n${vite.lines.map((l) => l.text).join('\n')}`).toBeTruthy();

		const origin = `http://127.0.0.1:${port}`;
		const appJs = path.join(outDir, 'generated/client/app.js');
		const warm = [`/${CONTROL}`, `/@fs${appJs}`];
		const statuses = [];
		for (const url of warm) {
			statuses.push((await fetch(origin + url, { signal: AbortSignal.timeout(FETCH_MS) })).status);
		}
		expect(statuses, `warm-up ${warm.join(', ')}`).toEqual([200, 200]);

		const from = vite.lines.length;
		const writes = [];
		const write = (file, change) => {
			change(file);
			writes.push({ path: path.relative(root, file), at: Date.now() });
		};
		write(path.join(scratch, 'x', 'a.html'), (file) => fs.writeFileSync(file, '<p>x</p>\n'));
		write(path.join(scratch, 'x', 'svelte-kit', 'tsconfig.json'), (file) =>
			fs.writeFileSync(file, '{}\n')
		);
		for (const rel of TRACKED) write(path.join(root, rel), bump);
		write(path.join(root, CONTROL), bump);
		const isControl = (text) => text.includes('hmr update') && text.includes(`/${CONTROL}`);
		await waitForLine(vite, from, isControl, LINE_MS);
		await sleep(QUIET_MS);
		const seen = vite.lines.slice(from).filter((line) => RELOAD.test(line.text));
		printLatencies(writes, seen);
		expect(
			seen.map((line) => line.text),
			`reload and update lines from the first ignored write to the end of the ${QUIET_MS} ms quiet period (a concurrent edit under src/ in this checkout also fails this)`
		).toEqual([expect.stringMatching(/hmr update .*\/src\/tailwind\.css/)]);

		const outDirFrom = vite.lines.length;
		bump(appJs);
		const names = (text) =>
			text.includes('page reload') && text.includes('generated/client/app.js');
		await waitForLine(vite, outDirFrom, names, LINE_MS);
		const outDirLines = vite.lines.slice(outDirFrom).map((line) => line.text);
		expect(outDirLines, 'a change in the outDir generated/ is still seen').toContainEqual(
			expect.stringMatching(/page reload .*generated\/client\/app\.js/)
		);
	});
});

const CASE = '.run/watch-scope-case';
const OUTSIDE = path.resolve(root, '..', 'outside-the-checkout', 'x');
const CONFIG_FILES = [
	'vite.config.ts',
	'svelte.config.js',
	'tailwind.config.js',
	'postcss.config.js',
	'tsconfig.json'
];

async function loadIgnored(env) {
	const keys = [
		'VITEST',
		'OCU_UI_PROXY_HARNESS',
		'OCU_UI_SVELTEKIT_OUT_DIR',
		'OCU_UI_VITE_CACHE_DIR'
	];
	const saved = keys.map((key) => [key, process.env[key]]);
	try {
		for (const key of keys) delete process.env[key];
		Object.assign(process.env, env);
		const file = path.join(root, 'vite.config.ts');
		const loaded = await loadConfigFromFile({ command: 'serve', mode: 'development' }, file, root);
		// sveltekit() is async: settle it while this env is set, or its svelte.config.js
		// import runs later under the next case's env.
		await Promise.all(loaded.config.plugins ?? []);
		return loaded.config.server?.watch?.ignored;
	} finally {
		for (const [key, value] of saved) {
			if (value === undefined) delete process.env[key];
			else process.env[key] = value;
		}
	}
}

function verdicts(ignored, watched, skipped) {
	const judge = (rel) =>
		typeof ignored === 'function' ? ignored(path.resolve(root, rel)) : 'no matcher';
	const actual = [...watched, ...skipped].map((rel) => [rel, judge(rel)]);
	const expected = [...watched.map((rel) => [rel, false]), ...skipped.map((rel) => [rel, true])];
	return { actual, expected };
}

describe('Vite dev watch matcher from the real config', () => {
	it('harness: watches its own outDir and the path down to it', async () => {
		const ignored = await loadIgnored({
			OCU_UI_PROXY_HARNESS: 'true',
			OCU_UI_SVELTEKIT_OUT_DIR: path.join(root, CASE, 'svelte-kit'),
			OCU_UI_VITE_CACHE_DIR: path.join(root, CASE, 'vite-cache')
		});
		const { actual, expected } = verdicts(
			ignored,
			[
				'',
				'src/x',
				'static/x',
				...CONFIG_FILES,
				'.env',
				'.env.local',
				'.run',
				CASE,
				`${CASE}/svelte-kit`,
				`${CASE}/svelte-kit/generated/x`,
				OUTSIDE
			],
			[
				'docs/x',
				'.run/other/a.html',
				`${CASE}/other`,
				'backend/x',
				'AGENTS.md',
				'src-other/x',
				'.svelte-kit/generated/x'
			]
		);
		expect(actual).toEqual(expected);
	});

	it('default: watches .svelte-kit and matches whole path segments', async () => {
		const ignored = await loadIgnored({});
		const { actual, expected } = verdicts(
			ignored,
			[
				'',
				'src/x',
				'static/x',
				...CONFIG_FILES,
				'.env',
				'.env.local',
				'.svelte-kit',
				'.svelte-kit/generated/x',
				OUTSIDE
			],
			[
				'.run',
				`${CASE}/svelte-kit/generated/x`,
				'docs/x',
				'AGENTS.md',
				'vite.config.ts.timestamp-1.mjs'
			]
		);
		expect(actual).toEqual(expected);
	});

	it('harness: rejects a missing outDir', async () => {
		const env = {
			OCU_UI_PROXY_HARNESS: 'true',
			OCU_UI_VITE_CACHE_DIR: path.join(root, CASE, 'vite-cache')
		};
		await expect(loadIgnored(env)).rejects.toThrow(
			'OCU_UI_SVELTEKIT_OUT_DIR is required for the isolated UI harness'
		);
	});

	it('Vitest: sets no watch ignore', async () => {
		expect(await loadIgnored({ VITEST: 'true' })).toBeUndefined();
	});
});
