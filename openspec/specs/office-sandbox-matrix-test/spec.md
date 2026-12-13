# office-sandbox-matrix-test Specification

## Purpose

Keep the Vitest check of the Office artifact's sandbox matrix in cases small enough to keep a margin under Vitest's default timeout on a loaded machine, without dropping an assertion or raising the timeout (#1150).

## Requirements

### Requirement: The Office sandbox matrix is checked one Office type per case

The Vitest file of the Office artifact SHALL check the editor frame's `sandbox` and `allow` under all 16 combinations of the four `iframeSandbox*` settings in one case per Office type (DOCX, XLSX, PPTX), and SHALL check the HTML preview's and the Browser view's sandboxes, with every toggle on, in a case of their own that first opens the three Office editors in turn. No case of the matrix SHALL raise Vitest's default timeout.

#### Scenario: One Office type's matrix runs in its own case

- **WHEN** the case for one Office type walks the 16 settings combinations
- **THEN** each combination mounts a new editor frame for that type, not the previous combination's, and asserts `sandbox` `allow-scripts allow-same-origin` and an empty `allow`, and the other two types are checked in their own cases

#### Scenario: The preview and the Browser view keep their own sandboxes

- **WHEN** every `iframeSandbox*` toggle is on, the three Office editors are opened in turn, each replacing the one before, and the HTML file and then the Browser view are opened
- **THEN** each editor frame has `sandbox` `allow-scripts allow-same-origin` and an empty `allow`, the HTML preview's sandbox is `allow-scripts allow-forms` and the Browser view's is `allow-scripts allow-same-origin allow-forms`
