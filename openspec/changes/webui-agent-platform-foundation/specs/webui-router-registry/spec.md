# Spec Delta

## Purpose

Give later work packages one place to register a router without adding a line to `main.py`, while the application keeps serving exactly the routes it served before.

## ADDED Requirements

### Requirement: The served routes are preserved

After the router registration moves, the application SHALL serve the same set of routes as before: for every route, the same path, the same HTTP methods, the same route name and the same tags, in the same registration order.

#### Scenario: Route table is identical

- **WHEN** the route table of the application is listed before and after the change, under the same configuration
- **THEN** the two listings are equal, entry by entry and in order

#### Scenario: A health and an API route still answer

- **WHEN** `GET /health` and an authenticated `GET /api/v1/ocu/auth` are requested
- **THEN** each answers as it did before the change

### Requirement: Conditional routers stay conditional

A router that was registered only under a configuration flag SHALL still be registered only under that flag: the analytics router under admin analytics, and the SCIM router under SCIM.

#### Scenario: SCIM is off

- **WHEN** the application starts with SCIM disabled
- **THEN** no route under `/api/v1/scim/v2` is served

#### Scenario: SCIM is on

- **WHEN** the application starts with SCIM enabled
- **THEN** the routes under `/api/v1/scim/v2` are served

### Requirement: Routers are registered in one module

Every router that `main.py` registered in its registration block SHALL be registered by one module under `backend/open_webui/routers/`, which `main.py` calls once. `main.py` SHALL hold no `include_router` call of its own for those routers.

#### Scenario: A later change adds a router

- **WHEN** a later change registers a new router
- **THEN** it adds the registration to that module and changes no line of `main.py`

### Requirement: The move frees lines in `main.py`

After the change `backend/open_webui/main.py` SHALL have at least 30 fewer lines than at the baseline revision named by `constraints.yaml baseline.rev`, and SHALL carry no import that became unused.

#### Scenario: Line count against the baseline

- **WHEN** the line count of `main.py` is compared with its count at the baseline revision
- **THEN** it is lower by 30 lines or more, and `make lint-scoped` passes
