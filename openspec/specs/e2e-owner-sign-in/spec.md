# e2e-owner-sign-in Specification

## Purpose

The browser harness signs its owner in once per Playwright run and hands that state to every worker, so repeat runs and worker restarts never trip the sign-in rate limit, and the session token never reaches a file, log or evidence the harness keeps (#1189).

## Requirements

### Requirement: The browser owner signs in once per run

The browser harness SHALL sign its owner in through the browser at most once per Playwright run, for both the OCU and the baseline configuration. This holds whatever the number of repeats (`--repeat-each`) and whatever number of workers Playwright starts, including after failures. Every worker SHALL start its contexts from that one signed-in state, each context with its own copy. The harness SHALL NOT write the state to a file it creates or keeps, and the state SHALL NOT appear in any log, error message or evidence the harness keeps. A worker that cannot read the state SHALL fail with an error naming the missing state, never sign in by itself.

#### Scenario: A long repeat run stays under the sign-in limit

- **WHEN** `make verify-ui-ocu-repeat` runs one spec with `REPEAT=30`
- **THEN** the restarted backend's log (`backend-restart.log`) holds one browser sign-in, and no `POST /api/v1/auths/signin` in the run answered 429

#### Scenario: The number of sign-ins does not grow with the repeats

- **WHEN** the same spec runs through the repeat entry point with `REPEAT=2` and with `REPEAT=30`
- **THEN** each run's restarted backend log holds the same number of browser sign-ins

#### Scenario: A worker without the state fails loud

- **WHEN** the worker fixture runs without the signed-in state in its environment, or with a value that does not parse
- **THEN** it throws an error that names the missing state and holds no part of the value, and it does not open the sign-in page
