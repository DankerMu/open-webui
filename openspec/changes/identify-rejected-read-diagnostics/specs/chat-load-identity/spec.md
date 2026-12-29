## ADDED Requirements

### Requirement: Late read rejection checks target the navigation that owns the read

The browser check for a rejected late chat read SHALL hold and reject the main navigation read for X, even when sidebar previews can fetch the same URL. It SHALL keep the checks of Y before and after release and account for each expected diagnostic exactly once.

#### Scenario: Sidebar preview timing competes with navigation

- **WHEN** the browser can open a preview before activation and the user navigates to X then Y
- **THEN** X's main read receives the held rejection only after Y has passed its first checks
- **AND** Y retains its content, controls, address, read marker count and task request count, with no unexpected errors

#### Scenario: An expected diagnostic is missing or repeated

- **WHEN** a rejected read has a missing or duplicate HTTP, chat API or component diagnostic
- **THEN** the check fails with the affected category and count without disclosing chat content or credentials
- **AND** unmatched errors remain detectable
