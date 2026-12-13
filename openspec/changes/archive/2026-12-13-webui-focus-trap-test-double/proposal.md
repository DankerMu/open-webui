## Why

Issue #1142: five Vitest files open a `Modal` or `ConfirmDialog`, so the dialog creates its focus trap, and each carries its own inline `vi.mock('focus-trap', …)`. The eleven-line stub is the same in each file, but it is explained by three different comments, or by none. `AGENTS.md` § Code Canonicality asks for one implementation of the same logic. More dialog tests are planned. If the stub ever needs another method, every copy must be found and changed.

## What Changes

- One module, `test/focus-trap-double.ts`, exports the stub's `createFocusTrap` and carries the one comment that says why the real trap cannot run in jsdom.
- Each of the five files replaces its inline block with `vi.mock('focus-trap', () => import('<relative path>/test/focus-trap-double'))`. This is the pattern already used for `test/KnowledgeDouble.svelte` and `test/PdfViewerDouble.svelte`.
- No production change. No Vitest setup file.

## Triage

```text
Issue type: test
Fixture level: none
Upstream suggested level: absent (issue: test files only, no production change)
Blast radius: five Vitest files and one new test helper; no runtime behavior
Selected risk packs: none (test-only; see tasks.md)
Evidence floor: no inline stub left; removing the mock from one file turns that file red; make test-frontend, make typecheck, make lint-scoped, make fmt-check, make anti-drift
```

`design.md` is omitted at fixture level `none`.

## Capabilities

### New Capabilities

- `frontend-test-doubles`: `focus-trap` is replaced in Vitest through one shared double under `test/`, not an inline copy per file.

### Modified Capabilities

None.

## Impact

- **New**: `test/focus-trap-double.ts`.
- **Changed**: the five test files that mock `focus-trap`.
