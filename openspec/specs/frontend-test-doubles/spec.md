# frontend-test-doubles Specification

## Purpose

Vitest files replace `focus-trap` through one shared double under `test/`, so the stub and the reason it is needed in jsdom live in one place (#1142).

## Requirements

### Requirement: A Vitest file that opens a dialog mocks focus-trap through one shared double

Every Vitest file that shows a `Modal` or `ConfirmDialog` (its `show` becomes true, so the trap is created) SHALL replace `focus-trap` with the one double under `test/`, loaded by `vi.mock('focus-trap', () => import(…))`. A file that mounts a dialog only closed needs no mock. No test file SHALL define its own focus-trap stub.

#### Scenario: A dialog test mocks the trap

- **WHEN** a Vitest file shows a `Modal` or `ConfirmDialog`
- **THEN** it mocks `focus-trap` with `test/focus-trap-double.ts`, and `grep -rn "createFocusTrap" src --include='*.test.ts'` finds no stub of its own
