## 1. Sandbox matrix case

Facts found before the work (2026-12-13):

- `src/lib/components/chat/WorkspaceArtifact.office.test.ts` (516 lines) is a fork-added file. The case at `:126-156` sets a listing of `officeDocx`, `officeXlsx`, `officePptx` and `htmlFile` with the views `files` and `browser`, opens the artifact, waits for `report.docx`, and loops `bits` 0–15 over `settings.set({ iframeSandboxAllowScripts, …SameOrigin, …Forms, …Downloads })`; inside, for each of the three names, `harness.selectAndEdit(name)` (`workspace-artifact-office-test.ts:323-329`: click, `tick`, the Edit action, `readyEditorFrame`) and the two attribute assertions. After the loop, with all four toggles on, it opens `page.html` and the Browser view and asserts their sandboxes.
- The harness installs and cleans up per case (`:30-36`), so each new case starts from a fresh mount.
- Vitest's default test timeout (5000 ms) applies; nothing in the file sets another.

- [ ] 1.1 **Before**: measure the case's duration on the unchanged file, three runs each: `npx vitest run src/lib/components/chat/WorkspaceArtifact.office.test.ts --reporter=verbose` and the same with coverage on (`--coverage --coverage.reporter=text --coverage.include=src/lib/components/chat/WorkspaceArtifact.svelte`). This is the file alone, not the gate's whole-suite invocation, where the parallel suite is the load; the include filters only the report and does not change the case's time. Record the machine's load average with each run. Logs under `.run/queue/1150/`.
- [ ] 1.2 Split the case as the proposal says. All four cases set the same listing (`officeDocx`, `officeXlsx`, `officePptx`, `htmlFile`; views `files` and `browser`) through one local helper in this file, then `open` and `ready('report.docx')`. `it.each` (or three `it`) over the three Office names runs the 16-combination loop for that name only, with the two attribute assertions plus `expect(frame).not.toBe(previous)` against the previous combination's frame. The fourth case sets every toggle on, runs `selectAndEdit` on `report.docx`, `sheet.xlsx` and `deck.pptx` in turn with the two assertions, then opens `page.html` and the Browser view with their old assertions. No timeout option; no other case changes.
- [ ] 1.3 **After**: the same measurements on the changed file; each new case's duration is reported with the old case's. A red-first run is not possible for a timing margin; the before/after durations are the evidence.
- [ ] 1.4 `make test-frontend` and `make coverage-gate PART=frontend` pass; `make lint-scoped` and `make fmt-check` pass.

## Risk packs

- Every pack: not selected; one test file, no production change.

Non-goal: proving the timeout away. Under a load high enough, any case can time out; the split gives each case about a third of the old work.
