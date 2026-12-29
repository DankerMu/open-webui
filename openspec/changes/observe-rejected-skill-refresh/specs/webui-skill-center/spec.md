## ADDED Requirements

### Requirement: The management browser check observes recovery after rejected skill writes

The management browser check SHALL isolate its first simulated toggle and delete refusals from subsequent real writes. It SHALL observe the list refresh caused by the rejected toggle and distinguish request, response and rendered recovery failures without exposing credentials.

#### Scenario: Immediate list refresh after a refused toggle

- **WHEN** the first toggle is held and rejected with 400
- **THEN** the switch is disabled while pending, the failure appears, the new list request succeeds and the switch is checked again
- **AND** subsequent real toggles and editing still verify the stored skill

#### Scenario: Cancellation and a rejected delete precede a real delete

- **WHEN** the user cancels deletion, confirms once and confirms again after the simulated refusal
- **THEN** cancellation sends no delete, the refused attempt leaves stored data unchanged and the next confirmation performs the real deletion

#### Scenario: Refresh fails to progress

- **WHEN** a refresh request is not observed, does not complete successfully or fails to restore the switch
- **THEN** the browser check identifies the stalled step and fails within the existing limits
