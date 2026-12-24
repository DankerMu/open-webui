# Tasks

## Risk packs

- Selected legacy compatibility. Preserve existing A-T01 controls and the other sidebar flows in 1.1 and 2.2.
- Selected error handling. Demonstrate rejection of a misleading proof in 1.2.
- No runtime API, config, file IO, schema, access rule, shared state, resource limit or dependency changes. No changes to scheduling or timeouts. Navigation timing is an input to the test.
- No user or migration documentation needed. Only the test expectation changes.

## 1. Prove the gap

- [x] 1.1 Audit the three sidebar SVG checks and sibling switches in workspace, resources, tree and other generated-file browser cases. Record why unmodified checks cannot use the prior document or do not claim its contents.
- [x] 1.2 Use a controlled HTML document with matching proof under the SVG title in the browser. Show that the original assertion accepts it and the corrected assertion rejects it. Keep the negative evidence in the run logs. Restore any temporary probe.

## 2. Bind the assertion

- [x] 2.1 Use one shared SVG proof assertion in e2e/ocu-workspace.e2e.ts at all three sites. Bind root and proof together and retain exact text, events, sandbox, URL, grants, cleanup and console assertions. No production or fixture changes.
- [x] 2.2 Run make verify-ui-ocu-repeat SPEC=ocu-workspace.e2e.ts REPEAT=3 GREP=A-T01 and make verify-ui-ocu. Require all cases to pass with screenshots and no unexpected errors. Run make lint-scoped, format and documentation checks and strict OpenSpec validation. Archive in the PR.
