## Why

Issue #1150: the Vitest case "keeps B1 sandbox and empty allow for all three types under toggled iframeSandbox settings" (`src/lib/components/chat/WorkspaceArtifact.office.test.ts:126-156`) timed out at Vitest's default 5000 ms four times on 2026-12-12 under heavy machine load: once under `make coverage-gate PART=frontend` and three times in plain `make test-frontend`. Each rerun passed, and the file alone passes. The case mounts the Office editor 48 times in one case (16 settings combinations × three Office types, each through `selectAndEdit`, which clicks, ticks and waits for a ready editor frame), and then checks the HTML preview and the Browser view. Its margin under load is the defect: the case fails a required layer for a reason unrelated to the change under test, and a rerun hides it.

## What Changes

- The one case becomes four cases with the same assertions:
  - one case per Office type (`report.docx`, `sheet.xlsx`, `deck.pptx`), each walking the 16 settings combinations and asserting the editor frame's `sandbox` (`allow-scripts allow-same-origin`) and empty `allow`. The old case changed files on every edit, so each wait found a new frame by its title; a per-type case edits the same file again, so it also asserts that each combination's frame is a new element (`not.toBe(previous)`), which shows that the editor was mounted again and not read from the previous frame;
  - one case with all four toggles on that edits `report.docx`, `sheet.xlsx` and `deck.pptx` in turn with the same assertions, then opens `page.html` and the Browser view and asserts their sandboxes (`allow-scripts allow-forms`, `allow-scripts allow-same-origin allow-forms`). It keeps what the old case covered between types: a mounted editor replaced by an editor of another type, and the HTML preview opened while an editor is mounted.
- All four cases use the old case's listing (`officeDocx`, `officeXlsx`, `officePptx`, `htmlFile`, views `files` and `browser`) through one local helper.
- No timeout is raised; no assertion is dropped. No production change.

## Triage

```text
Issue type: test
Fixture level: none
Upstream suggested level: absent (issue: one test file, no production change)
Blast radius: one Vitest case in one file; no runtime behavior
Selected risk packs: none (test-only; see tasks.md)
Evidence floor: the case's duration before and after, measured with the file alone, with and without coverage; make test-frontend; make coverage-gate PART=frontend
```

`design.md` is omitted at fixture level `none`.

## Capabilities

### New Capabilities

- `office-sandbox-matrix-test`: the Office artifact's sandbox matrix is checked in cases small enough to keep a margin under Vitest's default timeout.

### Modified Capabilities

None.

## Impact

`src/lib/components/chat/WorkspaceArtifact.office.test.ts` only.
