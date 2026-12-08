## ADDED Requirements

### Requirement: Backend imports by harness targets never write the tracked tree

Every backend pytest run and every `scripts/dev-env.sh` caller SHALL use owned directories under `.run/` for `STATIC_DIR`, `FRONTEND_BUILD_DIR` and `DATA_DIR`, and a backend pytest run SHALL refuse an inherited value outside `.run/`.

#### Scenario: Branding icons survive a test run

- **WHEN** a file under `backend/open_webui/static/` is modified in the working tree and a backend pytest entry point runs
- **THEN** the file is byte-identical afterwards and no `backend/data/webui.db` is created

#### Scenario: Inherited tracked path is refused

- **WHEN** pytest starts with `STATIC_DIR=/tmp/x` inherited
- **THEN** it fails before importing the backend, the message names `STATIC_DIR`, and no tracked file changes

#### Scenario: Dev server

- **WHEN** `make dev-bg` starts the backend
- **THEN** it serves static files from an owned `.run/` copy and the tracked directory is unchanged
