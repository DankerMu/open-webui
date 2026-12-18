## MODIFIED Requirements

### Requirement: Browser failures leave redacted evidence in CI

When a browser case fails in CI, the uploaded failure artifact SHALL contain that case's failure screenshot and error context, and for OCU cases its recorded wire rows and, for a case that samples its messages' structure, those DOM samples, with text evidence redacted against the run's known secrets. Playwright traces SHALL NOT be uploaded.

#### Scenario: OCU browser case fails

- **WHEN** an OCU browser case fails during `make verify-ui` in CI
- **THEN** the artifact contains the case's screenshot, its redacted error context and its redacted wire rows, contains no trace archive, and contains none of the run's secret values

#### Scenario: Baseline browser case fails

- **WHEN** a baseline browser case fails during `make verify-ui` in CI
- **THEN** the artifact contains that case's screenshot and error context

#### Scenario: The collapsed-group case fails

- **WHEN** `ocu-image-placeholder.e2e.ts`'s collapsed-group case fails in CI after its send
- **THEN** the artifact also contains that case's redacted `dom-samples.json`, holding the run's start time and the counts of group headers, placeholder cards, tool-call rows, reasoning toggles, active-call shimmers and images in `#messages-container`, sampled every 250 ms from just before the send, with no message text
