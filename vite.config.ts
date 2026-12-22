import { sveltekit } from '@sveltejs/kit/vite';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

import { viteStaticCopy } from 'vite-plugin-static-copy';

const backendTarget = process.env.WEBUI_BACKEND_URL || 'http://localhost:8080';
const uiProxyHarness = process.env.OCU_UI_PROXY_HARNESS === 'true';
const harnessCacheDir = uiProxyHarness ? process.env.OCU_UI_VITE_CACHE_DIR : undefined;
if (uiProxyHarness && !harnessCacheDir) {
	throw new Error('OCU_UI_VITE_CACHE_DIR is required for the isolated UI harness');
}
const svelteKitOutDir = uiProxyHarness ? process.env.OCU_UI_SVELTEKIT_OUT_DIR : '.svelte-kit';
if (!svelteKitOutDir) {
	throw new Error('OCU_UI_SVELTEKIT_OUT_DIR is required for the isolated UI harness');
}

// Any watched write outside app source reloaded the page under test: Tailwind makes every
// tracked text file a dependency of src/tailwind.css, and .run/ scratch holds .html and
// tsconfig.json files (#1247). Under the root, watch only these paths, what is inside them
// and their ancestor directories, plus root dotenv files; compare whole path segments.
const repoRoot = path.dirname(fileURLToPath(import.meta.url));
const appSource = [
	'src',
	'static',
	svelteKitOutDir,
	'vite.config.ts',
	'svelte.config.js',
	'tailwind.config.js',
	'postcss.config.js',
	'tsconfig.json'
].map((entry) => path.relative(repoRoot, path.resolve(repoRoot, entry)).split(path.sep));

function outsideAppSource(file: string) {
	const relative = path.relative(repoRoot, path.resolve(file));
	if (relative === '..' || relative.startsWith(`..${path.sep}`)) return false;
	const segments = relative ? relative.split(path.sep) : [];
	if (segments.length === 1 && /^\.env(\.|$)/.test(segments[0])) return false;
	return !appSource.some((entry) =>
		entry.every((segment, index) => index >= segments.length || segments[index] === segment)
	);
}

export default defineConfig({
	// Keep the harness optimizer from replacing dependency generations used by a live default frontend.
	...(uiProxyHarness ? { cacheDir: harnessCacheDir } : {}),
	plugins: [
		sveltekit(),
		viteStaticCopy({
			targets: [
				{
					src: 'node_modules/onnxruntime-web/dist/*.jsep.*',

					dest: 'wasm'
				}
			]
		})
	],
	// Vitest/jsdom must resolve Svelte's browser export instead of Node's server export.
	...(process.env.VITEST === 'true'
		? {
				test: {
					// Keep copied build snapshots out of test discovery.
					include: [
						'src/**/*.{test,spec}.?(c|m)[jt]s?(x)',
						'e2e/**/*.test.ts',
						'scripts/**/*.{test,spec}.?(c|m)[jt]s?(x)'
					],
					server: { deps: { inline: [/^svelte(?:\/.*)?$/] } }
				},
				resolve: { conditions: ['browser'] },
				ssr: { resolve: { conditions: ['browser'] } }
			}
		: {}),
	define: {
		APP_VERSION: JSON.stringify(process.env.npm_package_version),
		APP_BUILD_HASH: JSON.stringify(process.env.APP_BUILD_HASH || 'dev-build')
	},
	build: {
		sourcemap: true
	},
	server: {
		// nginx's upstream Host is an alias; permit it only in the owned proxy browser harness.
		...(uiProxyHarness ? { allowedHosts: ['ocu_proxy_webui'] } : {}),
		// Vitest's watch mode must keep seeing e2e/ and scripts/ tests.
		...(process.env.VITEST === 'true' ? {} : { watch: { ignored: outsideAppSource } }),
		proxy: {
			'/api': {
				target: backendTarget,
				changeOrigin: true,
				ws: true
			},
			'/ollama': {
				target: backendTarget,
				changeOrigin: true
			},
			'/openai': {
				target: backendTarget,
				changeOrigin: true
			},
			'/oauth': {
				target: backendTarget,
				changeOrigin: true
			},
			'/ws': {
				target: backendTarget,
				changeOrigin: true,
				ws: true
			}
		}
	},
	worker: {
		format: 'es'
	},
	esbuild: {
		pure: process.env.ENV === 'dev' ? [] : ['console.log', 'console.debug', 'console.error']
	}
});
