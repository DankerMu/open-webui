## 1. The dialogs' teardown

Facts found before the work (2026-12-13):

- **`Modal.svelte`** (160 lines, inherited, unchanged since the base):
  - **The open branch** `$: if (show && modalElement)` (`:61-88`):
    - moves the node to `document.body`;
    - creates and activates a focus trap;
    - adds a capture `pointerdown` listener on `document` and a `focusin` listener on the node;
    - adds a `keydown` listener on `window`;
    - sets `document.body.style.overflow = 'hidden'`.
  - **The close branch** `else if (modalElement)` (`:89-103`) undoes each of these and writes `'unset'`.
  - **`onDestroy`** (`:105-113`) sets `show = false`, deactivates the trap without clearing it, and removes the node if it is a child of `body`. It does not remove the `window` keydown listener or the `document` pointerdown listener, and it does not write `overflow`. The `focusin` listener is on the node and goes with it.
- **`ConfirmDialog.svelte`** (227 lines, inherited):
  - **The open branch** (`:82-88`, inside `$: if (mounted)`, so it waits for `onMount` to set `mounted`) moves the node, creates and activates a trap, adds the `window` keydown listener and sets `overflow` `hidden`.
  - **The close branch** (`:89-96`) deactivates the trap (without a null check), removes the listener and the node, and writes `'unset'`.
  - **`onDestroy`** (`:99-108`) removes the keydown listener whether or not the dialog opened, deactivates the trap, and removes the node if `modalElement` is set. It never writes `overflow`.
  - **`getContext('i18n')`** is read at initialisation (`:7`, `:19-20`), so a test mounts it with an `i18n` context, as `src/lib/components/chat/WorkspaceNotice.test.ts:13` does.
- **Both render the node inside `{#if show}`** (`Modal.svelte:116`, `ConfirmDialog.svelte:111`) with `in:` transitions only.
  - **Closing.** With no out transition, `show = false` removes the node in the same flush, and the `$:` close branch runs before `bind:this` clears `modalElement`.
  - **Mounting.** `createClassComponent` mounts with `intro: false`, so the cases need no `animate` stub unless they reopen a dialog.
- **`show` is a bindable prop.** Writing it in `onDestroy` updates an owner's `bind:show` variable (`node_modules/svelte/src/internal/client/reactivity/props.js:370-383`). An owner whose `{#if}` destroyed the dialog therefore sees `show` false, and the dialog does not pop up the next time the `{#if}` turns true. `Drawer.svelte:52` and `ImagePreview.svelte:39` do the same.
- **The precedent.** `Drawer.svelte` (`onDestroy` `:50-59`) and `ImagePreview.svelte` (`:37-47`) already clean up fully. `src/lib/components/common/Drawer.test.ts:100-118` asserts after `$destroy()` that the node is gone, that `overflow` is `'unset'` and that a later Escape does nothing.
- **The trap in tests.** Tests that open a dialog mock `focus-trap` through `test/focus-trap-double.ts` (#1142).
- **No navigation hook resets `overflow`.** `grep -rn "style.overflow" src` finds writes only in the dialogs, `Drawer`, `ImagePreview` and `DragGhost`.
- **Who uses them.** `Modal.svelte` is imported by 61 `.svelte` files and `ConfirmDialog.svelte` by 49 (`.run/queue/1141/modal-importers.txt`).

- [ ] 1.1 Tests first, shown red. Two new files, `src/lib/components/common/Modal.test.ts` and `ConfirmDialog.test.ts`. Each mounts its component directly with the focus-trap double; `ConfirmDialog` also gets an `i18n` context. Cases marked (red) fail before the change; (guard) cases pass before and after.
  - **(red) Destroyed while open.** Mount with `show: true` and `await tick()`.
    - **Preconditions**: `overflow` is `'hidden'`, and the node is a child of `document.body`.
    - **After the destroy**:
      - `overflow` is `'unset'`;
      - the node is gone;
      - `window.removeEventListener` received the same `keydown` handler that `window.addEventListener` received;
      - for `Modal`, `document.removeEventListener` received the same capture `pointerdown` handler (`true`). Filter the spies by event name, capture flag and handler identity: Svelte's own unmount also calls `removeEventListener`.
    - For `ConfirmDialog` only `overflow` is red; its listener removal is already done today.
  - **(guard) `ConfirmDialog` destroyed while open ignores a later Enter.** After the destroy, an Enter keydown on `window`, then `await tick()` (the confirm handler awaits a tick before it calls `onConfirm`, `:65-68`), and `onConfirm` has not been called. For `Modal`, an Escape after the destroy cannot show a leak (the node is gone), so the spies are its evidence.
  - **(guard) Closed through `show`.** `$set({ show: false })` and `await tick()`: the node is gone, `overflow` is `'unset'` and the listeners are removed, as today.
  - **(guard) Destroyed without opening.** Mount with `show: false`, preset `overflow` to a sentinel, and destroy. Nothing throws, no node of the dialog is left under `body`, and the sentinel is unchanged.
  - **(guard) Closed, then destroyed, under another lock.**
    - Close through `show` and `await tick()`.
    - Then set `overflow` to a sentinel, standing for another dialog's lock, and destroy.
    - The sentinel is unchanged.

    Neither `onDestroy` writes `overflow` today, so this passes before the change. It tells the fix from an unconditional `'unset'` in `onDestroy`.

  - **The focus trap's deactivation** is not asserted: the double's `deactivate` is not a spy, and both components deactivate in `onDestroy` today. Review checks it.

- [ ] 1.2 The change, in each component.
  - **One clean-up function** holds the close branch's steps:
    - deactivate the trap and set it to `null`;
    - remove the listeners the open branch added;
    - remove the node if it is a child of `body`;
    - write `'unset'`.
  - **It runs at most once per opening.** A flag `opened` is set in the open branch, and the function starts with `if (!opened) return` and clears the flag. The flag is read only inside the function, so the `$:` dependencies do not change.
  - **Both paths call it.** The close branch and `onDestroy` call this one function. The `$:` conditions stay as they are: `else if (modalElement)`, and `ConfirmDialog`'s `$: if (mounted)` wrapper.
  - **`onDestroy` keeps `show = false`**, which an owner's `bind:show` relies on (see facts), and then calls the clean-up.
  - **Nothing else changes**: props, the open branch and the markup.
- [ ] 1.3 `make test-frontend`, `make typecheck`, `make lint-scoped`, `make fmt-check` and `make verify-ui` pass. `make verify-ui` covers the open and close paths through its walks, not the destroy path.

## Risk packs

- **Shared entry point, legacy compatibility**: selected. The two components are used across the app.
  - **Must preserve**: the open and close paths; `show = false` in `onDestroy`.
  - **Covered by**: 1.1's guards and `make verify-ui`.
- **Concurrency / shared state / ordering**: selected. `document.body.style.overflow` is shared by every dialog. Covered by 1.1's sentinel cases. A shared scroll-lock counter is a non-goal.
- **Every other pack**: not selected.
  - **Persistence, format, auth**: none touched.
  - **Error handling**: no new failure path.

Non-goals:

- a shared scroll-lock counter for stacked dialogs;
- `Drawer.svelte`, `ImagePreview.svelte` and `DragGhost.svelte`;
- `PublishBlockedDialog.svelte`'s own behaviour.
