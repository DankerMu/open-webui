# Verify the document that supplied the sidebar proof (#1275)

Issue type: test
Fixture level: compact
Upstream suggested level: absent
Blast radius: a misleading pass for the sidebar SVG in A-T01.
Selected risk packs: legacy compatibility, error handling.
Evidence floor: a wrong-document negative control and repeated A-T01 with the real fixture.
Design omitted because this is an isolated browser assertion with no changes to navigation, runtime policy, shared state or test scheduling.

## Why

The sidebar can show the new frame title before the new document commits. The preceding HTML and the SVG both supply identical proof text.

## What Changes

- Require the selected SVG document to own the proof at each sidebar check. Audit sibling file switches.

## Capabilities

### Modified Capabilities

- `ocu-resource-grants` adds a requirement for identifying the document in the sidebar browser test.

## Impact

The Playwright assertions in `e2e/ocu-workspace.e2e.ts`. Keep all product behavior, fixtures, isolation probes, popup and direct navigation checks intact.
