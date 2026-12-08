## ADDED Requirements

### Requirement: Retarget backups are unique per release

`recovery.py retarget` SHALL name the configuration backup after both source commits of the target release, so two releases that share an OCU commit but differ in WebUI do not collide. Retargeting to a release that already has a backup SHALL still be refused.

#### Scenario: WebUI-only release

- **WHEN** a deployment was retargeted to OCU A + WebUI B and is then retargeted to OCU A + WebUI C
- **THEN** the second retarget succeeds and writes a backup named for A and C, and the backup for A and B is unchanged

#### Scenario: Same release again

- **WHEN** a deployment is retargeted to a release whose backup already exists
- **THEN** retarget refuses with `already exists; move it aside to retarget to this release again` and changes nothing
