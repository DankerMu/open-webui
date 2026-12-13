## Why

Issue #1141: `Modal.svelte` and `ConfirmDialog.svelte`, the dialogs of most of the app, clean up fully only when they are closed through `show = false`. When the component is destroyed while open, `onDestroy` does less.

- **What is left behind.** The `window` keydown listener and, for `Modal`, the capture `pointerdown` listener on `document` stay attached, and `document.body.style.overflow` stays `hidden`.
- **When it happens.** An owner unmounted by a client-side navigation, or an `{#if}` that turns false while the dialog is open.
- **The effect.** Each such dialog leaves two closures on global objects and an inline scroll lock on `body`. The scroll lock stays until a later dialog closes normally.

Owner decision (#1141, 2026-12-13): `ConfirmDialog.svelte` is fixed together with `Modal`.

## What Changes

- In each of the two components, one function holds the close branch's clean-up, and both the close branch and `onDestroy` call it. The clean-up:
  - deactivates and clears the focus trap;
  - removes the listeners the open branch added;
  - removes the node;
  - writes `document.body.style.overflow = 'unset'`.
- It runs only for an instance that opened, and at most once per opening. A dialog destroyed without ever opening, or after it was closed, touches nothing; it does not unlock another dialog's scroll lock.
- Stacked dialogs keep today's behaviour: the close branch already writes `'unset'` unconditionally, and the destroy path now does the same. A shared scroll-lock counter is out of scope.

## Triage

```text
Issue type: bugfix (resource and state leak)
Fixture level: compact
Upstream suggested level: absent
Blast radius: two inherited shared components (Modal imported by 61 .svelte files, ConfirmDialog by 49); only their destroy-while-open path changes
Selected risk packs: shared entry point / legacy compatibility; concurrency / shared state (see tasks.md)
Evidence floor: new Modal.test.ts and ConfirmDialog.test.ts, red first; make test-frontend, make typecheck, make lint-scoped, make fmt-check, make verify-ui
```

Compact, overriding the contract's expanded for a shared entry point:

- the open path, the close path and every prop are unchanged;
- only the teardown after an open is completed;
- the close path's behaviour is pinned by guard cases;
- what must be preserved is named in tasks.md: the open and close paths, and `show = false` in `onDestroy`.

`design.md` is omitted.

## Capabilities

### New Capabilities

- `dialog-teardown`: a dialog destroyed while open releases everything its opening took.

### Modified Capabilities

None.

## Impact

- `src/lib/components/common/Modal.svelte`, `src/lib/components/common/ConfirmDialog.svelte`.
- New `src/lib/components/common/Modal.test.ts` and `ConfirmDialog.test.ts`.
