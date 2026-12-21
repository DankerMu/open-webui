# Proposal

## Why

(#1203): `src/lib/components/chat/Messages/MultiResponseMessages.svelte:8` imports `updateChatById` from `$lib/apis/chats`. Nothing in the file uses it: `grep -n updateChatById` on the file prints only that line. An unused import is dead code (AGENTS.md § Code Canonicality). It also lists this component among the callers of `updateChatById`, the function (#1179) changed, which misleads anyone tracing that function.

## What Changes

Delete line 8, `import { updateChatById } from '$lib/apis/chats';`, and nothing else. The other imports, the markup and the component's behaviour stay as they are.

## Capabilities

No new or modified capabilities. This is behaviour-preserving cleanup, so the change uses `skip_specs: true`, as `2026-10-17-lifecycle-unused-runner` did, instead of inventing a requirement. Compact fixture; no design document.

## Impact

- Issue type: refactor (dead code)
- Fixture level: compact
- Blast radius: one import line of one Svelte component. No API, store, route or markup change.
- Selected risk packs: compatibility
- Evidence floor: the diff is exactly one deleted line; svelte-check's error count does not rise; the frontend unit suite and lint-scoped pass.
- Must preserve: every other import of the file, and every caller of `updateChatById` elsewhere (`grep -rln updateChatById src` minus this file is unchanged).

No other dead-code sweep of this file or its neighbours: report anything else found, do not fix it.
