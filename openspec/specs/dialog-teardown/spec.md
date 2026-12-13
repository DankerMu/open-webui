# dialog-teardown Specification

## Purpose

`Modal` and `ConfirmDialog` release their focus trap, global listeners, node and body scroll lock when destroyed while open, and leave them alone when destroyed closed (#1141).

## Requirements

### Requirement: A dialog destroyed while open releases what its opening took

`Modal` and `ConfirmDialog` SHALL, when destroyed while open, run the same clean-up as when closed through `show`: deactivate the focus trap, remove the global listeners they added, remove their node and write `document.body.style.overflow = 'unset'`. A dialog that never opened, or was already closed, SHALL leave these untouched when destroyed.

#### Scenario: A modal is destroyed while open

- **WHEN** a `Modal` or `ConfirmDialog` that is open is destroyed
- **THEN** its node is gone, `document.body.style.overflow` is `'unset'`, and every `window` or `document` listener it added has been removed
