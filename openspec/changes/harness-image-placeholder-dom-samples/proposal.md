## Why

`e2e/ocu-image-placeholder.e2e.ts`'s case "a call after a thinking block shows the placeholder under the collapsed group" failed once in CI on 2026-12-11 (#1132). The card was first awaited about 0.3 s after the stub's 8 s image call had finished, so it could no longer exist.

Two explanations fit the evidence, and nothing kept from that run separates them:

1. the page did not render the streamed intermediate state (the thinking block plus the running call);
2. the thinking block and the call were not one group while the call ran.

- **Not reproduced locally.** On 2026-12-17 there were 87 valid local runs (17 + 5 × 14 on fresh stacks) and 0 card failures. Three other runs failed at sign-in because of the sign-in rate limit, now (#1189).
- **What CI keeps.** For a failed OCU case it keeps only screenshots, `error-context.md` and `wire-rows.json` (`scripts/verify-ui-ocu.py:381-391`). The Playwright trace never leaves the runner, by design (`docs/decisions/implemented/testing/2026-10-22-browser-failure-evidence-redaction.md`).

**Owner decision (2026-12-17)**: add a failure diagnostic to this case, leave its assertions as they are, and keep (#1132) open until a CI occurrence shows the cause.

## What Changes

- **A DOM sampler.** A new side-effect-free module, `e2e/ocu-dom-samples.ts`, samples the structure of the reply every 250 ms, counting elements and never reading text. The exact selectors are fixed in tasks.md 1.2. It counts:
  - collapsed group headers and their `aria-expanded` values;
  - placeholder cards;
  - lone tool-call rows;
  - reasoning toggles;
  - active-call shimmers;
  - images;
  - whether the page's stop button is shown.

  It records an absolute start time, so the samples can be aligned with the backend log. It collapses consecutive identical samples into ranges, each with its first and last time.

- **The case records it.** The collapsed-group case starts sampling just before its send. If the case fails after the send, it writes the collapsed samples to `test.info().outputPath('dom-samples.json')`. A failed write only appends a note to the original error, and the original error is always the one reported. The case's assertions do not change.
- **CI keeps it.** `scripts/verify-ui-ocu.py`'s `failed_case_files` also selects `dom-samples.json`, redacted like the other text files.
- **The decision record** on browser failure evidence lists the new file.

## Triage

- **Issue type**: test diagnostics (harness).
- **Fixture level**: compact. It is one browser case's recording, one file name in the evidence copy, a pure helper and its unit test. No product code changes.
- **Upstream suggested level**: absent. The issue reads needs-triage, and the owner decided this step.
- **Selected risk packs**: none. The sampler only reads the DOM, and the evidence copy already redacts every text file it selects.
- **Must preserve**:
  - every assertion of the case;
  - a failure still reports the original error;
  - the trace still never leaves the runner;
  - every text file copied is still redacted.
- **Non-goal**: fixing the flake. (#1132) stays open.
- **Evidence floor**:
  - the helper's unit test, red first;
  - the evidence copy's unit test, red first;
  - a forced failure (a temporary mutant of one assertion), logged and reverted, that shows `dom-samples.json` under `.run/ui-evidence/`;
  - `make verify-ui-ocu`.
