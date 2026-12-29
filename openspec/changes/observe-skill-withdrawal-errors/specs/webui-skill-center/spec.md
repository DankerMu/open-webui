## ADDED Requirements

### Requirement: The skill withdrawal check attributes each empty receipt to its own error notice

The browser check SHALL observe the current save, its detail recheck and its error notice for each empty withdrawal receipt. It SHALL reject a missing or incorrect notice, a repeated save or a stale result. Failure evidence SHALL identify the scenario and stage without disclosing credentials or skill content.

#### Scenario: A named reader loses public write

- **WHEN** the real update commits, the simulated receipt is empty and the subsequent real detail confirms read-only access
- **THEN** the check observes the current error notice without a success notice, verifies read-only state and detects any repeated save

#### Scenario: A group writer gets an invalid first recheck

- **WHEN** the real update returns a simulated empty receipt and the first detail read returns null
- **THEN** the current error notice appears without success or a repeated save
- **AND** the original draft, permission, retry and subsequent real edit checks still run

#### Scenario: A recheck stalls or no error appears

- **WHEN** the detail request does not complete or the editor does not show the expected error
- **THEN** the check fails with evidence distinguishing the affected round and last observed step
