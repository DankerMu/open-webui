# e2e-reasoning-effort-pick Specification

## Purpose

The reasoning-effort browser spec confirms every pick on the selector before it goes on, so a pick the page did not apply fails at the pick rather than at a later request assertion (#1166).

## Requirements

### Requirement: The reasoning-effort browser case confirms each pick

The reasoning-effort browser spec SHALL assert, after every pick from the thinking-strength menu and before anything else, that the selector's trigger reads `Thinking strength: <picked label>`. A pick the page did not apply SHALL therefore fail at the pick, not at a later request assertion.

#### Scenario: A pick the page applied

- **WHEN** the case picks a level and the page applies it
- **THEN** the trigger reads `Thinking strength: <that level>`, and the case continues

#### Scenario: A pick the page lost

- **WHEN** the menu closes without the page applying the picked level
- **THEN** the case fails at the pick, on the trigger's label
